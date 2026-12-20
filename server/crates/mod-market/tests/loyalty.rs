//! LP 兑换：用本地假 ESI 测拉取、整体替换和两个接口，不联网。

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use axum::{
    body::Body,
    extract::{Path, State},
    http::{header, Request, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use eve_mod_market::{
    esi::EsiClient,
    loyalty::{self, LoyaltyStore},
};
use serde_json::{json, Value};
use tower::ServiceExt;

#[derive(Default)]
struct Fake {
    /// 让一个军团的请求失败
    broken: AtomicBool,
}

async fn corporations() -> Json<Value> {
    Json(json!([1_000_035, 1_000_002, 1_000_001]))
}

async fn store_offers(State(fake): State<Arc<Fake>>, Path(corporation): Path<u32>) -> Response {
    match corporation {
        1_000_035 => Json(json!([
            {"offer_id": 1, "type_id": 27339, "quantity": 5000, "lp_cost": 5500, "isk_cost": 5_500_000,
             "ak_cost": 0, "required_items": [{"type_id": 2506, "quantity": 5000}]},
            {"offer_id": 2, "type_id": 3089, "quantity": 1, "lp_cost": 100, "isk_cost": 200,
             "required_items": []}
        ]))
        .into_response(),
        1_000_002 if fake.broken.load(Ordering::SeqCst) => StatusCode::NOT_FOUND.into_response(),
        1_000_002 => Json(json!([
            {"offer_id": 1, "type_id": 27339, "quantity": 5000, "lp_cost": 5500, "isk_cost": 5_500_000,
             "required_items": [{"type_id": 2506, "quantity": 5000}]}
        ]))
        .into_response(),
        _ => Json(json!([])).into_response(),
    }
}

async fn fake_esi() -> (EsiClient, Arc<Fake>) {
    let fake = Arc::new(Fake::default());
    let app = Router::new()
        .route("/corporations/npccorps/", get(corporations))
        .route("/loyalty/stores/{id}/offers/", get(store_offers))
        .with_state(Arc::clone(&fake));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let client = EsiClient::new(&base, "2026-12-01", "test").with_fast_retries();
    (client, fake)
}

async fn call(store: &Arc<LoyaltyStore>, path: &str) -> (StatusCode, Option<String>, Value) {
    let response = loyalty::routes(Arc::clone(store))
        .oneshot(Request::get(path).body(Body::empty()).unwrap())
        .await
        .unwrap();
    let status = response.status();
    let cache = response
        .headers()
        .get(header::CACHE_CONTROL)
        .map(|v| v.to_str().unwrap().to_owned());
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    (status, cache, serde_json::from_slice(&bytes).unwrap())
}

#[tokio::test]
async fn without_any_data_both_endpoints_say_unavailable() {
    let store = Arc::new(LoyaltyStore::in_memory());
    for path in ["/lp/types", "/lp/offers?type_id=34"] {
        let (status, cache, _) = call(&store, path).await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(cache, None);
    }
}

#[tokio::test]
async fn pulls_every_store_and_serves_types_and_offers() {
    let (esi, _) = fake_esi().await;
    let store = Arc::new(LoyaltyStore::in_memory());
    let counts = loyalty::pull_once(&store, &esi, Duration::ZERO)
        .await
        .unwrap();
    assert_eq!(counts, (2, 3));

    let (status, cache, body) = call(&store, "/lp/types").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(cache.as_deref(), Some("public, max-age=3600"));
    assert!(body["pulledAt"].as_i64().unwrap() > 0);
    assert_eq!(body["typeIds"], json!([3089, 27339]));

    let (_, cache, body) = call(&store, "/lp/offers?type_id=27339").await;
    assert_eq!(cache.as_deref(), Some("public, max-age=3600"));
    assert_eq!(
        body["offers"][0],
        json!({"offerId": 1, "corporationId": 1_000_002, "quantity": 5000, "lpCost": 5500,
               "iskCost": 5_500_000, "akCost": 0,
               "requiredItems": [{"typeId": 2506, "quantity": 5000}]})
    );
    assert_eq!(body["offers"][1]["corporationId"], 1_000_035);

    let (status, _, body) = call(&store, "/lp/offers?type_id=34").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["offers"], json!([]));
}

#[tokio::test]
async fn a_failed_corporation_keeps_the_old_data() {
    let (esi, fake) = fake_esi().await;
    let store = Arc::new(LoyaltyStore::in_memory());
    loyalty::pull_once(&store, &esi, Duration::ZERO)
        .await
        .unwrap();
    let before = store.status();
    fake.broken.store(true, Ordering::SeqCst);
    let error = loyalty::pull_once(&store, &esi, Duration::ZERO)
        .await
        .unwrap_err();
    assert!(error.contains("1000002"), "{error}");
    assert_eq!(store.status(), before);
}

#[tokio::test]
async fn the_data_survives_a_restart() {
    let (esi, _) = fake_esi().await;
    let dir = std::env::temp_dir().join(format!("eve-lp-test-{}", std::process::id()));
    let data_dir = dir.to_string_lossy().into_owned();
    let store = LoyaltyStore::open(&data_dir);
    loyalty::pull_once(&store, &esi, Duration::ZERO)
        .await
        .unwrap();
    let reopened = Arc::new(LoyaltyStore::open(&data_dir));
    let (_, _, body) = call(&reopened, "/lp/offers?type_id=27339").await;
    assert_eq!(body["offers"][0]["requiredItems"][0]["typeId"], 2506);
    assert_eq!(reopened.status(), store.status());
    let _ = std::fs::remove_dir_all(dir);
}
