//! 全宇宙订单快照：固定样本和本地假 EVE Ref，不联网。

use std::io::Write;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::SystemTime;

use axum::{
    body::Body,
    extract::State,
    http::{header, Request, StatusCode},
    routing::get,
    Router,
};
use eve_mod_market::{
    esi::EsiClient,
    http::{self, MarketState},
    model::EsiOrder,
    regional::EverefClient,
    snapshot_orders::{self, SnapshotStore},
};
use serde_json::{json, Value};
use tower::ServiceExt;

const HEADER: &str = "duration,is_buy_order,issued,location_id,min_volume,order_id,price,range,system_id,type_id,volume_remain,volume_total,http_last_modified,station_id,region_id,constellation_id\n";
const ROWS: &str = "\
90,false,2026-12-01T00:00:00Z,60003760,1,1,5.0,region,30000142,34,10,10,2026-12-20T01:00:00Z,60003760,10000002,20000020
90,false,2026-12-01T00:00:00Z,60012154,1,2,128.1,region,30000033,34,18,58,2026-12-20T01:10:54Z,60012154,10000001,20000005
90,true,2026-12-01T00:00:00Z,1021011818054,1,3,4.5,station,30004759,34,7,9,2026-12-20T01:05:00Z,,10000060,20000700
90,false,2026-12-01T00:00:00Z,1099999999999,1,4,9.0,region,30004759,35,1,1,2026-12-20T01:05:00Z,,10000060,20000700
";
const STRUCTURES: &str = r#"{
 "1021011818054": {"structure_id": 1021011818054, "name": "Perimeter - Market", "solar_system_id": 30000144, "type_id": 35832, "is_market_structure": true},
 "1044000000000": {"structure_id": 1044000000000, "name": "Unused", "solar_system_id": 30000144},
 "1055000000000": {"structure_id": 1055000000000, "solar_system_id": 30000142},
 "1099999999999": {"structure_id": 1099999999999, "is_public_structure": false}
}"#;

fn bz2(text: &str) -> Vec<u8> {
    let mut encoder = bzip2::write::BzEncoder::new(Vec::new(), bzip2::Compression::fast());
    encoder.write_all(text.as_bytes()).unwrap();
    encoder.finish().unwrap()
}

#[derive(Default)]
struct Fake {
    /// 快照换了一版，但下载到的是坏文件
    broken: AtomicBool,
}

async fn orders_index(State(fake): State<Arc<Fake>>) -> String {
    let etag = if fake.broken.load(Ordering::SeqCst) {
        "v2"
    } else {
        "v1"
    };
    json!({"files": [{"name": "market-orders-latest.v3.csv.bz2", "etag": etag}]}).to_string()
}

async fn orders_file(State(fake): State<Arc<Fake>>) -> Vec<u8> {
    let mut body = bz2(&format!("{HEADER}{ROWS}"));
    if fake.broken.load(Ordering::SeqCst) {
        body.truncate(body.len() / 2);
    }
    body
}

async fn structures_index() -> &'static str {
    r#"{"files": [{"name": "structures-latest.v2.json", "etag": "s1"}]}"#
}

async fn everef() -> (EverefClient, Arc<Fake>) {
    let fake = Arc::new(Fake::default());
    let app = Router::new()
        .route("/market-orders/index.json", get(orders_index))
        .route(
            "/market-orders/market-orders-latest.v3.csv.bz2",
            get(orders_file),
        )
        .route("/structures/index.json", get(structures_index))
        .route(
            "/structures/structures-latest.v2.json",
            get(|| async { STRUCTURES }),
        )
        .with_state(Arc::clone(&fake));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (EverefClient::new(&base, "test"), fake)
}

fn state_with(store: &Arc<SnapshotStore>) -> Arc<MarketState> {
    let esi = Arc::new(EsiClient::new("http://127.0.0.1:9", "2026-12-01", "test"));
    let state = Arc::new(MarketState::new(esi, vec![10_000_002]).with_snapshot(Arc::clone(store)));
    let jita = EsiOrder {
        order_id: 100,
        type_id: 34,
        location_id: 60_003_760,
        price: 5.5,
        volume_remain: 1,
        volume_total: 1,
        is_buy_order: false,
        duration: 90,
        issued: "2026-12-01T00:00:00Z".to_owned(),
        min_volume: 1,
        range: "region".to_owned(),
        system_id: 30_000_142,
    };
    state.store().put(
        10_000_002,
        [(34, vec![jita])].into_iter().collect(),
        SystemTime::now(),
        None,
    );
    state
}

async fn send(state: &Arc<MarketState>, request: Request<Body>) -> (StatusCode, Value) {
    let response = http::routes(Arc::clone(state))
        .oneshot(request)
        .await
        .unwrap();
    let status = response.status();
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

async fn universe(state: &Arc<MarketState>, type_id: u32) -> Value {
    let uri = format!("/universe/{type_id}/orders");
    let (status, body) = send(state, Request::get(uri).body(Body::empty()).unwrap()).await;
    assert_eq!(status, StatusCode::OK);
    body
}

#[test]
fn mirrored_regions_are_skipped_and_structure_orders_kept() {
    let mut rows = Vec::new();
    let text = format!("{HEADER}{ROWS}");
    let total = snapshot_orders::parse_orders(text.as_bytes(), &[10_000_002], |batch| {
        rows.extend(batch);
        Ok(())
    })
    .unwrap();
    assert_eq!(total, 3);
    assert_eq!(
        rows.iter().map(|r| r.order.order_id).collect::<Vec<_>>(),
        vec![2, 3, 4]
    );
    assert_eq!(rows[1].order.location_id, 1_021_011_818_054);
    assert!(rows[1].order.is_buy_order);
}

#[test]
fn structures_with_neither_a_name_nor_a_system_are_dropped() {
    let mut list = snapshot_orders::parse_structures(STRUCTURES.as_bytes()).unwrap();
    list.sort_by_key(|s| s.structure_id);
    assert_eq!(list.len(), 3);
    assert!(list[0].is_market_structure);
    assert!(!list[1].is_market_structure);
    assert_eq!(
        (&list[2].name, list[2].solar_system_id),
        (&None, Some(30_000_142))
    );
}

#[tokio::test]
async fn without_a_snapshot_only_the_live_part_is_returned() {
    let state = state_with(&Arc::new(SnapshotStore::in_memory()));
    let body = universe(&state, 34).await;
    assert_eq!(body["snapshotRegions"], json!([]));
    assert_eq!(body["snapshotOldestAt"], 0);
    assert_eq!(body["orders"].as_array().unwrap().len(), 1);
    assert!(body["orders"][0].get("snapshot").is_none());
    assert_eq!(body["structureNames"], json!({}));
}

#[tokio::test]
async fn merges_the_snapshot_keeps_old_data_on_failure_and_names_structures() {
    let (client, fake) = everef().await;
    let store = Arc::new(SnapshotStore::in_memory());
    let skip = [10_000_002];
    assert_eq!(
        snapshot_orders::pull_structures(&store, &client)
            .await
            .unwrap(),
        Some(3)
    );
    assert_eq!(
        snapshot_orders::pull_orders(&store, &client, &skip)
            .await
            .unwrap(),
        Some(3)
    );
    // etag 没变就不再下载
    assert_eq!(
        snapshot_orders::pull_orders(&store, &client, &skip)
            .await
            .unwrap(),
        None
    );

    let state = state_with(&store);
    let body = universe(&state, 34).await;
    assert_eq!(body["loadedRegions"], json!([10_000_002]));
    assert_eq!(body["snapshotRegions"], json!([10_000_001, 10_000_060]));
    assert_eq!(body["snapshotOldestAt"], 1_797_728_700_000_i64);
    assert_eq!(body["snapshotNewestAt"], 1_797_729_054_000_i64);
    let orders = body["orders"].as_array().unwrap();
    // 交易星域那一行没有重复计入
    assert_eq!(
        orders
            .iter()
            .map(|o| o["order_id"].as_i64().unwrap())
            .collect::<Vec<_>>(),
        vec![100, 2, 3]
    );
    assert_eq!(orders[1]["snapshot"], true);
    // 只给这次订单里出现且有名字的建筑
    assert_eq!(
        body["structureNames"],
        json!({"1021011818054": "Perimeter - Market"})
    );
    assert_eq!(universe(&state, 35).await["structureNames"], json!({}));

    let before = store.status();
    fake.broken.store(true, Ordering::SeqCst);
    assert!(snapshot_orders::pull_orders(&store, &client, &skip)
        .await
        .is_err());
    assert_eq!(store.status(), before);
    assert_eq!(
        universe(&state, 34).await["orders"]
            .as_array()
            .unwrap()
            .len(),
        3
    );
}

#[tokio::test]
async fn structure_names_endpoint() {
    let (client, _) = everef().await;
    let store = Arc::new(SnapshotStore::in_memory());
    snapshot_orders::pull_structures(&store, &client)
        .await
        .unwrap();
    let state = state_with(&store);
    let post = |body: Value| {
        Request::post("/structures/names")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(body.to_string()))
            .unwrap()
    };
    let (status, body) = send(
        &state,
        post(json!({"ids": [1021011818054_i64, 1055000000000_i64, 5]})),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        body["names"],
        json!({"1021011818054": "Perimeter - Market"})
    );
    let (status, _) = send(&state, post(json!({"ids": []}))).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}
