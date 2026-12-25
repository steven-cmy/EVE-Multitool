//! 军团进出：EveWho 缓存命中/过期/过期缓存兜底、429 退避、HTTP 状态，EveWho 用本地假服务。

use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;

use axum::{
    body::Body,
    extract::{Path, State},
    http::{header, Request, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use eve_mod_esi::client::UpstreamClient;
use eve_mod_kills::{
    db::KillsDb,
    evewho::{corporation_moves, corporation_roster, EveWhoClient, EveWhoError, CACHE_TTL_SECS},
    intel::{self, IntelState},
};
use serde_json::{json, Value};
use tower::ServiceExt;

#[derive(Default)]
struct Fake {
    hits: AtomicUsize,
    fail: AtomicBool,
    /// 下一个请求回 429
    throttle: AtomicBool,
}

async fn handle(
    State(fake): State<Arc<Fake>>,
    Path((kind, corp)): Path<(String, i64)>,
) -> Response {
    fake.hits.fetch_add(1, Ordering::SeqCst);
    if corp == 404 {
        return StatusCode::NOT_FOUND.into_response();
    }
    if fake.throttle.swap(false, Ordering::SeqCst) {
        return (StatusCode::TOO_MANY_REQUESTS, [(header::RETRY_AFTER, "1")]).into_response();
    }
    if fake.fail.load(Ordering::SeqCst) {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    let characters = if kind == "corpjoined" {
        json!([
            {"id": 1, "start_date": "2026/12/18 11:49", "end_date": null},
            {"id": 2, "start_date": "2026/12/17 01:00", "end_date": "2026/12/18 02:00"},
            {"id": 3, "start_date": "2026/12/10 08:30", "end_date": ""}
        ])
    } else {
        json!([
            {"id": 2, "start_date": "2026/12/17 01:00", "end_date": "2026/12/18 02:00"},
            {"id": 4, "start_date": "2026/11/01 00:00", "end_date": "2026/12/01 00:00"}
        ])
    };
    Json(json!({"characters": characters, "pagination": {"page": 1, "pages": 1}})).into_response()
}

async fn handle_roster(
    State(fake): State<Arc<Fake>>,
    Path((corp, page)): Path<(i64, u32)>,
) -> Response {
    fake.hits.fetch_add(1, Ordering::SeqCst);
    if corp == 404 {
        return StatusCode::NOT_FOUND.into_response();
    }
    if fake.fail.load(Ordering::SeqCst) {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    let characters = match page {
        1 => json!([{"character_id": 11, "name": "Aafen"}, {"character_id": 12, "name": "Aarae"}]),
        2 => json!([{"character_id": 13, "name": "Zeratul"}]),
        _ => json!([]),
    };
    Json(json!({
        "info": [{"corporation_id": corp, "name": "Corp", "memberCount": 4}],
        "characters": characters,
        "pagination": {"page": page, "limit": 2, "total": 3, "pages": 2}
    }))
    .into_response()
}

async fn fake_evewho() -> (String, Arc<Fake>) {
    let fake = Arc::new(Fake::default());
    let app = Router::new()
        .route("/api/{kind}/{corp}", get(handle))
        .route("/api/corplist/{corp}/page/{page}", get(handle_roster))
        .with_state(Arc::clone(&fake));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (format!("http://{address}"), fake)
}

const NOW: i64 = 1_800_000_000;

#[tokio::test]
async fn first_call_fetches_both_lists_then_the_cache_answers() {
    let (base, fake) = fake_evewho().await;
    let client = EveWhoClient::new(&base, "test");
    let db = KillsDb::in_memory();

    let first = corporation_moves(&db, &client, 7, NOW).await.unwrap();
    assert_eq!(fake.hits.load(Ordering::SeqCst), 2, "one request per list");
    let joined: Vec<(i64, &str)> = first
        .joined
        .iter()
        .map(|m| (m.id, m.start.as_str()))
        .collect();
    assert_eq!(
        joined,
        [(1, "2026-12-18T11:49:00Z"), (3, "2026-12-10T08:30:00Z")],
        "the member who already left is not a current member"
    );
    let departed: Vec<(i64, Option<&str>)> = first
        .departed
        .iter()
        .map(|m| (m.id, m.end.as_deref()))
        .collect();
    assert_eq!(
        departed,
        [
            (2, Some("2026-12-18T02:00:00Z")),
            (4, Some("2026-12-01T00:00:00Z"))
        ]
    );
    assert_eq!(
        (first.source.as_str(), first.fetched_at, first.stale),
        ("evewho", NOW, false)
    );

    let again = corporation_moves(&db, &client, 7, NOW + CACHE_TTL_SECS - 1)
        .await
        .unwrap();
    assert_eq!(
        fake.hits.load(Ordering::SeqCst),
        2,
        "cache hit, no upstream call"
    );
    assert_eq!((again.fetched_at, again.stale), (NOW, false));

    let refreshed = corporation_moves(&db, &client, 7, NOW + CACHE_TTL_SECS)
        .await
        .unwrap();
    assert_eq!(
        fake.hits.load(Ordering::SeqCst),
        4,
        "expired, fetched again"
    );
    assert_eq!(refreshed.fetched_at, NOW + CACHE_TTL_SECS);
}

#[tokio::test]
async fn upstream_failure_serves_stale_cache_or_fails() {
    let (base, fake) = fake_evewho().await;
    let client = EveWhoClient::new(&base, "test");
    let db = KillsDb::in_memory();

    fake.fail.store(true, Ordering::SeqCst);
    let nothing = corporation_moves(&db, &client, 8, NOW).await;
    assert!(
        matches!(nothing, Err(EveWhoError::Status(500))),
        "no cache and upstream down is an error: {nothing:?}"
    );

    fake.fail.store(false, Ordering::SeqCst);
    corporation_moves(&db, &client, 8, NOW).await.unwrap();
    fake.fail.store(true, Ordering::SeqCst);
    let stale = corporation_moves(&db, &client, 8, NOW + 2 * CACHE_TTL_SECS)
        .await
        .unwrap();
    assert!(stale.stale);
    assert_eq!(
        stale.fetched_at, NOW,
        "reports when the data was really fetched"
    );
    assert_eq!(stale.joined.len(), 2);
}

#[tokio::test]
async fn too_many_requests_waits_for_retry_after_and_retries() {
    let (base, fake) = fake_evewho().await;
    let client = EveWhoClient::new(&base, "test");
    let db = KillsDb::in_memory();
    fake.throttle.store(true, Ordering::SeqCst);
    let started = std::time::Instant::now();
    let moves = corporation_moves(&db, &client, 9, NOW).await.unwrap();
    assert!(
        started.elapsed() >= std::time::Duration::from_millis(950),
        "backs off for the Retry-After seconds"
    );
    assert_eq!(moves.joined.len(), 2);
    assert_eq!(
        fake.hits.load(Ordering::SeqCst),
        3,
        "the throttled call, its retry, then the second list"
    );
}

#[tokio::test]
async fn roster_caches_each_page_and_falls_back_to_stale() {
    let (base, fake) = fake_evewho().await;
    let client = EveWhoClient::new(&base, "test");
    let db = KillsDb::in_memory();

    let first = corporation_roster(&db, &client, 7, 1, NOW).await.unwrap();
    let names: Vec<(i64, &str)> = first
        .members
        .iter()
        .map(|m| (m.id, m.name.as_str()))
        .collect();
    assert_eq!(names, [(11, "Aafen"), (12, "Aarae")]);
    assert_eq!((first.page, first.pages, first.total), (1, 2, 3));

    let second = corporation_roster(&db, &client, 7, 2, NOW).await.unwrap();
    assert_eq!(second.members[0].id, 13, "each page has its own cache");
    corporation_roster(&db, &client, 7, 1, NOW + CACHE_TTL_SECS - 1)
        .await
        .unwrap();
    assert_eq!(fake.hits.load(Ordering::SeqCst), 2, "page 1 was cached");

    fake.fail.store(true, Ordering::SeqCst);
    let stale = corporation_roster(&db, &client, 7, 1, NOW + CACHE_TTL_SECS)
        .await
        .unwrap();
    assert_eq!((stale.stale, stale.fetched_at), (true, NOW));
    assert!(corporation_roster(&db, &client, 8, 1, NOW).await.is_err());
}

#[tokio::test]
async fn http_route_maps_failures_to_statuses() {
    let (base, fake) = fake_evewho().await;
    let esi = UpstreamClient::new("http://127.0.0.1:1", "2026-11-19", "test");
    let state = Arc::new(
        IntelState::new(Arc::new(KillsDb::in_memory()), esi)
            .with_evewho(EveWhoClient::new(&base, "test")),
    );
    let call = |path: &'static str| {
        let routes = intel::routes(Arc::clone(&state));
        async move {
            let response = routes
                .oneshot(Request::get(path).body(Body::empty()).unwrap())
                .await
                .unwrap();
            let status = response.status();
            let body = axum::body::to_bytes(response.into_body(), usize::MAX)
                .await
                .unwrap();
            (status, serde_json::from_slice::<Value>(&body).unwrap())
        }
    };
    let (status, body) = call("/corporation/7/moves").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["source"], "evewho");
    assert_eq!(body["joined"][0]["id"], 1);
    assert!(body["joined"][0].get("end").is_none());
    assert_eq!(
        call("/corporation/404/moves").await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        call("/corporation/0/moves").await.0,
        StatusCode::BAD_REQUEST
    );

    let (status, body) = call("/corporation/7/members?page=2").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["members"], json!([{"id": 13, "name": "Zeratul"}]));
    assert_eq!(body["total"], 3);
    assert_eq!(
        call("/corporation/404/members").await.0,
        StatusCode::NOT_FOUND
    );
    for page in ["0", "101"] {
        let path: &'static str = format!("/corporation/7/members?page={page}").leak();
        assert_eq!(call(path).await.0, StatusCode::BAD_REQUEST);
    }

    fake.fail.store(true, Ordering::SeqCst);
    assert_eq!(
        call("/corporation/55/moves").await.0,
        StatusCode::BAD_GATEWAY,
        "nothing cached and EveWho is down"
    );
}
