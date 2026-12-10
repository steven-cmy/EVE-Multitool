use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::{
    body::Body,
    extract::{Path, State},
    http::{header, Request, StatusCode},
    response::{IntoResponse, Redirect, Response},
    routing::get,
    Json, Router,
};
use eve_core::{Config, Ctx, Module};
use eve_mod_sde::{service::SdeService, store::SdeStore, upstream::SdeUpstream, SdeModule};
use serde_json::{json, Value};
use tower::ServiceExt;

struct Fake {
    release: Mutex<String>,
    /// 表 → version
    versions: Mutex<HashMap<String, String>>,
    /// 记录内容里的“版本号”，改它就等于数据变了
    content: Mutex<String>,
    index_hits: AtomicU32,
    record_hits: AtomicU32,
    table_hits: AtomicU32,
    down: AtomicBool,
    rate_limited: AtomicBool,
}

async fn latest(State(fake): State<Arc<Fake>>) -> Response {
    fake.index_hits.fetch_add(1, Ordering::SeqCst);
    Redirect::temporary(&format!("/tranquility/{}/", fake.release.lock().unwrap())).into_response()
}

async fn index(State(fake): State<Arc<Fake>>, Path(release): Path<String>) -> Response {
    if fake.down.load(Ordering::SeqCst) || *fake.release.lock().unwrap() != release {
        return StatusCode::NOT_FOUND.into_response();
    }
    let tables: serde_json::Map<String, Value> = fake
        .versions
        .lock()
        .unwrap()
        .iter()
        .map(|(name, version)| (name.clone(), json!({ "version": version })))
        .collect();
    Json(json!({ "release": release, "buildNumber": 7, "releaseDate": "2026-12-10T11:07:53Z", "tables": tables })).into_response()
}

async fn record(
    State(fake): State<Arc<Fake>>,
    Path((release, table, file)): Path<(String, String, String)>,
    headers: axum::http::HeaderMap,
) -> Response {
    fake.record_hits.fetch_add(1, Ordering::SeqCst);
    if fake.rate_limited.load(Ordering::SeqCst) {
        return (StatusCode::TOO_MANY_REQUESTS, [("retry-after", "120")]).into_response();
    }
    if fake.down.load(Ordering::SeqCst) {
        return StatusCode::BAD_GATEWAY.into_response();
    }
    let id: u32 = file.trim_end_matches(".json").parse().unwrap();
    if *fake.release.lock().unwrap() != release || id >= 9000 {
        return StatusCode::NOT_FOUND.into_response();
    }
    let content = fake.content.lock().unwrap().clone();
    let etag = format!("W/\"{table}-{id}-{content}\"");
    if headers
        .get(header::IF_NONE_MATCH)
        .and_then(|v| v.to_str().ok())
        == Some(etag.as_str())
    {
        return StatusCode::NOT_MODIFIED.into_response();
    }
    (
        [(header::ETAG, etag)],
        Json(json!({ "typeID": id, "content": content })),
    )
        .into_response()
}

async fn whole(
    State(fake): State<Arc<Fake>>,
    Path((_release, file)): Path<(String, String)>,
) -> Response {
    fake.table_hits.fetch_add(1, Ordering::SeqCst);
    let name = file.trim_end_matches(".jsonl");
    format!("{{\"id\":1,\"t\":\"{name}\"}}\n{{\"id\":2,\"t\":\"{name}\"}}\n").into_response()
}

struct Harness {
    app: Router,
    fake: Arc<Fake>,
}

async fn setup(index_ttl: Duration) -> Harness {
    let fake = Arc::new(Fake {
        release: Mutex::new("R1".to_owned()),
        versions: Mutex::new(HashMap::from([
            ("types".to_owned(), "t1".to_owned()),
            ("groups".to_owned(), "g1".to_owned()),
        ])),
        content: Mutex::new("a".to_owned()),
        index_hits: AtomicU32::new(0),
        record_hits: AtomicU32::new(0),
        table_hits: AtomicU32::new(0),
        down: AtomicBool::new(false),
        rate_limited: AtomicBool::new(false),
    });
    let router = Router::new()
        .route("/tranquility/latest/", get(latest))
        .route("/tranquility/{release}/", get(index))
        .route("/tranquility/{release}/{table}/{file}", get(record))
        .route("/tranquility/{release}/{file}", get(whole))
        .with_state(Arc::clone(&fake));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    let upstream = SdeUpstream::new(&base, "tranquility", "eve-multitool-test");
    let service = SdeService::with_index_ttl(upstream, SdeStore::in_memory(), index_ttl);
    let module = SdeModule::with_service(service);
    let ctx = Ctx {
        config: Config::default(),
        started_at: std::time::Instant::now(),
        build: "t".into(),
        version: "0".into(),
        mounted: vec![],
    };
    Harness {
        app: module.routes(&ctx),
        fake,
    }
}

struct Reply {
    status: u16,
    headers: axum::http::HeaderMap,
    body: String,
}

impl Reply {
    fn json(&self) -> Value {
        serde_json::from_str(&self.body).unwrap()
    }
    fn header(&self, name: &str) -> &str {
        self.headers
            .get(name)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
    }
}

async fn get_path(app: &Router, path: &str, extra: &[(&str, &str)]) -> Reply {
    let mut request = Request::builder().uri(path);
    for (name, value) in extra {
        request = request.header(*name, *value);
    }
    let response = app
        .clone()
        .oneshot(request.body(Body::empty()).unwrap())
        .await
        .unwrap();
    let status = response.status().as_u16();
    let headers = response.headers().clone();
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    Reply {
        status,
        headers,
        body: String::from_utf8_lossy(&bytes).into_owned(),
    }
}

async fn eventually<F: Fn() -> bool>(what: &str, check: F) {
    for _ in 0..100 {
        if check() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("timed out waiting for {what}");
}

#[tokio::test]
async fn first_request_fetches_once_then_serves_from_the_store() {
    let h = setup(Duration::from_secs(300)).await;
    let first = get_path(&h.app, "/types/587", &[]).await;
    assert_eq!(first.status, 200);
    assert_eq!(first.json()["typeID"], 587);
    assert_eq!(first.header("x-sde-cache"), "miss");
    assert_eq!(first.header("x-sde-release"), "R1");
    assert!(first.header("cache-control").contains("max-age=3600"));
    let second = get_path(&h.app, "/types/587", &[]).await;
    assert_eq!(second.header("x-sde-cache"), "hit");
    assert_eq!(second.body, first.body);
    assert_eq!(h.fake.record_hits.load(Ordering::SeqCst), 1);
    assert_eq!(h.fake.index_hits.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn concurrent_requests_for_one_record_become_one_upstream_request() {
    let h = setup(Duration::from_secs(300)).await;
    let mut tasks = Vec::new();
    for _ in 0..20 {
        let app = h.app.clone();
        tasks.push(tokio::spawn(async move {
            get_path(&app, "/types/34", &[]).await
        }));
    }
    for task in tasks {
        assert_eq!(task.await.unwrap().status, 200);
    }
    assert_eq!(h.fake.record_hits.load(Ordering::SeqCst), 1);
    assert_eq!(h.fake.index_hits.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn missing_ids_are_remembered_briefly() {
    let h = setup(Duration::from_secs(300)).await;
    for _ in 0..3 {
        let reply = get_path(&h.app, "/types/9999", &[]).await;
        assert_eq!(reply.status, 404);
        assert_eq!(reply.header("cache-control"), "public, max-age=60");
    }
    assert_eq!(h.fake.record_hits.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn only_whitelisted_tables_and_numeric_ids_are_forwarded() {
    let h = setup(Duration::from_secs(300)).await;
    for path in [
        "/secrets/1",
        "/types/abc",
        "/types/1.json",
        "/types/-1",
        "/types/99999999999",
        "/types", // 大表不允许整表
        "/typeDogma",
        "/_changes",
        "/_changes/tranquility@x",
    ] {
        let reply = get_path(&h.app, path, &[]).await;
        assert_eq!(reply.status, 400, "{path}");
    }
    assert_eq!(h.fake.record_hits.load(Ordering::SeqCst), 0);
    assert_eq!(h.fake.table_hits.load(Ordering::SeqCst), 0);
    assert_eq!(h.fake.index_hits.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn small_tables_are_served_whole_and_cached() {
    let h = setup(Duration::from_secs(300)).await;
    let first = get_path(&h.app, "/groups", &[]).await;
    assert_eq!(first.status, 200);
    assert_eq!(first.header("content-type"), "application/x-ndjson");
    assert_eq!(first.body.lines().count(), 2);
    let second = get_path(&h.app, "/groups", &[]).await;
    assert_eq!(second.header("x-sde-cache"), "hit");
    assert_eq!(h.fake.table_hits.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn conditional_requests_get_304() {
    let h = setup(Duration::from_secs(300)).await;
    let first = get_path(&h.app, "/types/10", &[]).await;
    let etag = first.header("etag").to_owned();
    assert!(!etag.is_empty());
    let again = get_path(&h.app, "/types/10", &[("if-none-match", &etag)]).await;
    assert_eq!(again.status, 304);
}

#[tokio::test]
async fn a_new_table_version_serves_old_data_then_refreshes_in_the_background() {
    let h = setup(Duration::ZERO).await;
    let first = get_path(&h.app, "/types/1", &[]).await;
    assert_eq!(first.json()["content"], "a");

    // CCP 发了新 release，types 表变了
    *h.fake.release.lock().unwrap() = "R2".to_owned();
    h.fake
        .versions
        .lock()
        .unwrap()
        .insert("types".into(), "t2".into());
    *h.fake.content.lock().unwrap() = "b".to_owned();

    // 索引还是旧的，这次读到的仍是旧数据，同时触发后台刷新索引
    let second = get_path(&h.app, "/types/1", &[]).await;
    assert_eq!(second.json()["content"], "a");
    eventually("index refresh", || {
        h.fake.index_hits.load(Ordering::SeqCst) >= 2
    })
    .await;

    // 索引新了：条目版本落后，先给旧的、后台更新
    let mut stale_seen = false;
    for _ in 0..100 {
        let reply = get_path(&h.app, "/types/1", &[]).await;
        if reply.header("x-sde-cache") == "stale" {
            assert_eq!(reply.json()["content"], "a");
            assert!(reply.header("cache-control").contains("max-age=60"));
            stale_seen = true;
        }
        if reply.json()["content"] == "b" {
            assert!(stale_seen, "should have served stale data first");
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("record was never refreshed");
}

#[tokio::test]
async fn unchanged_content_is_revalidated_with_a_304() {
    let h = setup(Duration::ZERO).await;
    let first = get_path(&h.app, "/groups/5", &[]).await;
    assert_eq!(first.status, 200_u16);
    // release 换了、表版本变了，但这条记录的内容（etag）没变
    *h.fake.release.lock().unwrap() = "R2".to_owned();
    h.fake
        .versions
        .lock()
        .unwrap()
        .insert("groups".into(), "g2".into());
    get_path(&h.app, "/groups/5", &[]).await;
    eventually("index refresh", || {
        h.fake.index_hits.load(Ordering::SeqCst) >= 2
    })
    .await;
    get_path(&h.app, "/groups/5", &[]).await; // stale + 后台 If-None-Match
    eventually("revalidation", || {
        h.fake.record_hits.load(Ordering::SeqCst) >= 2
    })
    .await;
    tokio::time::sleep(Duration::from_millis(100)).await;
    let reply = get_path(&h.app, "/groups/5", &[]).await;
    assert_eq!(reply.header("x-sde-cache"), "hit");
    assert_eq!(reply.json()["content"], "a");
}

#[tokio::test]
async fn upstream_trouble_falls_back_to_stored_data() {
    let h = setup(Duration::ZERO).await;
    get_path(&h.app, "/types/2", &[]).await;
    *h.fake.release.lock().unwrap() = "R2".to_owned();
    h.fake
        .versions
        .lock()
        .unwrap()
        .insert("types".into(), "t2".into());
    get_path(&h.app, "/types/2", &[]).await;
    eventually("index refresh", || {
        h.fake.index_hits.load(Ordering::SeqCst) >= 2
    })
    .await;
    h.fake.down.store(true, Ordering::SeqCst);
    for _ in 0..3 {
        let reply = get_path(&h.app, "/types/2", &[]).await;
        assert_eq!(reply.status, 200);
        assert_eq!(reply.json()["content"], "a");
    }
    // 没存过的拿不到：502
    let missing = get_path(&h.app, "/types/3", &[]).await;
    assert!(matches!(missing.status, 502 | 503), "{}", missing.status);
}

#[tokio::test]
async fn rate_limit_responses_close_the_gate_for_everything() {
    let h = setup(Duration::from_secs(300)).await;
    get_path(&h.app, "/types/1", &[]).await;
    h.fake.rate_limited.store(true, Ordering::SeqCst);
    let limited = get_path(&h.app, "/types/2", &[]).await;
    assert_eq!(limited.status, 503);
    assert_eq!(limited.header("retry-after"), "120");
    let hits = h.fake.record_hits.load(Ordering::SeqCst);
    // 闸门关着：别的 id 不会再去打上游
    let other = get_path(&h.app, "/types/3", &[]).await;
    assert_eq!(other.status, 503);
    assert_eq!(h.fake.record_hits.load(Ordering::SeqCst), hits);
    // 已经存下的照常给
    assert_eq!(get_path(&h.app, "/types/1", &[]).await.status, 200);
}

#[tokio::test]
async fn release_endpoint_reports_the_current_release() {
    let h = setup(Duration::from_secs(300)).await;
    let reply = get_path(&h.app, "/release", &[]).await;
    assert_eq!(reply.status, 200);
    assert_eq!(reply.json()["release"], "R1");
    assert_eq!(reply.json()["buildNumber"], 7);
}
