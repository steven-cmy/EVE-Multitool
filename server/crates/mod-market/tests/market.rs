//! 用本地假 ESI 服务器端到端测试采集和接口，不联网。

use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::SystemTime;

use axum::{
    body::Body,
    extract::{Path, Query, State},
    http::{header, HeaderMap, HeaderValue, Request, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use eve_mod_market::{collector, esi::EsiClient, http, model::EsiOrder};
use serde_json::{json, Value};
use tower::ServiceExt;

#[derive(Default)]
struct Fake {
    /// 第一次请求先返回 429
    throttle_first: bool,
    /// 第一轮的第 2 页带不同的 Last-Modified（模拟翻页途中数据更新）
    skew_first_round: bool,
    /// 历史接口一直返回 429，Retry-After 600 秒
    history_limited: bool,
    page1_hits: AtomicU32,
    page_hits: AtomicU32,
    history_hits: AtomicU32,
    throttled: AtomicU32,
    seen: Mutex<Vec<String>>,
}

fn order(id: i64, type_id: u32, buy: bool, price: f64, volume: i64, location: i64) -> Value {
    json!({
        "order_id": id, "type_id": type_id, "location_id": location, "price": price,
        "volume_remain": volume, "volume_total": volume, "is_buy_order": buy, "duration": 90,
        "issued": "2026-12-01T00:00:00Z", "min_volume": 1, "range": "region", "system_id": 30000142
    })
}

fn pages() -> Vec<Vec<Value>> {
    vec![
        vec![
            order(1, 34, false, 5.0, 100, 60003760),
            order(2, 34, true, 4.0, 200, 60003760),
        ],
        // 订单 2 又出现在第 2 页（翻页途中数据挪动），必须去重
        vec![
            order(2, 34, true, 4.0, 200, 60003760),
            order(3, 35, false, 9.0, 10, 60008494),
        ],
        vec![order(4, 34, false, 6.0, 50, 1_044_752_365_771)],
    ]
}

async fn orders_handler(
    State(fake): State<Arc<Fake>>,
    Path(_region): Path<u32>,
    Query(query): Query<HashMap<String, String>>,
    headers: HeaderMap,
) -> Response {
    assert!(
        headers.contains_key("x-compatibility-date"),
        "compat date header must be sent"
    );
    assert!(
        headers.contains_key(header::USER_AGENT),
        "user agent must be sent"
    );
    let page: usize = query
        .get("page")
        .and_then(|value| value.parse().ok())
        .unwrap_or(1);
    fake.seen.lock().unwrap().push(format!("page={page}"));
    if page == 1 {
        let hits = fake.page1_hits.fetch_add(1, Ordering::SeqCst);
        if fake.throttle_first && hits == 0 {
            fake.throttled.fetch_add(1, Ordering::SeqCst);
            return (
                StatusCode::TOO_MANY_REQUESTS,
                [(header::RETRY_AFTER, "0")],
                "slow down",
            )
                .into_response();
        }
    }
    let round_one = fake.page_hits.fetch_add(0, Ordering::SeqCst) == 0;
    if page == 2 {
        fake.page_hits.fetch_add(1, Ordering::SeqCst);
    }
    let all = pages();
    let body = all.get(page - 1).cloned().unwrap_or_default();
    let mut response = Json(body).into_response();
    let h = response.headers_mut();
    h.insert("x-pages", HeaderValue::from_static("3"));
    h.insert("x-ratelimit-limit", HeaderValue::from_static("12000/15m"));
    h.insert("x-ratelimit-remaining", HeaderValue::from_static("11000"));
    h.insert(
        header::EXPIRES,
        HeaderValue::from_str(&httpdate::fmt_http_date(
            SystemTime::now() + std::time::Duration::from_secs(300),
        ))
        .unwrap(),
    );
    let skewed = fake.skew_first_round && page == 2 && round_one;
    h.insert(
        header::LAST_MODIFIED,
        HeaderValue::from_static(if skewed {
            "Thu, 10 Dec 2026 03:10:25 GMT"
        } else {
            "Thu, 10 Dec 2026 03:10:20 GMT"
        }),
    );
    response
}

async fn history_handler(State(fake): State<Arc<Fake>>) -> Response {
    fake.history_hits.fetch_add(1, Ordering::SeqCst);
    if fake.history_limited {
        return (
            StatusCode::TOO_MANY_REQUESTS,
            [(header::RETRY_AFTER, "600")],
            "slow down",
        )
            .into_response();
    }
    Json(json!([{"date":"2026-12-09","average":5.1,"highest":5.5,"lowest":4.9,"volume":1000,"order_count":12}])).into_response()
}

async fn prices_handler() -> Response {
    Json(json!([{"type_id":34,"adjusted_price":3.5,"average_price":5.2},{"type_id":35,"average_price":9.0}])).into_response()
}

async fn spawn_fake(fake: Arc<Fake>) -> String {
    let app = Router::new()
        .route("/markets/{region}/orders/", get(orders_handler))
        .route("/markets/{region}/history/", get(history_handler))
        .route("/markets/prices/", get(prices_handler))
        .with_state(fake);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    format!("http://{address}")
}

fn client(base: &str) -> Arc<EsiClient> {
    Arc::new(EsiClient::new(base, "2026-11-19", "eve-multitool-test").with_fast_retries())
}

async fn request(
    router: &Router,
    method: &str,
    path: &str,
    body: Option<Value>,
    headers: &[(&str, &str)],
) -> (u16, HeaderMap, Value) {
    let mut builder = Request::builder().method(method).uri(path);
    for (name, value) in headers {
        builder = builder.header(*name, *value);
    }
    let request = match body {
        Some(body) => builder
            .header("content-type", "application/json")
            .body(Body::from(body.to_string()))
            .unwrap(),
        None => builder.body(Body::empty()).unwrap(),
    };
    let response = router.clone().oneshot(request).await.unwrap();
    let status = response.status().as_u16();
    let headers = response.headers().clone();
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    let value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (status, headers, value)
}

#[tokio::test]
async fn collects_all_pages_dedupes_and_groups_by_type() {
    let fake = Arc::new(Fake::default());
    let base = spawn_fake(Arc::clone(&fake)).await;
    let round = collector::fetch_region(&client(&base), 10_000_002)
        .await
        .unwrap();
    assert_eq!(round.pages, 3);
    assert_eq!(round.duplicates, 1);
    assert!(round.consistent);
    assert_eq!(round.by_type[&34].len(), 3);
    assert_eq!(round.by_type[&35].len(), 1);
}

#[tokio::test]
async fn retries_after_a_429_with_retry_after() {
    let fake = Arc::new(Fake {
        throttle_first: true,
        ..Fake::default()
    });
    let base = spawn_fake(Arc::clone(&fake)).await;
    let round = collector::fetch_region(&client(&base), 10_000_002)
        .await
        .unwrap();
    assert_eq!(fake.throttled.load(Ordering::SeqCst), 1);
    assert_eq!(round.by_type[&34].len(), 3);
}

#[tokio::test]
async fn refetches_the_round_when_pages_come_from_different_snapshots() {
    let fake = Arc::new(Fake {
        skew_first_round: true,
        ..Fake::default()
    });
    let base = spawn_fake(Arc::clone(&fake)).await;
    let round = collector::fetch_region(&client(&base), 10_000_002)
        .await
        .unwrap();
    assert!(round.consistent);
    assert_eq!(
        fake.page1_hits.load(Ordering::SeqCst),
        2,
        "the whole round is fetched twice"
    );
}

async fn loaded_router(fake: Arc<Fake>) -> (Router, Arc<http::MarketState>) {
    let base = spawn_fake(Arc::clone(&fake)).await;
    let esi = client(&base);
    let state = Arc::new(http::MarketState::new(
        Arc::clone(&esi),
        vec![10_000_002, 10_000_043],
    ));
    let round = collector::fetch_region(&esi, 10_000_002).await.unwrap();
    state.store().put(
        10_000_002,
        round.by_type,
        SystemTime::now(),
        round.meta.expires,
    );
    (http::routes(Arc::clone(&state)), state)
}

#[tokio::test]
async fn serves_snapshot_with_etag_and_cache_headers() {
    let (router, _) = loaded_router(Arc::new(Fake::default())).await;
    let (status, headers, body) = request(&router, "GET", "/10000002/snapshot", None, &[]).await;
    assert_eq!(status, 200);
    assert_eq!(body["regionId"], 10_000_002);
    let tritanium = body["types"]
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["typeId"] == 34)
        .unwrap();
    assert_eq!(tritanium["sell"]["best"], 5.0);
    assert_eq!(tritanium["buy"]["orderCount"], 1);
    assert!(headers["cache-control"]
        .to_str()
        .unwrap()
        .contains("s-maxage=60"));

    let etag = headers["etag"].to_str().unwrap().to_owned();
    let (status, _, _) = request(
        &router,
        "GET",
        "/10000002/snapshot",
        None,
        &[("if-none-match", &etag)],
    )
    .await;
    assert_eq!(status, 304);

    let (status, _, body) = request(
        &router,
        "GET",
        "/10000002/snapshot?station=60003760",
        None,
        &[],
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(body["stationId"], 60_003_760);
    let station_type = body["types"]
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["typeId"] == 34)
        .unwrap();
    assert_eq!(
        station_type["sell"]["orderCount"], 1,
        "the structure order is not in the station scope"
    );
    assert!(
        body["types"]
            .as_array()
            .unwrap()
            .iter()
            .all(|t| t["typeId"] != 35),
        "types without orders at the station are omitted"
    );
}

#[tokio::test]
async fn region_states_are_distinguished() {
    let (router, _) = loaded_router(Arc::new(Fake::default())).await;
    assert_eq!(
        request(&router, "GET", "/10000043/snapshot", None, &[])
            .await
            .0,
        503,
        "mirrored but not loaded yet"
    );
    assert_eq!(
        request(&router, "GET", "/10000999/snapshot", None, &[])
            .await
            .0,
        404,
        "not mirrored"
    );
}

#[tokio::test]
async fn batch_stats_and_orders() {
    let (router, _) = loaded_router(Arc::new(Fake::default())).await;
    let (status, _, body) = request(
        &router,
        "POST",
        "/stats",
        Some(json!({"regionId": 10_000_002, "typeIds": [34, 35, 99999]})),
        &[],
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(
        body["types"].as_array().unwrap().len(),
        2,
        "unknown types are omitted"
    );

    let too_many: Vec<u32> = (0..1001).collect();
    let (status, _, _) = request(
        &router,
        "POST",
        "/stats",
        Some(json!({"regionId": 10_000_002, "typeIds": too_many})),
        &[],
    )
    .await;
    assert_eq!(status, 400);

    let (status, _, body) = request(&router, "GET", "/10000002/34/orders", None, &[]).await;
    assert_eq!(status, 200);
    let list: Vec<EsiOrder> = serde_json::from_value(body).unwrap();
    assert_eq!(list.len(), 3);
}

#[tokio::test]
async fn history_and_reference_are_cached_until_expiry() {
    let fake = Arc::new(Fake::default());
    let (router, _) = loaded_router(Arc::clone(&fake)).await;
    for _ in 0..3 {
        let (status, _, body) = request(&router, "GET", "/10000002/34/history", None, &[]).await;
        assert_eq!(status, 200);
        assert_eq!(body[0]["order_count"], 12);
    }
    assert_eq!(
        fake.history_hits.load(Ordering::SeqCst),
        1,
        "repeat requests are served from cache"
    );

    let (status, _, body) = request(&router, "GET", "/reference", None, &[]).await;
    assert_eq!(status, 200);
    assert_eq!(body.as_array().unwrap().len(), 2);
    assert_eq!(
        request(&router, "GET", "/10000999/34/history", None, &[])
            .await
            .0,
        404
    );
}

#[tokio::test]
async fn a_429_with_a_long_retry_after_closes_the_gate_and_clients_get_503() {
    let fake = Arc::new(Fake {
        history_limited: true,
        ..Fake::default()
    });
    let (router, _) = loaded_router(Arc::clone(&fake)).await;
    let (status, headers, _) = request(&router, "GET", "/10000002/34/history", None, &[]).await;
    assert_eq!(status, 503);
    let retry: u64 = headers["retry-after"].to_str().unwrap().parse().unwrap();
    assert!(
        retry >= 500,
        "the full Retry-After is passed on, got {retry}"
    );
    // 闸门关着：后面的请求不再去打上游
    let (status, _, _) = request(&router, "GET", "/10000002/35/history", None, &[]).await;
    assert_eq!(status, 503);
    assert_eq!(fake.history_hits.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn universe_orders_merge_loaded_regions_and_report_coverage() {
    let (router, state) = loaded_router(Arc::new(Fake::default())).await;
    let (status, headers, body) = request(&router, "GET", "/universe/34/orders", None, &[]).await;
    assert_eq!(status, 200);
    assert_eq!(body["orders"].as_array().unwrap().len(), 3);
    assert_eq!(body["mirroredRegions"], json!([10_000_002, 10_000_043]));
    assert_eq!(
        body["loadedRegions"],
        json!([10_000_002]),
        "only the loaded region counts"
    );
    assert!(body["oldestFetchedAt"].as_i64().unwrap() > 0);
    assert!(headers["cache-control"]
        .to_str()
        .unwrap()
        .contains("max-age"));

    // 第二个星域也有数据后，订单合并，覆盖范围变成两个
    let base = spawn_fake(Arc::new(Fake::default())).await;
    let round = collector::fetch_region(&client(&base), 10_000_043)
        .await
        .unwrap();
    state
        .store()
        .put(10_000_043, round.by_type, SystemTime::now(), None);
    let (_, _, body) = request(&router, "GET", "/universe/34/orders", None, &[]).await;
    assert_eq!(body["orders"].as_array().unwrap().len(), 6);
    assert_eq!(body["loadedRegions"].as_array().unwrap().len(), 2);

    // 没有订单的物品：200 + 空列表（覆盖范围照常给）
    let (status, _, body) = request(&router, "GET", "/universe/99999/orders", None, &[]).await;
    assert_eq!(status, 200);
    assert!(body["orders"].as_array().unwrap().is_empty());
}

#[tokio::test]
async fn universe_orders_are_not_ready_before_any_region_loads() {
    let base = spawn_fake(Arc::new(Fake::default())).await;
    let state = Arc::new(http::MarketState::new(client(&base), vec![10_000_002]));
    let router = http::routes(state);
    let (status, headers, _) = request(&router, "GET", "/universe/34/orders", None, &[]).await;
    assert_eq!(status, 503);
    assert!(headers.contains_key("retry-after"));
}

#[tokio::test]
async fn walk_returns_fills_in_request_order_and_validates_requests() {
    let (router, _) = loaded_router(Arc::new(Fake::default())).await;
    let (status, headers, body) = request(
        &router,
        "POST",
        "/walk",
        Some(json!({
            "regionId": 10_000_002,
            "stationId": 60003760,
            "items": [
                {"typeId": 34, "quantity": 150},
                {"typeId": 99999, "quantity": 5},
                {"typeId": 34, "quantity": 2}
            ]
        })),
        &[],
    )
    .await;
    assert_eq!(status, 200);
    assert!(headers["cache-control"]
        .to_str()
        .unwrap()
        .contains("max-age=30"));
    let items = body["items"].as_array().unwrap();
    assert_eq!(items.len(), 3);
    assert_eq!(items[0]["typeId"], 34);
    assert_eq!(items[1]["typeId"], 99999);
    assert_eq!(items[2]["typeId"], 34);
    assert_eq!(items[0]["sell"]["filled"], 100);
    assert_eq!(items[0]["sell"]["total"], 500.0);
    assert_eq!(items[0]["sell"]["short"], true);
    assert_eq!(items[0]["buy"]["filled"], 150);
    assert_eq!(items[0]["buy"]["short"], false);
    assert_eq!(items[1]["buy"]["short"], true);
    assert_eq!(items[2]["sell"]["short"], false);

    for payload in [
        json!({"regionId": 10_000_002, "items": []}),
        json!({"regionId": 10_000_002, "items": (0..1001).map(|i| json!({"typeId": i, "quantity": 1})).collect::<Vec<_>>()}),
        json!({"regionId": 10_000_002, "items": [{"typeId": 34, "quantity": 0}]}),
        json!({"regionId": 10_000_002, "items": [{"typeId": 34, "quantity": -1}]}),
        json!({"regionId": 10_000_002, "items": [{"typeId": 34, "quantity": 1.5}]}),
    ] {
        let (status, _, _) = request(&router, "POST", "/walk", Some(payload), &[]).await;
        assert_eq!(status, 400);
    }

    let (status, _, _) = request(
        &router,
        "POST",
        "/walk",
        Some(json!({"regionId": 10_009_999, "items": [{"typeId": 34, "quantity": 1}]})),
        &[],
    )
    .await;
    assert_eq!(status, 404);

    let (status, _, _) = request(
        &router,
        "POST",
        "/walk",
        Some(json!({"regionId": 10_000_043, "items": [{"typeId": 34, "quantity": 1}]})),
        &[],
    )
    .await;
    assert_eq!(status, 503);
}

#[tokio::test]
async fn walk_and_stats_include_regional_average_without_extra_esi_requests() {
    use eve_mod_market::history::{today_utc, RegionalAverageRow};

    let fake = Arc::new(Fake::default());
    let (router, state) = loaded_router(Arc::clone(&fake)).await;
    // 构造一个早于今天的日期，保证是完整交易日
    let today = today_utc();
    let [year, month, day] = today
        .split('-')
        .map(|part| part.parse::<u32>().unwrap())
        .collect::<Vec<_>>()
        .try_into()
        .unwrap();
    let date = if day > 1 {
        format!("{year:04}-{month:02}-{:02}", day - 1)
    } else {
        "2020-01-01".to_owned()
    };
    state
        .history_store()
        .upsert_rows(
            &[RegionalAverageRow {
                region_id: 10_000_002,
                type_id: 34,
                date: date.clone(),
                average: 4.25,
                volume: 12345,
            }],
            "everef",
            1,
        )
        .await
        .unwrap();
    let history_hits = fake.history_hits.load(Ordering::SeqCst);

    let (status, _, body) = request(
        &router,
        "POST",
        "/walk",
        Some(json!({
            "regionId": 10_000_002,
            "items": [{"typeId": 34, "quantity": 10}, {"typeId": 35, "quantity": 1}]
        })),
        &[],
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(body["items"][0]["regionalAverage"]["average"], 4.25);
    assert_eq!(body["items"][0]["regionalAverage"]["date"], date);
    assert_eq!(body["items"][0]["regionalAverage"]["volume"], 12345);
    assert!(body["items"][1]["regionalAverage"].is_null());

    let (status, _, body) = request(
        &router,
        "POST",
        "/stats",
        Some(json!({"regionId": 10_000_002, "typeIds": [34, 35]})),
        &[],
    )
    .await;
    assert_eq!(status, 200);
    let tritanium = body["types"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["typeId"] == 34)
        .unwrap();
    assert_eq!(tritanium["regionalAverage"]["average"], 4.25);
    let pyerite = body["types"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["typeId"] == 35)
        .unwrap();
    assert!(pyerite["regionalAverage"].is_null());

    // 没有为均价发出任何 ESI 历史请求；缺失的 35 进了后台补缺队列
    assert_eq!(fake.history_hits.load(Ordering::SeqCst), history_hits);
    assert!(!state.backfill().is_empty().await);
}
