//! 懒加载 zkb：用本地假 zKill 和内存 SQLite 测试，不联网。

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::{
    body::Body,
    extract::{Path, State},
    http::{Request, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use eve_mod_kills::batch::Batcher;
use eve_mod_kills::db::KillsDb;
use eve_mod_kills::http::{self, KillsState};
use eve_mod_kills::model::ArchiveKill;
use eve_mod_kills::zkb::{self, ZkillClient, ZkillError};
use serde_json::{json, Value};
use tower::ServiceExt;

fn now() -> i64 {
    i64::try_from(
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs(),
    )
    .unwrap()
}

fn archive_kill(id: i64, time: &str) -> ArchiveKill {
    serde_json::from_value(json!({
        "killmail_id": id,
        "killmail_time": time,
        "solar_system_id": 30000142,
        "victim": { "alliance_id": 99, "corporation_id": 98, "character_id": 97, "ship_type_id": 587, "damage_taken": 100 },
        "attackers": [{ "character_id": 1, "corporation_id": 2, "alliance_id": 3, "ship_type_id": 11, "damage_done": 100, "final_blow": true }]
    }))
    .unwrap()
}

#[derive(Clone)]
enum Reply {
    Found,
    Empty,
    TooMany,
    Forbidden,
    ErrorBody,
}

struct Fake {
    hits: AtomicU32,
    reply: Mutex<Reply>,
    agents: Mutex<Vec<String>>,
}

async fn kill(
    State(fake): State<Arc<Fake>>,
    Path(id): Path<i64>,
    headers: axum::http::HeaderMap,
) -> Response {
    fake.hits.fetch_add(1, Ordering::SeqCst);
    fake.agents.lock().unwrap().push(
        headers
            .get("user-agent")
            .and_then(|value| value.to_str().ok())
            .unwrap_or_default()
            .to_owned(),
    );
    let reply = fake.reply.lock().unwrap().clone();
    match reply {
        Reply::Found => Json(json!([{
            "killmail_id": id,
            "zkb": {"hash": "deadbeef", "totalValue": 4242.5, "points": 11, "npc": false, "solo": true, "awox": false, "locationID": 777, "labels": ["solo", "loc:nullsec"]}
        }]))
        .into_response(),
        Reply::Empty => Json(json!([])).into_response(),
        Reply::TooMany => (StatusCode::TOO_MANY_REQUESTS, [("retry-after", "120")]).into_response(),
        Reply::Forbidden => StatusCode::FORBIDDEN.into_response(),
        Reply::ErrorBody => Json(json!({"error": "nope"})).into_response(),
    }
}

async fn spawn(reply: Reply) -> (Arc<Fake>, ZkillClient) {
    let fake = Arc::new(Fake {
        hits: AtomicU32::new(0),
        reply: Mutex::new(reply),
        agents: Mutex::new(Vec::new()),
    });
    // 路径末尾的斜杠必须保留：没有斜杠的请求在这里是 404
    let app = Router::new()
        .route("/api/killID/{id}/", get(kill))
        .with_state(Arc::clone(&fake));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (
        fake,
        ZkillClient::new(&format!("http://{address}/"), "eve-multitool-test"),
    )
}

async fn db_with_archive_kills() -> Arc<KillsDb> {
    let db = Arc::new(KillsDb::in_memory());
    db.insert_archive(&[
        archive_kill(1, "2026-12-01T10:00:00Z"),
        archive_kill(2, "2026-12-01T10:01:00Z"),
    ])
    .await
    .unwrap();
    db
}

async fn post_ids(router: &Router, ids: &[i64]) -> (u16, Value) {
    let response = router
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/zkb")
                .header("content-type", "application/json")
                .body(Body::from(json!({ "ids": ids }).to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status().as_u16();
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

fn router(db: &Arc<KillsDb>) -> Router {
    http::routes(Arc::new(KillsState::new(Arc::clone(db), 90)))
}

#[tokio::test]
async fn nothing_is_fetched_until_someone_asks() {
    let db = db_with_archive_kills().await;
    let (fake, client) = spawn(Reply::Found).await;
    assert!(!zkb::step(&client, &db, &mut Batcher::default(), now())
        .await
        .unwrap());
    assert_eq!(fake.hits.load(Ordering::SeqCst), 0);
    assert!(db.get(1).await.unwrap().unwrap().zkb.is_none());
}

#[tokio::test]
async fn requested_kills_are_filled_once_and_never_refetched() {
    let db = db_with_archive_kills().await;
    let (fake, client) = spawn(Reply::Found).await;
    let router = router(&db);

    let (status, body) = post_ids(&router, &[1, 999]).await;
    assert_eq!(status, 200);
    assert_eq!(body["known"], 1, "999 is not in the database");
    assert_eq!(body["pending"], 1);

    assert!(zkb::step(&client, &db, &mut Batcher::default(), now())
        .await
        .unwrap());
    assert!(
        !zkb::step(&client, &db, &mut Batcher::default(), now())
            .await
            .unwrap(),
        "only kill 1 was wanted"
    );
    assert_eq!(fake.hits.load(Ordering::SeqCst), 1);
    assert_eq!(
        fake.agents.lock().unwrap()[0],
        "eve-multitool-test",
        "a descriptive user agent is sent"
    );

    let kill = db.get(1).await.unwrap().unwrap();
    let zkb = kill.zkb.expect("zkb filled");
    assert_eq!((zkb.points, zkb.solo, zkb.total_value), (11, true, 4242.5));
    assert_eq!(zkb.location_id, Some(777));
    assert_eq!(zkb.labels, ["solo", "loc:nullsec"]);
    assert_eq!(kill.hash, "deadbeef");
    assert_eq!(kill.attackers.len(), 1, "ESI data is untouched");
    assert!(db.get(2).await.unwrap().unwrap().zkb.is_none());

    // 再要同一封：已经有了，不再排队也不再请求
    let (_, body) = post_ids(&router, &[1]).await;
    assert_eq!(
        (body["known"].as_i64(), body["pending"].as_i64()),
        (Some(1), Some(0))
    );
    assert!(!zkb::step(&client, &db, &mut Batcher::default(), now())
        .await
        .unwrap());
    assert_eq!(fake.hits.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn unknown_to_zkill_is_retried_later_not_immediately() {
    let db = db_with_archive_kills().await;
    let (fake, client) = spawn(Reply::Empty).await;
    post_ids(&router(&db), &[1]).await;

    assert!(zkb::step(&client, &db, &mut Batcher::default(), now())
        .await
        .unwrap());
    assert!(
        !zkb::step(&client, &db, &mut Batcher::default(), now() + 60)
            .await
            .unwrap(),
        "an empty answer is not asked again right away"
    );
    assert_eq!(fake.hits.load(Ordering::SeqCst), 1);
    assert!(db.get(1).await.unwrap().unwrap().zkb.is_none());

    // 几小时后再试，这次有了
    *fake.reply.lock().unwrap() = Reply::Found;
    assert!(
        zkb::step(&client, &db, &mut Batcher::default(), now() + 7 * 3600)
            .await
            .unwrap()
    );
    assert!(db.get(1).await.unwrap().unwrap().zkb.is_some());
}

#[tokio::test]
async fn wanted_expires_when_nobody_asks_again() {
    let db = db_with_archive_kills().await;
    let (fake, client) = spawn(Reply::Found).await;
    let now = now();
    post_ids(&router(&db), &[1]).await;
    assert!(
        !zkb::step(
            &client,
            &db,
            &mut Batcher::default(),
            now + zkb::WANTED_TTL_SECS + 10
        )
        .await
        .unwrap(),
        "a day later the request is stale and nothing is fetched"
    );
    assert_eq!(fake.hits.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn rate_limit_forbidden_and_error_bodies_back_off() {
    let db = db_with_archive_kills().await;
    let (fake, client) = spawn(Reply::TooMany).await;
    post_ids(&router(&db), &[1]).await;

    match zkb::step(&client, &db, &mut Batcher::default(), now()).await {
        Err((ZkillError::Blocked(wait), blocked)) => {
            assert_eq!(wait, Duration::from_secs(120), "Retry-After is honoured");
            assert_eq!(blocked, Duration::from_secs(120));
        }
        other => panic!("expected a block, got {other:?}"),
    }
    *fake.reply.lock().unwrap() = Reply::Forbidden;
    assert!(matches!(
        zkb::step(&client, &db, &mut Batcher::default(), now() + 61).await,
        Err((ZkillError::Blocked(_), _))
    ));
    *fake.reply.lock().unwrap() = Reply::ErrorBody;
    assert!(matches!(
        zkb::step(&client, &db, &mut Batcher::default(), now() + 122).await,
        Err((ZkillError::Parse(_), _))
    ));
    assert!(db.get(1).await.unwrap().unwrap().zkb.is_none());
}

#[tokio::test]
async fn too_many_ids_are_rejected() {
    let db = db_with_archive_kills().await;
    let ids: Vec<i64> = (0..5001).collect();
    let (status, _) = post_ids(&router(&db), &ids).await;
    assert_eq!(status, 400);
}
