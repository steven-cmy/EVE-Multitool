//! 击杀里出现的名称：入库登记占位、后台批量补全、重试、刷新、清理和接口。用本地假 ESI 和内存 SQLite，不联网。

use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};

use axum::{
    body::Body,
    extract::State,
    http::{Request, StatusCode},
    response::{IntoResponse, Response},
    routing::post,
    Json, Router,
};
use eve_core::esi_gate::EsiGate;
use eve_mod_esi::client::UpstreamClient;
use eve_mod_kills::db::KillsDb;
use eve_mod_kills::http::{self, KillsState};
use eve_mod_kills::model::ArchiveKill;
use eve_mod_kills::names::{self, Step, REFRESH_AFTER_SECS};
use serde_json::{json, Value};
use tower::ServiceExt;

fn archive_kill(id: i64, time: &str, victim: i64, attacker: i64) -> ArchiveKill {
    serde_json::from_value(json!({
        "killmail_id": id,
        "killmail_time": time,
        "solar_system_id": 30000142,
        "victim": { "alliance_id": 99, "corporation_id": 98, "character_id": victim, "ship_type_id": 587, "damage_taken": 100 },
        "attackers": [
            { "character_id": attacker, "corporation_id": 2, "alliance_id": 3, "ship_type_id": 11, "damage_done": 60, "final_blow": true },
            { "character_id": attacker, "corporation_id": 2, "alliance_id": 3, "ship_type_id": 11, "damage_done": 40, "final_blow": false },
            { "corporation_id": 5, "ship_type_id": 11, "damage_done": 0, "final_blow": false }
        ]
    }))
    .unwrap()
}

struct Fake {
    hits: AtomicU32,
    /// id → (名称, 类别)
    known: Mutex<HashMap<i64, (String, String)>>,
    batches: Mutex<Vec<Vec<i64>>>,
}

/// 和 ESI 一样：批次里有不认识的 id 整批 404。
async fn universe_names(State(fake): State<Arc<Fake>>, Json(ids): Json<Vec<i64>>) -> Response {
    fake.hits.fetch_add(1, Ordering::SeqCst);
    fake.batches.lock().unwrap().push(ids.clone());
    let known = fake.known.lock().unwrap();
    if ids.iter().any(|id| !known.contains_key(id)) {
        return StatusCode::NOT_FOUND.into_response();
    }
    Json(
        ids.iter()
            .map(|id| {
                let (name, category) = &known[id];
                json!({ "id": id, "name": name, "category": category })
            })
            .collect::<Vec<_>>(),
    )
    .into_response()
}

async fn spawn(known: &[(i64, &str, &str)]) -> (Arc<Fake>, UpstreamClient) {
    let fake = Arc::new(Fake {
        hits: AtomicU32::new(0),
        known: Mutex::new(
            known
                .iter()
                .map(|(id, name, category)| (*id, ((*name).to_owned(), (*category).to_owned())))
                .collect(),
        ),
        batches: Mutex::new(Vec::new()),
    });
    let app = Router::new()
        .route("/universe/names/", post(universe_names))
        .with_state(Arc::clone(&fake));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (
        fake,
        UpstreamClient::new(&base, "2026-11-19", "eve-multitool-test").with_gate(EsiGate::fast()),
    )
}

fn now() -> i64 {
    i64::try_from(
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs(),
    )
    .unwrap()
}

const WORLD: &[(i64, &str, &str)] = &[
    (97, "Victim One", "character"),
    (98, "Victim Corp", "corporation"),
    (99, "Victim Alliance", "alliance"),
    (1, "Alpha Pilot", "character"),
    (2, "Attack Corp", "corporation"),
    (3, "Attack Alliance", "alliance"),
    (5, "Fifth Corp", "corporation"),
];

async fn db_with_kill() -> Arc<KillsDb> {
    let db = Arc::new(KillsDb::in_memory());
    db.insert_archive(&[archive_kill(1, "2026-12-01T10:00:00Z", 97, 1)])
        .await
        .unwrap();
    db
}

async fn call(router: &Router, request: Request<Body>) -> (u16, Value) {
    let response = router.clone().oneshot(request).await.unwrap();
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
    http::routes(Arc::new(KillsState {
        db: Arc::clone(db),
        retention_days: 90,
    }))
}

#[tokio::test]
async fn ingest_registers_each_id_once() {
    let db = db_with_kill().await;
    // 同一封再来一次、另一封里出现同样的人：占位行不重复
    db.insert_archive(&[archive_kill(2, "2026-12-01T10:05:00Z", 97, 1)])
        .await
        .unwrap();
    let counts = db.name_counts().await.unwrap();
    // 97 98 99 / 1 2 3 5
    assert_eq!((counts.total, counts.pending), (7, 7));
}

#[tokio::test]
async fn step_fills_names_in_one_batch() {
    let db = db_with_kill().await;
    let (fake, client) = spawn(WORLD).await;
    assert_eq!(
        names::step(&client, &db, now()).await.unwrap(),
        Step::Filled
    );
    assert_eq!(fake.hits.load(Ordering::SeqCst), 1);
    assert_eq!(fake.batches.lock().unwrap()[0].len(), 7);
    let counts = db.name_counts().await.unwrap();
    assert_eq!((counts.total, counts.pending), (7, 0));
    let found = db.names_by_id(&[97, 5, 12345]).await.unwrap();
    assert_eq!(found.len(), 2);
    assert!(found
        .iter()
        .any(|n| n.id == 5 && n.name == "Fifth Corp" && n.kind == "corporation"));
    // 全部有名称，也没有过期的：不再请求
    assert_eq!(names::step(&client, &db, now()).await.unwrap(), Step::Idle);
    assert_eq!(fake.hits.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn invalid_id_is_isolated_and_retried_with_backoff() {
    let db = db_with_kill().await;
    // 5 是 ESI 不认识的（比如已删除）：整批 404，对半拆开后只有它没名称
    let world: Vec<_> = WORLD
        .iter()
        .copied()
        .filter(|(id, _, _)| *id != 5)
        .collect();
    let (fake, client) = spawn(&world).await;
    let start = now();
    names::step(&client, &db, start).await.unwrap();
    let counts = db.name_counts().await.unwrap();
    assert_eq!((counts.total, counts.pending), (7, 1));
    let hits = fake.hits.load(Ordering::SeqCst);
    assert!(hits > 1);
    // 还没到重试时间：不再问
    assert_eq!(
        names::step(&client, &db, start + 60).await.unwrap(),
        Step::Idle
    );
    assert_eq!(fake.hits.load(Ordering::SeqCst), hits);
    // 过了第一次重试间隔，只重试它；还是无效，间隔翻倍
    let later = start + names::retry_delay(1) + 1;
    names::step(&client, &db, later).await.unwrap();
    assert_eq!(fake.batches.lock().unwrap().last().unwrap(), &vec![5]);
    assert_eq!(
        names::step(&client, &db, later + names::retry_delay(1) + 1)
            .await
            .unwrap(),
        Step::Idle
    );
    // 之后 ESI 认识它了：到点重试就补上
    fake.known
        .lock()
        .unwrap()
        .insert(5, ("Fifth Corp".into(), "corporation".into()));
    names::step(&client, &db, later + names::retry_delay(2) + 2)
        .await
        .unwrap();
    assert_eq!(db.name_counts().await.unwrap().pending, 0);
}

#[tokio::test]
async fn stale_names_are_refreshed_and_follow_a_rename() {
    let db = db_with_kill().await;
    let (fake, client) = spawn(WORLD).await;
    let start = now();
    names::step(&client, &db, start).await.unwrap();
    // 没到 30 天：不刷新
    assert_eq!(
        names::step(&client, &db, start + REFRESH_AFTER_SECS - 10)
            .await
            .unwrap(),
        Step::Idle
    );
    fake.known
        .lock()
        .unwrap()
        .insert(1, ("Renamed Pilot".into(), "character".into()));
    assert_eq!(
        names::step(&client, &db, start + REFRESH_AFTER_SECS + 10)
            .await
            .unwrap(),
        Step::Refreshed
    );
    let found = db.names_by_id(&[1]).await.unwrap();
    assert_eq!(found[0].name, "Renamed Pilot");
    // 刷新过了，又不过期了
    assert_eq!(
        names::step(&client, &db, start + REFRESH_AFTER_SECS + 20)
            .await
            .unwrap(),
        Step::Idle
    );
}

#[tokio::test]
async fn refresh_failure_keeps_the_old_name() {
    let db = db_with_kill().await;
    let (fake, client) = spawn(WORLD).await;
    let start = now();
    names::step(&client, &db, start).await.unwrap();
    fake.known.lock().unwrap().remove(&1);
    let later = start + REFRESH_AFTER_SECS + 10;
    names::step(&client, &db, later).await.unwrap();
    assert_eq!(db.names_by_id(&[1]).await.unwrap()[0].name, "Alpha Pilot");
    // 这一轮之后重新计时，不会马上又去问
    assert_eq!(
        names::step(&client, &db, later + 5).await.unwrap(),
        Step::Idle
    );
}

#[tokio::test]
async fn http_batch_lookup_and_prefix_search() {
    let db = db_with_kill().await;
    let (_fake, client) = spawn(WORLD).await;
    names::step(&client, &db, now()).await.unwrap();
    let app = router(&db);

    let (status, body) = call(
        &app,
        Request::builder()
            .method("POST")
            .uri("/names")
            .header("content-type", "application/json")
            .body(Body::from(
                json!({ "ids": [97, 98, 4242, 4242] }).to_string(),
            ))
            .unwrap(),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(body["names"].as_array().unwrap().len(), 2);
    assert_eq!(body["unknown"], json!([4242]));

    let (status, body) = call(
        &app,
        Request::builder()
            .uri("/names/search?q=vict")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, 200);
    let found: Vec<&str> = body
        .as_array()
        .unwrap()
        .iter()
        .map(|n| n["name"].as_str().unwrap())
        .collect();
    assert_eq!(found, ["Victim Alliance", "Victim Corp", "Victim One"]);

    let (_, body) = call(
        &app,
        Request::builder()
            .uri("/names/search?q=Vict&kind=corporation")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(body.as_array().unwrap().len(), 1);

    // 通配符按字面匹配；太短或类型不对是 400
    let (_, body) = call(
        &app,
        Request::builder()
            .uri("/names/search?q=%25%25")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert!(body.as_array().unwrap().is_empty());
    let (status, _) = call(
        &app,
        Request::builder()
            .uri("/names/search?q=v")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, 400);
    let (status, _) = call(
        &app,
        Request::builder()
            .uri("/names/search?q=vict&kind=ship")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, 400);
}

#[tokio::test]
async fn status_reports_name_counts() {
    let db = db_with_kill().await;
    let status = db.status(90).await.unwrap();
    assert_eq!((status.names, status.names_pending), (7, 7));
}

#[tokio::test]
async fn names_survive_the_kill_retention_purge() {
    let db = db_with_kill().await;
    let (_fake, client) = spawn(WORLD).await;
    names::step(&client, &db, now()).await.unwrap();
    db.purge_before(eve_mod_kills::time::parse_iso("2027-01-01T00:00:00Z").unwrap())
        .await
        .unwrap();
    let counts = db.name_counts().await.unwrap();
    assert_eq!((counts.total, counts.pending), (7, 0));
    assert_eq!(db.search_names("vict", None, 10).await.unwrap().len(), 3);
}

#[tokio::test]
async fn backlog_goes_by_kill_count_after_new_ids() {
    let db = Arc::new(KillsDb::in_memory());
    // 角色 1 在 3 封里，97 和 96 各 2 封，9 只在 1 封里；军团/联盟 2 3 5 98 99 在全部 4 封里
    db.insert_archive(&[
        archive_kill(1, "2026-12-01T10:00:00Z", 97, 1),
        archive_kill(2, "2026-12-01T10:05:00Z", 97, 1),
        archive_kill(3, "2026-12-01T10:06:00Z", 96, 1),
        archive_kill(4, "2026-12-01T10:07:00Z", 96, 9),
    ])
    .await
    .unwrap();
    // 模拟旧库升级：已登记的占位转成慢速补齐，权重是出现的击杀数（同一封里出现多次只算一次）
    db.seed_names().await.unwrap();
    assert_eq!(db.seed_names().await.unwrap(), 0, "only once");
    let counts = db.name_counts().await.unwrap();
    assert_eq!((counts.total, counts.pending, counts.backlog), (9, 9, 9));
    assert_eq!(
        db.backlog_ids(now(), 500).await.unwrap(),
        [2, 3, 5, 98, 99, 1, 96, 97, 9]
    );
    assert_eq!(db.backlog_ids(now(), 2).await.unwrap(), [2, 3]);

    let mut world = WORLD.to_vec();
    world.extend([
        (96, "Victim Two", "character"),
        (9, "Nine", "character"),
        (555, "New Victim", "character"),
        (556, "New Attacker", "character"),
    ]);
    let (fake, client) = spawn(&world).await;
    // 之后新入库的 id 走快速档，先于积压
    db.insert_archive(&[archive_kill(5, "2026-12-02T10:00:00Z", 555, 556)])
        .await
        .unwrap();
    assert_eq!(db.unnamed_ids(now(), 10).await.unwrap(), [555, 556]);
    assert_eq!(
        names::step(&client, &db, now()).await.unwrap(),
        Step::Filled
    );
    assert_eq!(fake.batches.lock().unwrap()[0], [555, 556]);
    // 然后才慢速补历史的，按击杀数从高到低
    assert_eq!(
        names::step(&client, &db, now()).await.unwrap(),
        Step::Backlog
    );
    assert_eq!(
        fake.batches.lock().unwrap()[1],
        [2, 3, 5, 98, 99, 1, 96, 97, 9]
    );
    assert_eq!(db.name_counts().await.unwrap().backlog, 0);
    assert_eq!(names::step(&client, &db, now()).await.unwrap(), Step::Idle);
}
