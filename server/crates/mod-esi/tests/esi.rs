use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Arc;

use axum::{
    body::Body,
    extract::State,
    http::{Request, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use eve_core::{Config, Ctx, Module};
use eve_mod_esi::{client::UpstreamClient, EsiModule};
use serde_json::{json, Value};
use tower::ServiceExt;

struct Fake {
    industry_hits: AtomicU32,
    names_hits: AtomicU32,
    down: AtomicBool,
}

async fn industry(State(fake): State<Arc<Fake>>) -> Response {
    fake.industry_hits.fetch_add(1, Ordering::SeqCst);
    if fake.down.load(Ordering::SeqCst) {
        return StatusCode::BAD_GATEWAY.into_response();
    }
    (
        [("expires", "Thu, 01 Jan 2099 00:00:00 GMT")],
        Json(json!([{ "solar_system_id": 30000142, "cost_indices": [{ "activity": "manufacturing", "cost_index": 0.05 }] }])),
    )
        .into_response()
}

/// 31 是无效 id：包含它的批次整批 404，和 ESI 一样
async fn names(State(fake): State<Arc<Fake>>, Json(ids): Json<Vec<i64>>) -> Response {
    fake.names_hits.fetch_add(1, Ordering::SeqCst);
    if ids.contains(&31) || ids.iter().any(|id| *id >= 5000) {
        return StatusCode::NOT_FOUND.into_response();
    }
    Json(
        ids.iter()
            .map(|id| json!({ "id": id, "name": format!("name-{id}"), "category": "character" }))
            .collect::<Vec<_>>(),
    )
    .into_response()
}

async fn setup() -> (Router, Arc<Fake>) {
    let fake = Arc::new(Fake {
        industry_hits: AtomicU32::new(0),
        names_hits: AtomicU32::new(0),
        down: AtomicBool::new(false),
    });
    let app = Router::new()
        .route("/industry/systems/", get(industry))
        .route("/universe/names/", post(names))
        .with_state(Arc::clone(&fake));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let module = EsiModule::with_client(UpstreamClient::new(
        &base,
        "2026-11-19",
        "eve-multitool-test",
    ));
    let ctx = Ctx {
        config: Config::default(),
        started_at: std::time::Instant::now(),
        build: "t".into(),
        version: "0".into(),
        mounted: vec![],
    };
    (module.routes(&ctx), fake)
}

async fn call(
    app: &Router,
    method: &str,
    path: &str,
    body: Option<Value>,
) -> (StatusCode, Value, axum::http::HeaderMap) {
    let mut request = Request::builder().method(method).uri(path);
    let body = match body {
        Some(value) => {
            request = request.header("content-type", "application/json");
            Body::from(value.to_string())
        }
        None => Body::empty(),
    };
    let response = app
        .clone()
        .oneshot(request.body(body).unwrap())
        .await
        .unwrap();
    let status = response.status();
    let headers = response.headers().clone();
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        headers,
    )
}

#[tokio::test]
async fn industry_systems_are_cached_until_expires() {
    let (app, fake) = setup().await;
    let (status, body, headers) = call(&app, "GET", "/industry/systems", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body[0]["solar_system_id"], 30000142);
    assert!(headers["cache-control"]
        .to_str()
        .unwrap()
        .starts_with("public, max-age="));
    call(&app, "GET", "/industry/systems", None).await;
    call(&app, "GET", "/industry/systems", None).await;
    assert_eq!(
        fake.industry_hits.load(Ordering::SeqCst),
        1,
        "one upstream request serves everyone"
    );
}

#[tokio::test]
async fn industry_systems_fail_with_502_when_upstream_is_down_and_nothing_cached() {
    let (app, fake) = setup().await;
    fake.down.store(true, Ordering::SeqCst);
    assert_eq!(
        call(&app, "GET", "/industry/systems", None).await.0,
        StatusCode::BAD_GATEWAY
    );
}

#[tokio::test]
async fn names_are_cached_and_invalid_ids_are_isolated() {
    let (app, fake) = setup().await;
    let (status, body, _) = call(
        &app,
        "POST",
        "/universe/names",
        Some(json!([30, 31, 32, 30])),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let mut ids: Vec<i64> = body
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["id"].as_i64().unwrap())
        .collect();
    ids.sort_unstable();
    assert_eq!(ids, [30, 32], "the invalid id is dropped, the rest survive");
    let hits = fake.names_hits.load(Ordering::SeqCst);
    // 再问一次：有效的和已知无效的都不再打上游
    let (_, again, _) = call(&app, "POST", "/universe/names", Some(json!([30, 31, 32]))).await;
    assert_eq!(again.as_array().unwrap().len(), 2);
    assert_eq!(fake.names_hits.load(Ordering::SeqCst), hits);
}

#[tokio::test]
async fn ids_beyond_int32_are_never_sent_upstream() {
    let (app, fake) = setup().await;
    let (status, body, _) = call(
        &app,
        "POST",
        "/universe/names",
        Some(json!([30, 99_999_999_999_i64])),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body.as_array().unwrap().len(), 1);
    assert_eq!(fake.names_hits.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn names_reject_bad_requests() {
    let (app, _) = setup().await;
    assert_eq!(
        call(&app, "POST", "/universe/names", Some(json!([])))
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        call(&app, "POST", "/universe/names", Some(json!([1, -2])))
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
    let many: Vec<i64> = (1..=1001).collect();
    assert_eq!(
        call(&app, "POST", "/universe/names", Some(json!(many)))
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
}

#[tokio::test]
async fn other_esi_routes_are_not_proxied() {
    let (app, _) = setup().await;
    assert_eq!(
        call(&app, "GET", "/characters/1/", None).await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        call(&app, "GET", "/markets/10000002/orders/", None).await.0,
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn a_batch_of_invalid_ids_cannot_burn_through_the_error_budget() {
    let (app, fake) = setup().await;
    let ids: Vec<i64> = (5000..6000).collect();
    let (status, body, _) = call(&app, "POST", "/universe/names", Some(json!(ids))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body.as_array().unwrap().len(), 0);
    assert!(
        fake.names_hits.load(Ordering::SeqCst) <= 13,
        "one call makes at most a dozen failing upstream requests, made {}",
        fake.names_hits.load(Ordering::SeqCst)
    );
    // 已经单独确认无效的 id 记入缓存，再问不会重复打上游；没问完的下次接着拆
    let before = fake.names_hits.load(Ordering::SeqCst);
    call(&app, "POST", "/universe/names", Some(json!(ids))).await;
    assert!(fake.names_hits.load(Ordering::SeqCst) - before <= 13);
}
