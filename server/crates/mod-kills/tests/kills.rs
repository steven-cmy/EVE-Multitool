//! 用本地假 R2Z2 和内存 SQLite 测试采集、存储和查询，不联网。

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;
use std::time::Duration;

use axum::{
    body::Body,
    extract::{Path, State},
    http::{Request, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use eve_mod_kills::{
    collector::{self, Pacing, R2z2Client},
    db::{EntityFilter, EntityKind, KillsDb, Side},
    http::{self, KillsState},
    model::R2z2Entry,
    time::parse_iso,
};
use serde_json::{json, Value};
use tower::ServiceExt;

fn entry(id: i64, time: &str, system: i64, victim_alliance: i64, attacker_alliance: i64) -> Value {
    json!({
        "killmail_id": id,
        "hash": format!("hash{id}"),
        "esi": {
            "killmail_id": id,
            "killmail_time": time,
            "solar_system_id": system,
            "victim": {
                "character_id": id * 10, "corporation_id": 5000 + victim_alliance, "alliance_id": victim_alliance,
                "ship_type_id": 670, "damage_taken": 460,
                "position": {"x": 1.5, "y": 2.5, "z": 3.5}
            },
            "attackers": [
                {"character_id": 1, "corporation_id": 11, "alliance_id": attacker_alliance, "ship_type_id": 72872, "damage_done": 300, "final_blow": true},
                {"character_id": 2, "corporation_id": 12, "alliance_id": attacker_alliance, "damage_done": 160, "final_blow": false}
            ]
        },
        "zkb": {"locationID": 50014044, "totalValue": 1234.5, "points": 3, "npc": false, "solo": false, "awox": false, "labels": ["pvp", "loc:nullsec"]},
        "sequence_id": id
    })
}

fn parsed(value: &Value) -> R2z2Entry {
    serde_json::from_value(value.clone()).unwrap()
}

async fn seeded() -> KillsDb {
    let db = KillsDb::in_memory();
    for value in [
        entry(1, "2026-12-09T10:00:00Z", 30000142, 100, 200),
        entry(2, "2026-12-09T10:05:00Z", 30000142, 200, 100),
        entry(3, "2026-12-09T10:10:00Z", 30000144, 100, 200),
        entry(4, "2026-12-09T12:00:00Z", 30000142, 300, 100),
    ] {
        assert!(db.insert(&parsed(&value)).await.unwrap());
    }
    db
}

fn ts(text: &str) -> i64 {
    parse_iso(text).unwrap()
}

#[tokio::test]
async fn inserts_are_idempotent_and_keep_all_fields() {
    let db = KillsDb::in_memory();
    let value = entry(1, "2026-12-09T10:00:00Z", 30000142, 100, 200);
    assert!(db.insert(&parsed(&value)).await.unwrap());
    assert!(
        !db.insert(&parsed(&value)).await.unwrap(),
        "a reprocessed killmail is ignored"
    );

    let kill = db.get(1).await.unwrap().unwrap();
    assert_eq!(kill.time, "2026-12-09T10:00:00Z");
    assert_eq!(kill.solar_system_id, 30000142);
    assert_eq!(kill.victim.ship_type_id, 670);
    assert_eq!(kill.victim.alliance_id, Some(100));
    assert_eq!(kill.position.as_ref().map(|p| p.z), Some(3.5));
    assert_eq!(kill.zkb.unwrap().labels, ["pvp", "loc:nullsec"]);
    assert_eq!(
        kill.attackers.len(),
        2,
        "attackers are not duplicated by the second insert"
    );
    assert!(kill.attackers[0].final_blow);
    assert_eq!(kill.attackers[1].ship_type_id, None);
}

#[tokio::test]
async fn window_filters_by_system_and_time_in_order() {
    let db = seeded().await;
    let list = db
        .window(
            30000142,
            ts("2026-12-09T10:00:00Z"),
            ts("2026-12-09T11:00:00Z"),
            100,
        )
        .await
        .unwrap();
    assert_eq!(
        list.kills.iter().map(|k| k.killmail_id).collect::<Vec<_>>(),
        [1, 2]
    );
    assert!(!list.truncated);

    let limited = db.window(30000142, 0, i64::MAX / 2, 2).await.unwrap();
    assert_eq!(limited.kills.len(), 2);
    assert!(limited.truncated, "more rows than the limit");
}

#[tokio::test]
async fn entity_queries_split_kills_and_losses() {
    let db = seeded().await;
    let (from, to) = (0, i64::MAX / 2);
    let ids = |list: eve_mod_kills::model::KillList| {
        list.kills.iter().map(|k| k.killmail_id).collect::<Vec<_>>()
    };

    let both = db
        .entity(EntityKind::Alliance, 100, Side::Both, from, to, 100)
        .await
        .unwrap();
    assert_eq!(ids(both), [1, 2, 3, 4]);
    let kills = db
        .entity(EntityKind::Alliance, 100, Side::Kills, from, to, 100)
        .await
        .unwrap();
    assert_eq!(
        ids(kills),
        [2, 4],
        "alliance 100 was the attacker in kills 2 and 4"
    );
    let losses = db
        .entity(EntityKind::Alliance, 100, Side::Losses, from, to, 100)
        .await
        .unwrap();
    assert_eq!(ids(losses), [1, 3]);
    let character = db
        .entity(EntityKind::Character, 20, Side::Both, from, to, 100)
        .await
        .unwrap();
    assert_eq!(ids(character), [2], "character 20 is the victim of kill 2");
}

#[tokio::test]
async fn entity_ship_filter_keeps_flown_and_lost_ships_only() {
    let db = seeded().await;
    let (from, to) = (0, i64::MAX / 2);
    let ids = |list: eve_mod_kills::model::KillList| {
        list.kills.iter().map(|k| k.killmail_id).collect::<Vec<_>>()
    };
    // 每封的受害者都驾驶 670；攻击者 1 驾驶 72872
    let lost = db
        .entity(
            EntityKind::Alliance,
            100,
            EntityFilter {
                side: Side::Both,
                ship: Some(670),
            },
            from,
            to,
            100,
        )
        .await
        .unwrap();
    assert_eq!(
        ids(lost),
        [1, 3],
        "alliance 100 lost a 670 in kills 1 and 3"
    );
    let flown = db
        .entity(
            EntityKind::Alliance,
            100,
            EntityFilter {
                side: Side::Both,
                ship: Some(72872),
            },
            from,
            to,
            100,
        )
        .await
        .unwrap();
    assert_eq!(
        ids(flown),
        [2, 4],
        "alliance 100 flew a 72872 in kills 2 and 4"
    );
    let none = db
        .entity(
            EntityKind::Alliance,
            100,
            EntityFilter {
                side: Side::Both,
                ship: Some(1),
            },
            from,
            to,
            100,
        )
        .await
        .unwrap();
    assert!(none.kills.is_empty());
    // 角色 1 没有丢过船，只出过手
    let character = db
        .entity(
            EntityKind::Character,
            1,
            EntityFilter {
                side: Side::Both,
                ship: Some(72872),
            },
            from,
            to,
            100,
        )
        .await
        .unwrap();
    assert_eq!(ids(character), [1, 2, 3, 4]);
}

#[tokio::test]
async fn purge_removes_old_kills_and_their_attackers() {
    let db = seeded().await;
    let removed = db.purge_before(ts("2026-12-09T11:00:00Z")).await.unwrap();
    assert_eq!(removed, 3);
    let status = db.status(90).await.unwrap();
    assert_eq!(status.kill_count, 1);
    assert_eq!(status.oldest, ts("2026-12-09T12:00:00Z"));
    assert!(db.get(1).await.unwrap().is_none());
}

// ---------- 假 R2Z2 ----------

struct Fake {
    first: i64,
    count: i64,
    hits: AtomicU32,
    seq_hits: AtomicU32,
}

async fn sequence(State(fake): State<Arc<Fake>>) -> Response {
    fake.seq_hits.fetch_add(1, Ordering::SeqCst);
    Json(json!({"sequence": fake.first})).into_response()
}

async fn file(State(fake): State<Arc<Fake>>, Path(name): Path<String>) -> Response {
    fake.hits.fetch_add(1, Ordering::SeqCst);
    let Some(number) = name
        .strip_suffix(".json")
        .and_then(|n| n.parse::<i64>().ok())
    else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    if number < fake.first || number >= fake.first + fake.count {
        return StatusCode::NOT_FOUND.into_response();
    }
    let mut value = entry(number, "2026-12-09T10:00:00Z", 30000142, 100, 200);
    value["sequence_id"] = json!(number);
    Json(value).into_response()
}

async fn spawn_fake(fake: Arc<Fake>) -> String {
    let app = Router::new()
        .route("/ephemeral/sequence.json", get(sequence))
        .route("/ephemeral/{name}", get(file))
        .with_state(fake);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    format!("http://{address}")
}

fn fast() -> Pacing {
    Pacing {
        pace: Duration::from_millis(1),
        not_found_wait: Duration::from_millis(20),
        error_wait: Duration::from_millis(20),
    }
}

async fn wait_for(db: &KillsDb, count: i64) {
    for _ in 0..200 {
        if db.status(90).await.unwrap().kill_count >= count {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("collector did not store {count} kills in time");
}

#[tokio::test]
async fn collector_starts_at_the_current_sequence_and_follows_the_feed() {
    let fake = Arc::new(Fake {
        first: 1000,
        count: 5,
        hits: AtomicU32::new(0),
        seq_hits: AtomicU32::new(0),
    });
    let base = spawn_fake(Arc::clone(&fake)).await;
    let db = Arc::new(KillsDb::in_memory());
    let client = Arc::new(R2z2Client::new(&base, "eve-multitool-test"));
    let task = tokio::spawn(collector::run(client, Arc::clone(&db), fast()));
    wait_for(&db, 5).await;
    tokio::time::sleep(Duration::from_millis(100)).await;
    task.abort();
    let status = db.status(90).await.unwrap();
    assert_eq!(status.kill_count, 5);
    assert_eq!(
        status.last_sequence, 1004,
        "the sequence is saved when the feed runs dry"
    );
    // 覆盖起点是采集开始的时间，追平时间随之记录
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64;
    assert!(
        (now - status.coverage_from).abs() < 30,
        "{}",
        status.coverage_from
    );
    assert!(
        (now - status.caught_up_at).abs() < 30,
        "{}",
        status.caught_up_at
    );
}

#[tokio::test]
async fn collector_resumes_after_the_stored_sequence() {
    let fake = Arc::new(Fake {
        first: 1000,
        count: 10,
        hits: AtomicU32::new(0),
        seq_hits: AtomicU32::new(0),
    });
    let base = spawn_fake(Arc::clone(&fake)).await;
    let db = Arc::new(KillsDb::in_memory());
    db.set_last_sequence(1007).await.unwrap();
    let client = Arc::new(R2z2Client::new(&base, "eve-multitool-test"));
    let task = tokio::spawn(collector::run(client, Arc::clone(&db), fast()));
    wait_for(&db, 2).await;
    tokio::time::sleep(Duration::from_millis(100)).await;
    task.abort();
    assert_eq!(
        db.status(90).await.unwrap().kill_count,
        2,
        "only 1008 and 1009 are new"
    );
}

#[tokio::test]
async fn collector_skips_ahead_when_old_files_are_gone() {
    // 库里记着 100，但文件早就没了；当前序号是 100000（相差远超阈值）
    let fake = Arc::new(Fake {
        first: 100_000,
        count: 3,
        hits: AtomicU32::new(0),
        seq_hits: AtomicU32::new(0),
    });
    let base = spawn_fake(Arc::clone(&fake)).await;
    let db = Arc::new(KillsDb::in_memory());
    db.set_last_sequence(100).await.unwrap();
    let client = Arc::new(R2z2Client::new(&base, "eve-multitool-test"));
    let task = tokio::spawn(collector::run(client, Arc::clone(&db), fast()));
    wait_for(&db, 3).await;
    task.abort();
}

// ---------- HTTP ----------

async fn get_json(router: &Router, path: &str) -> (u16, Value) {
    let response = router
        .clone()
        .oneshot(Request::builder().uri(path).body(Body::empty()).unwrap())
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

#[tokio::test]
async fn http_endpoints_return_the_battle_report_shape() {
    let db = Arc::new(seeded().await);
    let router = http::routes(Arc::new(KillsState::new(db, 90)));

    let (status, body) = get_json(
        &router,
        "/window?system=30000142&from=2026-12-09T10:00:00Z&to=2026-12-09T11:00:00Z",
    )
    .await;
    assert_eq!(status, 200);
    let first = &body["kills"][0];
    assert_eq!(first["killmailID"], 1);
    assert_eq!(first["solarSystemID"], 30000142);
    assert_eq!(first["victim"]["shipTypeID"], 670);
    assert_eq!(first["attackers"][0]["finalBlow"], true);
    assert_eq!(first["zkb"]["totalValue"], 1234.5);
    assert_eq!(body["truncated"], false);

    let (status, body) = get_json(
        &router,
        "/entity/alliance/100?side=kills&from=2026-12-09T00:00:00Z&to=2026-12-10T00:00:00Z",
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(body["kills"].as_array().unwrap().len(), 2);

    assert_eq!(
        get_json(
            &router,
            "/entity/planet/1?from=2026-12-09T00:00:00Z&to=2026-12-10T00:00:00Z"
        )
        .await
        .0,
        400
    );
    assert_eq!(
        get_json(&router, "/window?system=1&from=bad&to=2026-12-10T00:00:00Z")
            .await
            .0,
        400
    );
    assert_eq!(get_json(&router, "/kill/999").await.0, 404);
    assert_eq!(get_json(&router, "/kill/1").await.0, 200);

    let (status, body) = get_json(&router, "/status").await;
    assert_eq!(status, 200);
    assert_eq!(body["killCount"], 4);
}

#[tokio::test]
async fn rate_limit_responses_carry_the_wait_time() {
    async fn limited() -> Response {
        (
            StatusCode::TOO_MANY_REQUESTS,
            [("retry-after", "120")],
            "slow down",
        )
            .into_response()
    }
    let app = Router::new().route("/ephemeral/sequence.json", get(limited));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });

    let client = R2z2Client::new(&base, "eve-multitool-test");
    let error = client.current_sequence().await.unwrap_err();
    assert_eq!(
        error.wait(Duration::from_secs(15)),
        Duration::from_secs(120)
    );
    // 没给 Retry-After 的限流（R2Z2 的封禁就是这样）按一小时等
    assert_eq!(
        collector::R2z2Error::RateLimited(Duration::from_secs(3600)).wait(Duration::from_secs(15)),
        Duration::from_secs(3600)
    );
    // 给的等待时间太短时至少等一分钟
    assert_eq!(
        collector::R2z2Error::RateLimited(Duration::from_secs(1)).wait(Duration::from_secs(15)),
        Duration::from_secs(60)
    );
    assert_eq!(
        collector::R2z2Error::Status(500).wait(Duration::from_secs(15)),
        Duration::from_secs(15)
    );
}

#[tokio::test]
async fn live_edge_404s_do_not_hammer_sequence_json() {
    let fake = Arc::new(Fake {
        first: 1000,
        count: 3,
        hits: AtomicU32::new(0),
        seq_hits: AtomicU32::new(0),
    });
    let base = spawn_fake(Arc::clone(&fake)).await;
    let db = Arc::new(KillsDb::in_memory());
    let client = Arc::new(R2z2Client::new(&base, "eve-multitool-test"));
    let task = tokio::spawn(collector::run(client, Arc::clone(&db), fast()));
    wait_for(&db, 3).await;
    // 之后一直是 404（追平了）：这段时间里 sequence.json 不会反复请求
    tokio::time::sleep(Duration::from_millis(500)).await;
    task.abort();
    assert!(
        fake.hits.load(Ordering::SeqCst) > 10,
        "the collector keeps polling the next file"
    );
    // 启动取起点一次，追平后检查断档一次；之后不再问
    assert!(fake.seq_hits.load(Ordering::SeqCst) <= 2);
}

#[tokio::test]
async fn items_are_merged_by_type_including_containers_and_returned() {
    let mut raw = entry(500, "2026-12-09T10:00:00Z", 30000142, 100, 200);
    raw["esi"]["victim"]["items"] = json!([
        { "item_type_id": 34, "quantity_destroyed": 10, "quantity_dropped": 5, "flag": 5, "singleton": 0 },
        { "item_type_id": 34, "quantity_dropped": 7 },
        { "item_type_id": 3300, "quantity_destroyed": 1, "items": [
            { "item_type_id": 35, "quantity_destroyed": 3 },
            { "item_type_id": 34, "quantity_dropped": 1 }
        ] },
        { "item_type_id": 999 }
    ]);
    let entry: R2z2Entry = serde_json::from_value(raw).unwrap();
    let db = KillsDb::in_memory();
    db.insert(&entry).await.unwrap();
    let kill = db.get(500).await.unwrap().unwrap();
    let items: Vec<(i64, i64)> = kill
        .items
        .unwrap()
        .iter()
        .map(|i| (i.type_id, i.quantity))
        .collect();
    // 34: 10+5+7+1 = 23；35: 3；3300: 1；999 没有数量，不算
    assert_eq!(items, [(34, 23), (35, 3), (3300, 1)]);
}

#[tokio::test]
async fn kills_without_item_records_have_no_items_field() {
    let db = KillsDb::in_memory();
    db.ready().await.unwrap();
    // 模拟旧数据：items 列为空
    let entry: R2z2Entry =
        serde_json::from_value(entry(501, "2026-12-09T10:00:00Z", 30000142, 100, 200)).unwrap();
    db.insert(&entry).await.unwrap();
    let kill = db.get(501).await.unwrap().unwrap();
    assert_eq!(
        kill.items.map(|items| items.len()),
        Some(0),
        "a kill with no items records an empty list"
    );
}

#[tokio::test]
async fn an_old_database_gets_the_new_columns_and_keeps_working() {
    use sqlx::sqlite::SqliteConnectOptions;
    use sqlx::{Connection, SqliteConnection};

    let dir = std::env::temp_dir().join(format!("eve-kills-migrate-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    // 第一批版本的库：没有 has_zkb 和 items 两列
    {
        let options = SqliteConnectOptions::new()
            .filename(dir.join("kills.db"))
            .create_if_missing(true);
        let mut connection = SqliteConnection::connect_with(&options).await.unwrap();
        sqlx::query(
            "CREATE TABLE kills_kill (kill_id INTEGER PRIMARY KEY, hash TEXT NOT NULL, ts INTEGER NOT NULL, system_id INTEGER NOT NULL,
             victim_character INTEGER, victim_corporation INTEGER, victim_alliance INTEGER, victim_ship INTEGER NOT NULL,
             damage_taken INTEGER NOT NULL, total_value REAL NOT NULL, points INTEGER NOT NULL, npc INTEGER NOT NULL,
             solo INTEGER NOT NULL, awox INTEGER NOT NULL, location_id INTEGER, pos_x REAL, pos_y REAL, pos_z REAL, labels TEXT NOT NULL)",
        )
        .execute(&mut connection)
        .await
        .unwrap();
        sqlx::query("INSERT INTO kills_kill VALUES (1,'h',1796000000,30000142,1,2,3,670,10,5.0,1,0,0,0,NULL,NULL,NULL,NULL,'[]')")
            .execute(&mut connection)
            .await
            .unwrap();
    }
    let db = KillsDb::open(dir.to_str().unwrap());
    let fresh: R2z2Entry =
        serde_json::from_value(entry(9, "2026-12-09T10:00:00Z", 30000142, 100, 200)).unwrap();
    assert!(
        db.insert(&fresh).await.unwrap(),
        "inserting works after the migration"
    );
    let old = db.get(1).await.unwrap().unwrap();
    assert!(
        old.zkb.is_some(),
        "rows from before the migration came from zKill"
    );
    assert!(old.items.is_none(), "and have no item record");
    assert!(db.get(9).await.unwrap().unwrap().items.is_some());
}

#[tokio::test]
async fn the_r2z2_block_is_remembered_across_restarts() {
    let db = KillsDb::in_memory();
    assert_eq!(db.blocked_until().await.unwrap(), 0);
    db.set_blocked_until(1_800_000_000).await.unwrap();
    assert_eq!(db.blocked_until().await.unwrap(), 1_800_000_000);
}

#[tokio::test]
async fn a_403_is_treated_as_a_block_and_waits_an_hour() {
    async fn forbidden() -> Response {
        StatusCode::FORBIDDEN.into_response()
    }
    let app = Router::new().route("/ephemeral/{name}", get(forbidden));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });

    let client = R2z2Client::new(&base, "eve-multitool-test");
    let error = match client.fetch(1).await {
        Err(error) => error,
        Ok(_) => panic!("a 403 must be an error"),
    };
    assert_eq!(
        error.wait(Duration::from_secs(15)),
        Duration::from_secs(3600),
        "never keep knocking while the IP is blocked"
    );
}

// ---------- 每日清理 ----------

/// 假时钟：sleep 不真的等，只把时间往前拨。
struct StepClock(std::sync::atomic::AtomicU64);

impl eve_core::daily::Clock for StepClock {
    fn now_unix(&self) -> u64 {
        self.0.load(Ordering::SeqCst)
    }
    fn sleep(
        &self,
        duration: Duration,
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = ()> + Send + '_>> {
        self.0.fetch_add(duration.as_secs(), Ordering::SeqCst);
        Box::pin(async {})
    }
}

#[tokio::test]
async fn the_retention_purge_runs_at_start_and_at_the_daily_time() {
    let db = Arc::new(seeded().await);
    assert_eq!(db.status(90).await.unwrap().kill_count, 4);
    let runs = Arc::new(AtomicU32::new(0));
    // 2027-01-15 10:00 UTC，距当天 11:15 还有 75 分钟
    let clock = StepClock(std::sync::atomic::AtomicU64::new(
        1_800_000_000 / 86_400 * 86_400 + 10 * 3600,
    ));
    let (task_db, counter) = (Arc::clone(&db), Arc::clone(&runs));
    eve_core::daily::drive(
        "test-kills-purge",
        11 * 60 + 15,
        eve_core::daily::Retry::NONE,
        &clock,
        Some(1),
        move || {
            let (db, counter) = (Arc::clone(&task_db), Arc::clone(&counter));
            eve_core::daily::boxed(async move {
                counter.fetch_add(1, Ordering::SeqCst);
                // 保留 0 天：库里现有的击杀都算过期
                collector::purge(&db, 0).await;
                eve_core::daily::Outcome::Done
            })
        },
    )
    .await;
    assert_eq!(
        runs.load(Ordering::SeqCst),
        2,
        "once at start, once at the daily time"
    );
    assert_eq!(db.status(90).await.unwrap().kill_count, 0);
}

/// 一封只改了时间、星系、受害舰船和 npc 标记的击杀
fn heat_entry(id: i64, time: &str, system: i64, ship: i64, npc: bool) -> R2z2Entry {
    let mut value = entry(id, time, system, 100, 200);
    value["esi"]["victim"]["ship_type_id"] = json!(ship);
    value["zkb"]["npc"] = json!(npc);
    parsed(&value)
}

#[tokio::test]
async fn heat_sums_each_system_inside_the_window_including_both_ends() {
    let db = KillsDb::in_memory();
    let mut militia = entry(7, "2026-12-09T11:40:00Z", 30000144, 100, 200);
    militia["esi"]["victim"]["faction_id"] = json!(500_001);
    militia["esi"]["victim"]["ship_type_id"] = json!(587);
    let mut militia_pod = militia.clone();
    militia_pod["killmail_id"] = json!(8);
    militia_pod["esi"]["killmail_id"] = json!(8);
    militia_pod["esi"]["victim"]["ship_type_id"] = json!(670);
    for kill in [
        parsed(&militia),
        parsed(&militia_pod),
        heat_entry(1, "2026-12-09T09:59:59Z", 30000142, 587, false),
        heat_entry(2, "2026-12-09T10:00:00Z", 30000142, 670, false),
        heat_entry(3, "2026-12-09T11:00:00Z", 30000142, 33328, true),
        heat_entry(4, "2026-12-09T12:00:00Z", 30000142, 587, true),
        heat_entry(5, "2026-12-09T12:00:01Z", 30000142, 587, false),
        heat_entry(6, "2026-12-09T11:30:00Z", 30000144, 587, false),
    ] {
        assert!(db.insert(&kill).await.unwrap());
    }
    let systems = db
        .heat(ts("2026-12-09T10:00:00Z"), ts("2026-12-09T12:00:00Z"))
        .await
        .unwrap();
    let got: Vec<_> = systems
        .iter()
        .map(|s| {
            (
                s.system_id,
                s.kills,
                s.npc_kills,
                s.pod_kills,
                s.militia_kills,
                s.value,
            )
        })
        .collect();
    assert_eq!(
        got,
        [
            (30000142, 3, 2, 2, 0, 3703.5),
            (30000144, 3, 0, 1, 1, 3703.5)
        ]
    );
}

#[tokio::test]
async fn heat_of_an_empty_window_lists_no_systems() {
    let db = seeded().await;
    let systems = db
        .heat(ts("2026-11-01T00:00:00Z"), ts("2026-11-02T00:00:00Z"))
        .await
        .unwrap();
    assert!(systems.is_empty());
}

#[tokio::test]
async fn heat_endpoint_defaults_to_a_day_and_rejects_other_ranges() {
    let app = http::routes(Arc::new(KillsState::new(Arc::new(seeded().await), 30)));
    let get = |uri: &'static str| {
        let app = app.clone();
        async move {
            app.oneshot(Request::get(uri).body(Body::empty()).unwrap())
                .await
                .unwrap()
        }
    };
    let response = get("/heat").await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()["cache-control"], "public, max-age=60");
    let body = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    let body: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(body["hours"], 24);
    assert!(body["generatedAt"].as_i64().unwrap() > 0);
    assert!(body["systems"].is_array());
    for uri in ["/heat?hours=0", "/heat?hours=169"] {
        assert_eq!(get(uri).await.status(), StatusCode::BAD_REQUEST, "{uri}");
    }
    assert_eq!(get("/heat?hours=168").await.status(), StatusCode::OK);
}
