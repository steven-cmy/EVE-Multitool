//! 批量补 zkb：本地假 zKill 和内存 SQLite，不联网。

use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::{
    extract::State,
    http::{StatusCode, Uri},
    response::{IntoResponse, Response},
    Json, Router,
};
use eve_mod_kills::batch::Batcher;
use eve_mod_kills::db::KillsDb;
use eve_mod_kills::model::ArchiveKill;
use eve_mod_kills::time::{format_iso, parse_iso};
use eve_mod_kills::zkb::{self, ZkillClient, ZkillError};
use serde_json::{json, Value};

const SYSTEM: i64 = 30_005_196;

fn at(text: &str) -> i64 {
    parse_iso(text).unwrap()
}

/// 查询时已经超过 7 天，`pastSeconds` 用不上
fn now() -> i64 {
    at("2026-12-20T00:00:00Z")
}

fn esi(id: i64, ts: i64, alliance: i64) -> Value {
    json!({
        "killmail_id": id,
        "killmail_time": format_iso(ts),
        "solar_system_id": SYSTEM,
        "victim": { "alliance_id": alliance, "corporation_id": id + 10_000, "character_id": id + 20_000, "ship_type_id": id + 30_000, "damage_taken": 1 },
        "attackers": [{ "character_id": id + 40_000, "damage_done": 1, "final_blow": true }]
    })
}

fn listed(id: i64, ts: i64, alliance: i64, value: f64) -> Value {
    let mut entry = esi(id, ts, alliance);
    entry["zkb"] = json!({"hash": format!("h{id}"), "totalValue": value, "points": 1});
    entry
}

#[derive(Default)]
struct Fake {
    paths: Mutex<Vec<String>>,
    /// 批量查询返回什么
    list: Mutex<Vec<Value>>,
    limited: Mutex<bool>,
    /// 接下来几次请求回 502
    broken: Mutex<u32>,
}

async fn any(State(fake): State<Arc<Fake>>, uri: Uri) -> Response {
    let path = uri.path().to_owned();
    assert!(uri.query().is_none() && path.ends_with('/'));
    fake.paths.lock().unwrap().push(path.clone());
    if *fake.limited.lock().unwrap() {
        return (StatusCode::TOO_MANY_REQUESTS, [("retry-after", "90")]).into_response();
    }
    {
        let mut broken = fake.broken.lock().unwrap();
        if *broken > 0 {
            *broken -= 1;
            return StatusCode::BAD_GATEWAY.into_response();
        }
    }
    if let Some(id) = path.strip_prefix("/api/killID/") {
        let id: i64 = id.trim_end_matches('/').parse().unwrap();
        return Json(json!([{"killmail_id": id, "zkb": {"hash": "single", "totalValue": 1.0}}]))
            .into_response();
    }
    Json(Value::Array(fake.list.lock().unwrap().clone())).into_response()
}

async fn spawn() -> (Arc<Fake>, ZkillClient) {
    let fake = Arc::new(Fake::default());
    let app = Router::new().fallback(any).with_state(Arc::clone(&fake));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (
        fake,
        ZkillClient::new(&format!("http://{address}/"), "eve-multitool-test"),
    )
}

async fn db_with(kills: &[Value]) -> KillsDb {
    let db = KillsDb::in_memory();
    let kills: Vec<ArchiveKill> = kills
        .iter()
        .map(|kill| serde_json::from_value(kill.clone()).unwrap())
        .collect();
    db.insert_archive(&kills).await.unwrap();
    db
}

fn paths(fake: &Fake) -> Vec<String> {
    fake.paths.lock().unwrap().clone()
}

async fn drain(client: &ZkillClient, db: &KillsDb, batcher: &mut Batcher) {
    for _ in 0..20 {
        if !zkb::step(client, db, batcher, now()).await.unwrap() {
            return;
        }
    }
    panic!("the queue never drained");
}

#[tokio::test]
async fn one_query_fills_the_system_and_stores_unknown_kills() {
    let ts = at("2026-12-10T03:00:00Z");
    let db = db_with(&[esi(1, ts, 7), esi(2, ts + 1, 7), esi(3, ts + 2, 8)]).await;
    db.want_zkb(&[1, 2, 3], now()).await.unwrap();
    let (fake, client) = spawn().await;
    *fake.list.lock().unwrap() = vec![
        listed(4, ts + 3, 9, 40.0),
        listed(3, ts + 2, 8, 30.0),
        listed(2, ts + 1, 7, 20.0),
        listed(1, ts, 7, 10.0),
    ];
    // zKill 那份的字段可能和归档的不完全一样
    fake.list.lock().unwrap()[3]["victim"]["damage_taken"] = json!(2);
    drain(&client, &db, &mut Batcher::default()).await;

    assert_eq!(
        paths(&fake),
        [format!(
            "/api/solarSystemID/{SYSTEM}/year/2026/month/12/page/1/"
        )]
    );
    for (id, value) in [(1, 10.0), (2, 20.0), (3, 30.0), (4, 40.0)] {
        let kill = db.get(id).await.unwrap().unwrap();
        assert_eq!(kill.zkb.unwrap().total_value, value);
        assert_eq!(kill.hash, format!("h{id}"));
        assert_eq!(kill.attackers.len(), 1);
    }
    let raw = db.raw(1).await.unwrap().unwrap();
    assert!(raw.zkb.is_some() && raw.esi.is_some());
    assert!(
        raw.esi_conflicts.is_empty(),
        "the stored original is not compared with zKill's copy"
    );
    assert!(raw.sources.iter().any(|source| source == "zkill"));
    let status = db.status(90).await.unwrap();
    assert_eq!(
        (
            status.zkb_batch_fetches,
            status.zkb_batch_filled,
            status.zkb_batch_inserted
        ),
        (1, 3, 1)
    );
}

#[tokio::test]
async fn values_already_stored_are_not_overwritten() {
    let ts = at("2026-12-10T03:00:00Z");
    let db = db_with(&[esi(1, ts, 7), esi(2, ts + 1, 7), esi(3, ts + 2, 7)]).await;
    db.want_zkb(&[1], now()).await.unwrap();
    let (fake, client) = spawn().await;
    drain(&client, &db, &mut Batcher::default()).await;
    assert_eq!(paths(&fake), ["/api/killID/1/"], "a single wanted kill");

    db.want_zkb(&[2, 3], now()).await.unwrap();
    *fake.list.lock().unwrap() = vec![listed(2, ts + 1, 7, 2.0), listed(1, ts, 7, 99.0)];
    let mut batcher = Batcher::default();
    assert!(zkb::step(&client, &db, &mut batcher, now()).await.unwrap());
    let kill = db.get(1).await.unwrap().unwrap();
    assert_eq!(kill.zkb.unwrap().total_value, 1.0);
}

#[tokio::test]
async fn a_busy_system_is_queried_by_alliance_and_stops_at_the_oldest_target() {
    let ts = at("2026-12-10T03:00:00Z");
    // 两封要补的同属联盟 7；另有 450 封别人的，按星系要翻 3 页
    let mut kills = vec![esi(1, ts, 7), esi(2, ts + 1, 7)];
    kills.extend((0..450).map(|n| esi(100 + n, ts + 100 + n, 500 + n)));
    let db = db_with(&kills).await;
    db.want_zkb(&[1, 2], now()).await.unwrap();
    let (fake, client) = spawn().await;
    *fake.list.lock().unwrap() = vec![listed(2, ts + 1, 7, 2.0), listed(1, ts, 7, 1.0)];
    drain(&client, &db, &mut Batcher::default()).await;
    assert_eq!(
        paths(&fake),
        [format!(
            "/api/solarSystemID/{SYSTEM}/allianceID/7/year/2026/month/12/page/1/"
        )]
    );
}

#[tokio::test]
async fn scattered_kills_in_a_busy_system_are_fetched_one_by_one() {
    let ts = at("2026-12-10T03:00:00Z");
    let mut kills = vec![esi(1, ts, 7), esi(2, ts + 1, 8)];
    kills.extend((0..450).map(|n| esi(100 + n, ts + 100 + n, 500 + n)));
    let db = db_with(&kills).await;
    db.want_zkb(&[1, 2], now()).await.unwrap();
    let (fake, client) = spawn().await;
    drain(&client, &db, &mut Batcher::default()).await;
    assert_eq!(paths(&fake), ["/api/killID/2/", "/api/killID/1/"]);
}

#[tokio::test]
async fn kills_the_query_did_not_return_fall_back_to_single_requests() {
    let ts = at("2026-12-10T03:00:00Z");
    let db = db_with(&[esi(1, ts, 7), esi(2, ts + 1, 7), esi(3, ts + 2, 7)]).await;
    db.want_zkb(&[1, 2, 3], now()).await.unwrap();
    let (fake, client) = spawn().await;
    let mut batcher = Batcher::default();
    drain(&client, &db, &mut batcher).await;
    let seen = paths(&fake);
    assert_eq!(seen.len(), 4, "{seen:?}");
    assert!(seen[0].starts_with("/api/solarSystemID/"));
    assert!(seen[1..]
        .iter()
        .all(|path| path.starts_with("/api/killID/")));
}

#[tokio::test]
async fn the_same_path_is_not_requested_again_within_an_hour() {
    let ts = at("2026-12-10T03:00:00Z");
    let db = db_with(&[esi(1, ts, 7), esi(2, ts + 1, 8), esi(3, ts + 2, 9)]).await;
    let (fake, client) = spawn().await;
    *fake.list.lock().unwrap() = vec![listed(2, ts + 1, 8, 2.0), listed(1, ts, 7, 1.0)];
    let mut batcher = Batcher::default();
    db.want_zkb(&[1, 2], now()).await.unwrap();
    drain(&client, &db, &mut batcher).await;
    assert_eq!(paths(&fake).len(), 1);

    db.insert_archive(&[serde_json::from_value(esi(4, ts + 3, 9)).unwrap()])
        .await
        .unwrap();
    db.want_zkb(&[3, 4], now()).await.unwrap();
    drain(&client, &db, &mut batcher).await;
    let seen = paths(&fake);
    assert_eq!(
        seen.iter()
            .filter(|path| path.starts_with(&format!("/api/solarSystemID/{SYSTEM}/year/")))
            .count(),
        1,
        "{seen:?}"
    );
}

#[tokio::test]
async fn a_rate_limited_page_is_retried_after_the_wait() {
    let ts = at("2026-12-10T03:00:00Z");
    let db = db_with(&[esi(1, ts, 7), esi(2, ts + 1, 7)]).await;
    db.want_zkb(&[1, 2], now()).await.unwrap();
    let (fake, client) = spawn().await;
    *fake.limited.lock().unwrap() = true;
    let mut batcher = Batcher::default();
    match zkb::step(&client, &db, &mut batcher, now()).await {
        Err((ZkillError::Blocked(_), wait)) => assert_eq!(wait, Duration::from_secs(90)),
        other => panic!("expected a block, got {other:?}"),
    }
    *fake.limited.lock().unwrap() = false;
    *fake.list.lock().unwrap() = vec![listed(2, ts + 1, 7, 2.0), listed(1, ts, 7, 1.0)];
    drain(&client, &db, &mut batcher).await;
    let seen = paths(&fake);
    assert_eq!(seen.len(), 2);
    assert_eq!(seen[0], seen[1]);
}

#[tokio::test]
async fn a_failed_page_is_retried_once_before_falling_back() {
    let ts = at("2026-12-10T03:00:00Z");
    let db = db_with(&[esi(1, ts, 7), esi(2, ts + 1, 7)]).await;
    db.want_zkb(&[1, 2], now()).await.unwrap();
    let (fake, client) = spawn().await;
    *fake.list.lock().unwrap() = vec![listed(2, ts + 1, 7, 2.0), listed(1, ts, 7, 1.0)];
    *fake.broken.lock().unwrap() = 1;
    let mut batcher = Batcher::default();
    assert!(zkb::step(&client, &db, &mut batcher, now()).await.is_err());
    drain(&client, &db, &mut batcher).await;
    let seen = paths(&fake);
    assert_eq!(seen.len(), 2, "{seen:?}");
    assert_eq!(seen[0], seen[1]);
    assert!(db.get(1).await.unwrap().unwrap().zkb.is_some());
}

#[tokio::test]
async fn recent_kills_may_be_queried_by_past_seconds() {
    let ts = now() - 2 * 3600;
    // 上个月同星系的击杀很多也不影响：按最近几小时查只要一页
    let db = db_with(&[esi(1, ts, 7), esi(2, ts + 1, 8)]).await;
    db.want_zkb(&[1, 2], now()).await.unwrap();
    let (fake, client) = spawn().await;
    *fake.list.lock().unwrap() = vec![listed(2, ts + 1, 8, 2.0), listed(1, ts, 7, 1.0)];
    drain(&client, &db, &mut Batcher::default()).await;
    let seen = paths(&fake);
    assert_eq!(seen.len(), 1);
    assert!(
        seen[0].starts_with(&format!("/api/solarSystemID/{SYSTEM}/")),
        "{seen:?}"
    );
}
