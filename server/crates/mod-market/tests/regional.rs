//! 星域均价：用本地假的 EVE Ref 和假 ESI，不联网。
//! 导入用的是 EVE Ref 真实的某一天文件里截下来的几百行（`fixtures/market-history-2026-12-13.csv`）。

use std::collections::HashMap;
use std::io::Write;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::{
    body::Body,
    extract::{Path, State},
    http::{header, HeaderMap, Request, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use eve_mod_market::regional::{import_round, EverefClient, RegionalStore, SOURCE_ESI};
use eve_mod_market::universe_history::{backfill, UniverseHistoryStore};
use eve_mod_market::{collector, esi::EsiClient, http};
use serde_json::{json, Value};
use tower::ServiceExt;

const FIXTURE: &str = include_str!("fixtures/market-history-2026-12-13.csv");
/// 2026-12-15 03:42:15 UTC：这时 12-14 的归档才刚开始出（只有零星几行）
const NOW: i64 = 1_797_306_135;
const MIRRORED: [u32; 5] = [10_000_002, 10_000_043, 10_000_032, 10_000_030, 10_000_042];

#[derive(Default)]
struct Everef {
    totals: Mutex<HashMap<String, i64>>,
    /// 日子 -> 下载次数
    downloads: Mutex<HashMap<String, u32>>,
    user_agents: Mutex<Vec<String>>,
}

/// 把真实文件里的日期换成别的日子，并让均价乘上一个系数，造出更早的几天。
fn day_csv(day: &str, factor: f64) -> String {
    let mut lines = FIXTURE.lines();
    let header = lines.next().unwrap();
    let columns: Vec<&str> = header.split(',').collect();
    let (average, date) = (
        columns.iter().position(|c| *c == "average").unwrap(),
        columns.iter().position(|c| *c == "date").unwrap(),
    );
    let mut out = String::from(header);
    out.push('\n');
    for line in lines {
        let mut fields: Vec<String> = line.split(',').map(str::to_owned).collect();
        fields[date] = day.to_owned();
        let value: f64 = fields[average].parse().unwrap();
        fields[average] = format!("{}", value * factor);
        out.push_str(&fields.join(","));
        out.push('\n');
    }
    out
}

fn bz2(text: &str) -> Vec<u8> {
    let mut encoder = bzip2::write::BzEncoder::new(Vec::new(), bzip2::Compression::default());
    encoder.write_all(text.as_bytes()).unwrap();
    encoder.finish().unwrap()
}

async fn totals_handler(State(fake): State<Arc<Everef>>, headers: HeaderMap) -> Response {
    fake.user_agents.lock().unwrap().push(
        headers
            .get(header::USER_AGENT)
            .map(|value| value.to_str().unwrap().to_owned())
            .unwrap_or_default(),
    );
    Json(fake.totals.lock().unwrap().clone()).into_response()
}

async fn day_handler(
    State(fake): State<Arc<Everef>>,
    Path((_year, file)): Path<(String, String)>,
) -> Response {
    let day = file
        .strip_prefix("market-history-")
        .and_then(|rest| rest.strip_suffix(".csv.bz2"))
        .unwrap()
        .to_owned();
    *fake
        .downloads
        .lock()
        .unwrap()
        .entry(day.clone())
        .or_default() += 1;
    let body = match day.as_str() {
        "2026-12-13" => bz2(&day_csv(&day, 1.0)),
        "2026-12-12" => bz2(&day_csv(&day, 2.0)),
        "2026-12-11" => bz2(&day_csv(&day, 3.0)),
        "2026-12-09" | "2026-12-08" => bz2(&day_csv(&day, 4.0)),
        "2026-12-07" => b"not a bzip2 file".to_vec(),
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    (
        [(header::CONTENT_TYPE, "application/x-bzip2")],
        Body::from(body),
    )
        .into_response()
}

async fn spawn_everef(fake: Arc<Everef>) -> String {
    let app = Router::new()
        .route("/market-history/totals.json", get(totals_handler))
        .route("/market-history/{year}/{file}", get(day_handler))
        .with_state(fake);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    format!("http://{address}")
}

fn totals(pairs: &[(&str, i64)]) -> Mutex<HashMap<String, i64>> {
    Mutex::new(
        pairs
            .iter()
            .map(|(day, total)| ((*day).to_owned(), *total))
            .collect(),
    )
}

fn everef_fake() -> Arc<Everef> {
    Arc::new(Everef {
        totals: totals(&[
            ("2026-12-10", 50_000),
            ("2026-12-11", 50_500),
            ("2026-12-12", 51_000),
            ("2026-12-13", 51_800),
            ("2026-12-14", 102),
        ]),
        ..Everef::default()
    })
}

#[tokio::test]
async fn imports_the_last_three_days_keeps_the_newest_and_only_mirrored_regions() {
    let fake = everef_fake();
    let base = spawn_everef(Arc::clone(&fake)).await;
    let client =
        EverefClient::new(&base, "eve-multitool-test").with_backoff(Duration::from_millis(1));
    let store = RegionalStore::in_memory(MIRRORED.to_vec());

    let report = import_round(&store, None, &client, NOW, Duration::ZERO)
        .await
        .unwrap();
    // 当天（12-15）不算；12-14 只有 102 条，归档还没出完，也不算
    assert_eq!(report.imported, ["2026-12-11", "2026-12-12", "2026-12-13"]);
    let downloads = fake.downloads.lock().unwrap().clone();
    assert_eq!(downloads.len(), 3);
    assert!(!downloads.contains_key("2026-12-14"));
    assert!(fake.user_agents.lock().unwrap()[0].contains("eve-multitool-test"));

    // 三天里每天的行数相同，只收镜像星域；新的一天最后写，最终生效
    let mirrored_rows = FIXTURE
        .lines()
        .skip(1)
        .filter(|line| MIRRORED.iter().any(|r| line.contains(&format!(",{r},"))))
        .count();
    assert_eq!(report.rows, mirrored_rows * 3);
    let tritanium = store.get(10_000_002, 34).unwrap();
    assert_eq!(tritanium.date, "2026-12-13");
    assert!((tritanium.average - 3.89).abs() < 1e-9);
    assert_eq!(tritanium.volume, 8_560_448_360);
    // 不镜像的星域（10000001、10000064）不存
    assert!(store.get(10_000_001, 34).is_none());
    assert!(store.get(10_000_064, 34).is_none());
    assert_eq!(store.status()["regions"].as_array().unwrap().len(), 5);
}

#[tokio::test]
async fn a_day_is_downloaded_again_only_when_its_count_changes() {
    let fake = everef_fake();
    let base = spawn_everef(Arc::clone(&fake)).await;
    let client =
        EverefClient::new(&base, "eve-multitool-test").with_backoff(Duration::from_millis(1));
    let store = RegionalStore::in_memory(MIRRORED.to_vec());

    import_round(&store, None, &client, NOW, Duration::ZERO)
        .await
        .unwrap();
    let again = import_round(&store, None, &client, NOW, Duration::ZERO)
        .await
        .unwrap();
    assert!(again.imported.is_empty());
    assert_eq!(again.unchanged.len(), 3);
    assert!(fake
        .downloads
        .lock()
        .unwrap()
        .values()
        .all(|hits| *hits == 1));

    // EVE Ref 补全了 12-12：只重新下载这一天
    fake.totals
        .lock()
        .unwrap()
        .insert("2026-12-12".to_owned(), 51_050);
    let after = import_round(&store, None, &client, NOW, Duration::ZERO)
        .await
        .unwrap();
    assert_eq!(after.imported, ["2026-12-12"]);
    let downloads = fake.downloads.lock().unwrap().clone();
    assert_eq!(downloads["2026-12-12"], 2);
    assert_eq!(downloads["2026-12-11"], 1);
    assert_eq!(downloads["2026-12-13"], 1);
    // 12-12 比库里的 12-13 旧，不会盖掉最新的一天
    assert_eq!(store.get(10_000_002, 34).unwrap().date, "2026-12-13");
}

#[tokio::test]
async fn a_failed_download_is_retried_with_backoff_then_reported() {
    // 12-13 的文件有，12-12 和 12-11 的 totals 在但文件 404：404 不重试，整轮报错，已导入的保留
    let fake = Arc::new(Everef {
        totals: totals(&[
            ("2026-12-10", 50_000),
            ("2026-12-11", 50_500),
            ("2026-12-12", 51_000),
            ("2026-12-13", 51_800),
        ]),
        ..Everef::default()
    });
    let base = spawn_everef(Arc::clone(&fake)).await;
    // 指向一个没人听的端口：连接失败要重试（退避很短），最后返回错误
    let dead = EverefClient::new("http://127.0.0.1:9", "eve-multitool-test")
        .with_backoff(Duration::from_millis(1));
    let store = RegionalStore::in_memory(MIRRORED.to_vec());
    assert!(import_round(&store, None, &dead, NOW, Duration::ZERO)
        .await
        .is_err());
    // 换回能用的：同一个库继续导入
    let client =
        EverefClient::new(&base, "eve-multitool-test").with_backoff(Duration::from_millis(1));
    assert!(import_round(&store, None, &client, NOW, Duration::ZERO)
        .await
        .is_ok());
    assert!(store.get(10_000_002, 34).is_some());
}

// ---------- 全宇宙历史 ----------

#[tokio::test]
async fn universe_history_reuses_recent_files_then_backfills_and_replaces_changed_days() {
    let fake = everef_fake();
    fake.totals.lock().unwrap().extend([
        // 12-10 的文件 404，12-07 的打不开：都不该挡住回填完成
        ("2026-12-07".to_owned(), 50_000),
        ("2026-12-08".to_owned(), 50_000),
        ("2026-12-09".to_owned(), 50_000),
        // 窗口之外
        ("2025-11-01".to_owned(), 50_000),
    ]);
    let base = spawn_everef(Arc::clone(&fake)).await;
    let client =
        EverefClient::new(&base, "eve-multitool-test").with_backoff(Duration::from_millis(1));
    let store = RegionalStore::in_memory(MIRRORED.to_vec());
    let universe = Arc::new(UniverseHistoryStore::in_memory());
    let mut skipped = std::collections::HashSet::new();

    let empty = universe.history(34).await.unwrap();
    assert_eq!((empty.complete, empty.days), (false, 0));

    // 升级前已经导入过星域均价的日子，也要补上全宇宙合并
    import_round(&store, None, &client, NOW, Duration::ZERO)
        .await
        .unwrap();
    let report = import_round(&store, Some(&universe), &client, NOW, Duration::ZERO)
        .await
        .unwrap();
    assert_eq!(report.imported.len(), 3);
    let partial = universe.history(34).await.unwrap();
    assert_eq!((partial.complete, partial.days), (false, 3));
    assert_eq!(partial.from.as_deref(), Some("2026-12-11"));

    let mut round = async |totals: &HashMap<String, i64>, seconds: u64| {
        let until = std::time::Instant::now() + Duration::from_secs(seconds);
        backfill(
            &universe,
            &client,
            totals,
            NOW,
            Duration::ZERO,
            until,
            &mut skipped,
        )
        .await
        .unwrap()
    };
    // 到点了就停，下次接着来
    assert_eq!(round(&report.totals, 0).await, 0);
    assert!(!universe.is_complete());
    assert_eq!(round(&report.totals, 3600).await, 2);
    let history = universe.history(34).await.unwrap();
    assert!(history.complete);
    assert_eq!(history.from.as_deref(), Some("2026-12-08"));
    assert_eq!(history.to.as_deref(), Some("2026-12-13"));
    assert_eq!(history.entries.len(), 5);
    // 不镜像的星域也计入
    let volume: i64 = FIXTURE
        .lines()
        .skip(1)
        .map(|line| line.split(',').collect::<Vec<_>>())
        .filter(|fields| fields[8] == "34")
        .map(|fields| fields[5].parse::<i64>().unwrap())
        .sum();
    assert_eq!(history.entries[4].volume, volume);
    assert!(volume > store.get(10_000_002, 34).unwrap().volume);
    assert!(!fake.downloads.lock().unwrap().contains_key("2025-11-01"));

    // 旧日子的归档补全了：只重下这一天，整天替换，不累加
    let mut totals = report.totals.clone();
    totals.insert("2026-12-08".to_owned(), 50_100);
    assert_eq!(round(&totals, 3600).await, 1);
    let entries = universe.history(34).await.unwrap().entries;
    assert_eq!((entries.len(), entries[0].volume), (5, volume));
    let downloads = fake.downloads.lock().unwrap().clone();
    assert_eq!(downloads["2026-12-08"], 2);
    assert_eq!(downloads["2026-12-09"], 1);
    assert_eq!(downloads["2026-12-07"], 1);

    // 接口
    let esi = Arc::new(EsiClient::new(
        "http://127.0.0.1:9",
        "2026-11-19",
        "eve-multitool-test",
    ));
    let state = http::MarketState::new(esi, vec![10_000_002]).with_universe_history(universe);
    let response = http::routes(Arc::new(state))
        .oneshot(
            Request::get("/universe/34/history")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    let body: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(body["complete"], true);
    assert_eq!(body["days"], 5);
    assert_eq!(body["entries"][4]["date"], "2026-12-13");
}

// ---------- 接口里的 regionalAverage 与 ESI 补缺 ----------

#[derive(Default)]
struct EsiFake {
    history_hits: AtomicU32,
    /// 请求过的 type_id
    asked: Mutex<Vec<String>>,
}

async fn orders_handler() -> Response {
    let order = |id: i64, type_id: u32, buy: bool, price: f64| {
        json!({
            "order_id": id, "type_id": type_id, "location_id": 60003760, "price": price,
            "volume_remain": 100, "volume_total": 100, "is_buy_order": buy, "duration": 90,
            "issued": "2026-12-01T00:00:00Z", "min_volume": 1, "range": "region", "system_id": 30000142
        })
    };
    Json(json!([
        order(1, 34, false, 5.0),
        order(2, 34, true, 4.0),
        order(3, 35, false, 9.0)
    ]))
    .into_response()
}

async fn history_handler(
    State(fake): State<Arc<EsiFake>>,
    axum::extract::Query(query): axum::extract::Query<HashMap<String, String>>,
) -> Response {
    fake.history_hits.fetch_add(1, Ordering::SeqCst);
    fake.asked.lock().unwrap().push(query["type_id"].clone());
    // 最后一项是“今天”，不算完整交易日，应当取前一项
    Json(json!([
        {"date":"2026-12-08","average":1.0,"highest":1.0,"lowest":1.0,"volume":1,"order_count":1},
        {"date":"2026-12-09","average":5.1,"highest":5.5,"lowest":4.9,"volume":1000,"order_count":12},
        {"date":"2999-01-01","average":99.0,"highest":99.0,"lowest":99.0,"volume":9,"order_count":9}
    ]))
    .into_response()
}

async fn spawn_esi(fake: Arc<EsiFake>) -> String {
    let app = Router::new()
        .route("/markets/{region}/orders/", get(orders_handler))
        .route("/markets/{region}/history/", get(history_handler))
        .with_state(fake);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    format!("http://{address}")
}

async fn post(router: &Router, path: &str, body: Value) -> Value {
    let request = Request::builder()
        .method("POST")
        .uri(path)
        .header("content-type", "application/json")
        .body(Body::from(body.to_string()))
        .unwrap();
    let response = router.clone().oneshot(request).await.unwrap();
    assert_eq!(response.status(), 200);
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    serde_json::from_slice(&bytes).unwrap()
}

async fn market(fake: Arc<EsiFake>) -> (Router, Arc<http::MarketState>, Arc<EsiClient>) {
    let base = spawn_esi(fake).await;
    let esi =
        Arc::new(EsiClient::new(&base, "2026-11-19", "eve-multitool-test").with_fast_retries());
    let state = Arc::new(http::MarketState::new(Arc::clone(&esi), vec![10_000_002]));
    let round = collector::fetch_region(&esi, 10_000_002).await.unwrap();
    state.store().put(
        10_000_002,
        round.by_type,
        std::time::SystemTime::now(),
        round.meta.expires,
    );
    (http::routes(Arc::clone(&state)), state, esi)
}

#[tokio::test]
async fn walk_and_stats_carry_the_regional_average_or_null() {
    let (router, state, _) = market(Arc::new(EsiFake::default())).await;
    let before = post(
        &router,
        "/walk",
        json!({"regionId": 10_000_002, "items": [{"typeId": 34, "quantity": 10}, {"typeId": 35, "quantity": 1}]}),
    )
    .await;
    assert!(
        before["items"][0]["regionalAverage"].is_null(),
        "no history yet: null, not missing"
    );
    assert!(before["items"][0]
        .as_object()
        .unwrap()
        .contains_key("regionalAverage"));

    state
        .regional()
        .apply(
            &[eve_mod_market::regional::DayRow {
                region_id: 10_000_002,
                type_id: 34,
                date: "2026-12-13".to_owned(),
                average: 3.89,
                volume: 8_560_448_360,
            }],
            eve_mod_market::regional::SOURCE_EVEREF,
        )
        .await
        .unwrap();
    let walk = post(
        &router,
        "/walk",
        json!({"regionId": 10_000_002, "items": [{"typeId": 34, "quantity": 10}, {"typeId": 35, "quantity": 1}]}),
    )
    .await;
    assert_eq!(
        walk["items"][0]["regionalAverage"],
        json!({"average": 3.89, "volume": 8_560_448_360_i64, "date": "2026-12-13"})
    );
    assert!(walk["items"][1]["regionalAverage"].is_null());
    let stats = post(
        &router,
        "/stats",
        json!({"regionId": 10_000_002, "typeIds": [34, 35]}),
    )
    .await;
    assert_eq!(stats["types"][0]["regionalAverage"]["average"], 3.89);
    assert!(stats["types"][1]["regionalAverage"].is_null());
}

#[tokio::test]
async fn missing_averages_queue_once_and_are_filled_from_esi_at_most_once_a_day() {
    let fake = Arc::new(EsiFake::default());
    let (router, state, esi) = market(Arc::clone(&fake)).await;
    let body = json!({"regionId": 10_000_002, "items": [{"typeId": 34, "quantity": 1}, {"typeId": 35, "quantity": 1}, {"typeId": 34, "quantity": 2}]});
    // 库还没读完时不排队；读完之后才排
    post(&router, "/walk", body.clone()).await;
    assert_eq!(state.regional().queue_len(), 0);
    state.regional().ready().await.unwrap();
    post(&router, "/walk", body.clone()).await;
    post(&router, "/walk", body.clone()).await;
    // 重复的请求、重复的物品都只排一次
    assert_eq!(state.regional().queue_len(), 2);
    // 响应里不会因为排队而发 ESI 请求
    assert_eq!(fake.history_hits.load(Ordering::SeqCst), 0);

    assert!(state.regional().fill_next(&esi).await);
    assert!(state.regional().fill_next(&esi).await);
    assert!(!state.regional().fill_next(&esi).await, "queue is empty");
    assert_eq!(fake.history_hits.load(Ordering::SeqCst), 2);
    let filled = state.regional().get(10_000_002, 34).unwrap();
    assert_eq!(
        filled.date, "2026-12-09",
        "today is not a completed trading day"
    );
    assert_eq!(filled.average, 5.1);
    assert_eq!(state.regional().status()["regions"][0]["fromEsi"], 2);
    assert_eq!(state.regional().status()["gapFillQueue"], 0);

    // 已经有均价的不再排；没有历史的物品 24 小时内也不会再问
    post(&router, "/walk", body).await;
    assert_eq!(state.regional().queue_len(), 0);
    let _ = SOURCE_ESI;
}

#[tokio::test]
async fn an_unmirrored_region_is_never_queued() {
    let (_, state, esi) = market(Arc::new(EsiFake::default())).await;
    state.regional().want(10_000_999, 34);
    assert_eq!(state.regional().queue_len(), 0);
    assert!(!state.regional().fill_next(&esi).await);
}
