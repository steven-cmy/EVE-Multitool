use axum::{
    body::Body,
    http::{header, Request, StatusCode},
    Router,
};
use eve_core::{Config, Ctx, Module};
use eve_mod_share::{store::ShareStore, ShareModule};
use serde_json::{json, Value};
use tower::ServiceExt;

fn app(per_hour: usize, ttl_s: Option<i64>) -> Router {
    let module = ShareModule::with_store(ShareStore::in_memory(1024 * 1024, ttl_s), per_hour);
    let ctx = Ctx {
        config: Config::default(),
        started_at: std::time::Instant::now(),
        build: "t".into(),
        version: "t".into(),
        mounted: vec![],
    };
    module.routes(&ctx)
}

async fn send(app: &Router, request: Request<Body>) -> (StatusCode, axum::http::HeaderMap, Value) {
    let response = app.clone().oneshot(request).await.unwrap();
    let status = response.status();
    let headers = response.headers().clone();
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    (
        status,
        headers,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

fn post(body: &Value) -> Request<Body> {
    Request::builder()
        .method("POST")
        .uri("/snapshots")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(body.to_string()))
        .unwrap()
}

fn get(path: &str) -> Request<Body> {
    Request::builder().uri(path).body(Body::empty()).unwrap()
}

#[tokio::test]
async fn saves_and_reads_back_with_a_random_id() {
    let app = app(100, None);
    let data = json!({ "v": 1, "rows": [{ "typeID": 34, "quantity": 5 }] });
    let (status, _, created) =
        send(&app, post(&json!({ "kind": "appraisal", "data": data }))).await;
    assert_eq!(status, StatusCode::CREATED);
    let id = created["id"].as_str().unwrap().to_owned();
    assert_eq!(id.len(), 12);
    assert!(id.chars().all(|c| c.is_ascii_alphanumeric()));

    let (status, headers, snapshot) = send(&app, get(&format!("/snapshots/{id}"))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(snapshot["data"], data);
    assert_eq!(snapshot["kind"], "appraisal");
    assert_eq!(snapshot["id"], id);
    assert!(
        snapshot["expiresAt"].is_null(),
        "没配置保存天数就没有过期时间"
    );
    assert!(headers[header::CACHE_CONTROL]
        .to_str()
        .unwrap()
        .contains("max-age=300"));

    // 同样的内容再存一次得到新的 id
    let (_, _, again) = send(&app, post(&json!({ "kind": "appraisal", "data": data }))).await;
    assert_ne!(again["id"], created["id"]);
}

#[tokio::test]
async fn rejects_unknown_kinds_and_non_objects() {
    let app = app(100, None);
    let (status, _, body) = send(&app, post(&json!({ "kind": "files", "data": {} }))).await;
    assert_eq!(
        (status, body["error"].as_str()),
        (StatusCode::BAD_REQUEST, Some("bad_kind"))
    );
    let (status, _, body) = send(&app, post(&json!({ "kind": "appraisal", "data": [1, 2] }))).await;
    assert_eq!(
        (status, body["error"].as_str()),
        (StatusCode::BAD_REQUEST, Some("bad_data"))
    );
    let (status, _, _) = send(
        &app,
        Request::builder()
            .method("POST")
            .uri("/snapshots")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from("not json"))
            .unwrap(),
    )
    .await;
    assert!(status.is_client_error());
}

#[tokio::test]
async fn rejects_oversized_snapshots() {
    let app = app(100, None);
    let big = "x".repeat(1024 * 1024 + 10);
    let (status, _, body) = send(
        &app,
        post(&json!({ "kind": "appraisal", "data": { "blob": big } })),
    )
    .await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
    // 超过请求体上限的（解析前就拒绝）也是 413，没有 error 字段
    let huge = "x".repeat(2 * 1024 * 1024);
    let (status, _, _) = send(
        &app,
        post(&json!({ "kind": "appraisal", "data": { "blob": huge } })),
    )
    .await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(body["error"], "too_large");
}

#[tokio::test]
async fn limits_saves_per_client_and_does_not_count_rejected_requests() {
    let app = app(2, None);
    let ok = json!({ "kind": "appraisal", "data": { "a": 1 } });
    // 被挡回的请求不占次数
    for _ in 0..5 {
        let (status, _, _) = send(&app, post(&json!({ "kind": "nope", "data": {} }))).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
    }
    assert_eq!(send(&app, post(&ok)).await.0, StatusCode::CREATED);
    assert_eq!(send(&app, post(&ok)).await.0, StatusCode::CREATED);
    let (status, headers, body) = send(&app, post(&ok)).await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(body["error"], "rate_limited");
    assert!(headers.contains_key(header::RETRY_AFTER));

    // 不同来源各算各的
    let mut other = post(&ok);
    other
        .headers_mut()
        .insert("cf-connecting-ip", "203.0.113.9".parse().unwrap());
    assert_eq!(send(&app, other).await.0, StatusCode::CREATED);
}

#[tokio::test]
async fn unknown_or_malformed_ids_are_404() {
    let app = app(100, None);
    for path in [
        "/snapshots/aaaaaaaaaaaa",
        "/snapshots/short",
        "/snapshots/aaaaaaaaaaaa%2F..",
        "/snapshots/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    ] {
        let (status, _, _) = send(&app, get(path)).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{path}");
    }
}

#[tokio::test]
async fn reports_the_expiry_when_a_ttl_is_configured() {
    let app = app(100, Some(86_400));
    let (_, _, created) = send(
        &app,
        post(&json!({ "kind": "appraisal", "data": { "a": 1 } })),
    )
    .await;
    let id = created["id"].as_str().unwrap();
    let (status, headers, snapshot) = send(&app, get(&format!("/snapshots/{id}"))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        snapshot["expiresAt"].as_i64().unwrap() - snapshot["createdAt"].as_i64().unwrap(),
        86_400
    );
    assert!(headers.contains_key(header::CACHE_CONTROL));
}
