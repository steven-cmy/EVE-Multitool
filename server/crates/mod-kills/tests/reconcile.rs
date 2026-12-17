//! 回填按 zKill 对账、实时采集遇到缺文件：用本地假服务器测试，不联网。

use std::collections::{BTreeMap, HashSet};
use std::io::Write;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use eve_mod_esi::client::UpstreamClient;
use eve_mod_kills::archive::{run_round, ArchiveClient, RECONCILE_MAX_PER_DAY};
use eve_mod_kills::collector::{self, Pacing, R2z2Client};
use eve_mod_kills::db::KillsDb;
use serde_json::{json, Value};

// 今天是 2026-12-10，昨天（12-09）是回填的第一天
const TODAY: i64 = 1_796_860_800;
const DAY_09: i64 = 1_796_774_400;
const NOON_09: i64 = DAY_09 + 43_200;

fn kill_json(id: i64, time: &str) -> Value {
    json!({
        "killmail_id": id,
        "killmail_time": time,
        "solar_system_id": 30000142,
        "victim": { "alliance_id": 99, "corporation_id": 98, "character_id": 97, "ship_type_id": 587, "damage_taken": 100 },
        "attackers": [
            { "character_id": 1, "corporation_id": 2, "alliance_id": 3, "ship_type_id": 11, "weapon_type_id": 12, "damage_done": 100, "final_blow": true, "security_status": 1.0 }
        ]
    })
}

fn make_archive(kills: &[Value]) -> Vec<u8> {
    let mut tar_bytes = Vec::new();
    {
        let mut builder = tar::Builder::new(&mut tar_bytes);
        for kill in kills {
            let body = serde_json::to_vec(kill).unwrap();
            let mut header = tar::Header::new_gnu();
            header.set_size(body.len() as u64);
            header.set_mode(0o644);
            builder
                .append_data(
                    &mut header,
                    format!("killmails/{}.json", kill["killmail_id"]),
                    body.as_slice(),
                )
                .unwrap();
        }
        builder.finish().unwrap();
    }
    let mut encoder = bzip2::write::BzEncoder::new(Vec::new(), bzip2::Compression::fast());
    encoder.write_all(&tar_bytes).unwrap();
    encoder.finish().unwrap()
}

fn hash_of(id: i64) -> String {
    format!("{id:040x}")
}

/// 假的 EVE Ref、R2Z2（history）和 ESI；每一项都可以在测试中途改。
#[derive(Default)]
struct World {
    /// EVE Ref：日期（`2026-12-09`）-> 归档里的击杀
    everef: BTreeMap<String, Vec<Value>>,
    everef_totals: BTreeMap<String, i64>,
    /// R2Z2 每日总数（`20261209`）；None 表示读不到
    zkill_totals: Option<BTreeMap<String, i64>>,
    totals_status: u16,
    /// R2Z2 当日索引
    zkill_index: BTreeMap<String, BTreeMap<String, String>>,
    index_status: u16,
    /// ESI 能返回的击杀（id -> 原文）；不在里面的返回 404
    esi: BTreeMap<i64, Value>,
    esi_status: u16,
}

#[derive(Default)]
struct Hits {
    totals: AtomicU32,
    index: AtomicU32,
    esi: AtomicU32,
    everef_files: AtomicU32,
}

struct Fake {
    world: Mutex<World>,
    hits: Hits,
}

async fn everef_totals(State(fake): State<Arc<Fake>>) -> Json<Value> {
    let world = fake.world.lock().unwrap();
    Json(json!(world.everef_totals))
}

async fn everef_index(State(fake): State<Arc<Fake>>) -> Json<Value> {
    let world = fake.world.lock().unwrap();
    let files: Vec<Value> = world
        .everef
        .iter()
        .map(|(day, kills)| json!({ "name": format!("killmails-{day}.tar.bz2"), "size": make_archive(kills).len() }))
        .collect();
    Json(json!({ "path": "killmails", "files": files }))
}

async fn everef_file(
    State(fake): State<Arc<Fake>>,
    Path((_year, name)): Path<(String, String)>,
) -> Response {
    fake.hits.everef_files.fetch_add(1, Ordering::SeqCst);
    let day = name
        .trim_start_matches("killmails-")
        .trim_end_matches(".tar.bz2");
    let world = fake.world.lock().unwrap();
    match world.everef.get(day) {
        Some(kills) => make_archive(kills).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn history_totals(State(fake): State<Arc<Fake>>) -> Response {
    fake.hits.totals.fetch_add(1, Ordering::SeqCst);
    let world = fake.world.lock().unwrap();
    if world.totals_status != 200 {
        return StatusCode::from_u16(world.totals_status)
            .unwrap()
            .into_response();
    }
    match &world.zkill_totals {
        Some(totals) => Json(json!(totals)).into_response(),
        None => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

async fn history_day(State(fake): State<Arc<Fake>>, Path(name): Path<String>) -> Response {
    fake.hits.index.fetch_add(1, Ordering::SeqCst);
    let world = fake.world.lock().unwrap();
    if world.index_status != 200 {
        return StatusCode::from_u16(world.index_status)
            .unwrap()
            .into_response();
    }
    let day = name.trim_end_matches(".json");
    match world.zkill_index.get(day) {
        Some(index) => Json(json!(index)).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn esi_killmail(
    State(fake): State<Arc<Fake>>,
    Path((id, hash)): Path<(i64, String)>,
) -> Response {
    fake.hits.esi.fetch_add(1, Ordering::SeqCst);
    let world = fake.world.lock().unwrap();
    if world.esi_status != 200 {
        return StatusCode::from_u16(world.esi_status)
            .unwrap()
            .into_response();
    }
    assert_eq!(hash, hash_of(id), "the hash from the index is used");
    match world.esi.get(&id) {
        Some(kill) => {
            // ESI 的原文里没有 killmail_id 以外的包装；这里和真实返回一样带上 id
            Json(kill.clone()).into_response()
        }
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

struct Servers {
    everef: String,
    r2z2: String,
    esi: String,
    fake: Arc<Fake>,
}

async fn serve(router: Router) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    base
}

async fn spawn(world: World) -> Servers {
    let fake = Arc::new(Fake {
        world: Mutex::new(world),
        hits: Hits::default(),
    });
    let everef = Router::new()
        .route("/killmails/totals.json", get(everef_totals))
        .route("/killmails/{year}/index.json", get(everef_index))
        .route("/killmails/{year}/{name}", get(everef_file))
        .with_state(Arc::clone(&fake));
    let r2z2 = Router::new()
        .route("/history/totals.json", get(history_totals))
        .route("/history/{name}", get(history_day))
        .with_state(Arc::clone(&fake));
    let esi = Router::new()
        .route("/killmails/{id}/{hash}/", get(esi_killmail))
        .with_state(Arc::clone(&fake));
    Servers {
        everef: serve(everef).await,
        r2z2: serve(r2z2).await,
        esi: serve(esi).await,
        fake,
    }
}

fn client(servers: &Servers) -> ArchiveClient {
    ArchiveClient::new(&servers.everef, "eve-multitool-test").with_reconcile(
        R2z2Client::new(&servers.r2z2, "eve-multitool-test"),
        UpstreamClient::new(&servers.esi, "2025-12-16", "eve-multitool-test"),
        90,
    )
}

fn day_world(archive_ids: &[i64], everef_total: i64, zkill_total: i64, index_ids: &[i64]) -> World {
    let mut world = World {
        totals_status: 200,
        index_status: 200,
        esi_status: 200,
        ..World::default()
    };
    let kills: Vec<Value> = archive_ids
        .iter()
        .map(|id| kill_json(*id, "2026-12-09T10:00:00Z"))
        .collect();
    world.everef.insert("2026-12-09".into(), kills);
    world.everef_totals.insert("20261209".into(), everef_total);
    world.zkill_totals = Some(BTreeMap::from([("20261209".into(), zkill_total)]));
    world.zkill_index.insert(
        "20261209".into(),
        index_ids
            .iter()
            .map(|id| (id.to_string(), hash_of(*id)))
            .collect(),
    );
    for id in index_ids {
        world
            .esi
            .insert(*id, kill_json(*id, "2026-12-09T11:00:00Z"));
    }
    world
}

async fn db_with_coverage() -> KillsDb {
    let db = KillsDb::in_memory();
    db.ensure_coverage(NOON_09).await.unwrap();
    db
}

#[tokio::test]
async fn a_day_short_of_zkill_is_filled_from_esi_and_extends_coverage() {
    // EVE Ref 的数和归档文件一致（2 封），zKill 说这一天有 4 封
    let servers = spawn(day_world(&[10, 11], 2, 4, &[10, 11, 12, 13])).await;
    let client = client(&servers);
    let db = db_with_coverage().await;

    run_round(&client, &db, 2, TODAY).await;

    let status = db.status(90).await.unwrap();
    assert_eq!(status.kill_count, 4);
    assert_eq!(status.archive_days, 1, "the day is complete now");
    assert_eq!(status.short_days, 0);
    assert_eq!(
        status.coverage_from, DAY_09,
        "coverage reaches the day start"
    );
    assert_eq!(servers.fake.hits.esi.load(Ordering::SeqCst), 2);
    let filled = db.get(12).await.unwrap().unwrap();
    assert!(filled.zkb.is_none(), "reconciled kills carry no zkb");
    assert_eq!(filled.attackers.len(), 1);

    // 再跑一轮：数已经对上，不再取索引，也不再问 ESI
    run_round(&client, &db, 2, TODAY).await;
    assert_eq!(servers.fake.hits.index.load(Ordering::SeqCst), 1);
    assert_eq!(servers.fake.hits.esi.load(Ordering::SeqCst), 2);
    assert_eq!(servers.fake.hits.totals.load(Ordering::SeqCst), 2);
}

#[tokio::test]
async fn a_failed_esi_leaves_the_day_short_and_visible() {
    let mut world = day_world(&[10, 11], 2, 4, &[10, 11, 12, 13]);
    world.esi_status = 500;
    let servers = spawn(world).await;
    let client = client(&servers);
    let db = db_with_coverage().await;

    run_round(&client, &db, 2, TODAY).await;

    let status = db.status(90).await.unwrap();
    assert_eq!(status.kill_count, 2);
    assert_eq!(status.archive_days, 0);
    assert_eq!(
        status.short_days, 1,
        "the day is shorter than zKill's count"
    );
    assert_eq!(
        status.coverage_from, NOON_09,
        "an incomplete day must not move the start"
    );
    // 500 之后这一天不再继续请求
    assert_eq!(servers.fake.hits.esi.load(Ordering::SeqCst), 1);

    // ESI 好了，下一轮立刻接着补（上一轮没处理完，不受取索引间隔限制）
    servers.fake.world.lock().unwrap().esi_status = 200;
    run_round(&client, &db, 2, TODAY).await;
    let status = db.status(90).await.unwrap();
    assert_eq!(status.kill_count, 4);
    assert_eq!(status.short_days, 0);
    assert_eq!(status.coverage_from, DAY_09);
}

#[tokio::test]
async fn a_recent_day_is_rechecked_when_zkill_adds_a_late_kill() {
    let servers = spawn(day_world(&[10, 11], 2, 2, &[10, 11])).await;
    let client = client(&servers);
    let db = db_with_coverage().await;
    run_round(&client, &db, 2, TODAY).await;
    assert_eq!(db.status(90).await.unwrap().archive_days, 1);
    assert_eq!(servers.fake.hits.index.load(Ordering::SeqCst), 0);

    // zKill 之后迟到补进一封
    {
        let mut world = servers.fake.world.lock().unwrap();
        world
            .zkill_totals
            .as_mut()
            .unwrap()
            .insert("20261209".into(), 3);
        world
            .zkill_index
            .get_mut("20261209")
            .unwrap()
            .insert("99".into(), hash_of(99));
        world.esi.insert(99, kill_json(99, "2026-12-09T20:00:00Z"));
    }
    run_round(&client, &db, 2, TODAY).await;
    let status = db.status(90).await.unwrap();
    assert_eq!(status.kill_count, 3);
    assert_eq!(status.archive_days, 1, "still complete, with the late kill");
    assert_eq!(servers.fake.hits.esi.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn an_old_day_is_not_requested_again_after_the_first_pass() {
    // 12-09 往前数第 9 天（超过 7 天的复查范围）
    let mut world = day_world(&[10, 11], 2, 2, &[10, 11]);
    let old: Vec<Value> = vec![
        kill_json(5, "2026-12-01T10:00:00Z"),
        kill_json(6, "2026-12-01T11:00:00Z"),
    ];
    world.everef.insert("2026-12-01".into(), old);
    world.everef_totals.insert("20261201".into(), 2);
    world
        .zkill_totals
        .as_mut()
        .unwrap()
        .insert("20261201".into(), 2);
    let servers = spawn(world).await;
    let client = client(&servers);
    let db = db_with_coverage().await;

    run_round(&client, &db, 10, TODAY).await;
    assert_eq!(db.status(90).await.unwrap().archive_days, 2);
    let files = servers.fake.hits.everef_files.load(Ordering::SeqCst);

    // 首轮已做过：12-01 的 zKill 数变大，也不会再去取它的索引（它超过了复查范围）
    {
        let mut world = servers.fake.world.lock().unwrap();
        world
            .zkill_totals
            .as_mut()
            .unwrap()
            .insert("20261201".into(), 3);
        world.zkill_index.insert("20261201".into(), BTreeMap::new());
    }
    run_round(&client, &db, 10, TODAY).await;
    assert_eq!(servers.fake.hits.index.load(Ordering::SeqCst), 0);
    assert_eq!(servers.fake.hits.everef_files.load(Ordering::SeqCst), files);
    assert_eq!(db.status(90).await.unwrap().archive_days, 2);
}

#[tokio::test]
async fn the_first_pass_after_an_upgrade_rechecks_every_recorded_day() {
    let mut world = day_world(&[10, 11], 2, 3, &[10, 11, 12]);
    // 12-01 在复查范围之外，但升级后的第一轮要对一遍
    let old: Vec<Value> = vec![
        kill_json(5, "2026-12-01T10:00:00Z"),
        kill_json(6, "2026-12-01T11:00:00Z"),
    ];
    world.everef.insert("2026-12-01".into(), old);
    world.everef_totals.insert("20261201".into(), 2);
    world
        .zkill_totals
        .as_mut()
        .unwrap()
        .insert("20261201".into(), 3);
    world.zkill_index.insert(
        "20261201".into(),
        [5, 6, 7]
            .iter()
            .map(|id| (id.to_string(), hash_of(*id)))
            .collect(),
    );
    world.esi.insert(7, kill_json(7, "2026-12-01T12:00:00Z"));
    let servers = spawn(world).await;
    let client = client(&servers);
    let db = db_with_coverage().await;
    // 旧版本留下的记录：两天都标成了完整（它们按 EVE Ref 的数是完整的），没有 zKill 数
    for (day, size) in [("2026-12-09", 0), ("2026-12-01", 0)] {
        db.record_day(day, size, true, 2).await.unwrap();
    }
    db.insert_archive(&[
        serde_json::from_value(kill_json(10, "2026-12-09T10:00:00Z")).unwrap(),
        serde_json::from_value(kill_json(11, "2026-12-09T10:00:00Z")).unwrap(),
        serde_json::from_value(kill_json(5, "2026-12-01T10:00:00Z")).unwrap(),
        serde_json::from_value(kill_json(6, "2026-12-01T11:00:00Z")).unwrap(),
    ])
    .await
    .unwrap();

    run_round(&client, &db, 10, TODAY).await;

    let status = db.status(90).await.unwrap();
    assert_eq!(status.kill_count, 6, "one kill was added to each day");
    assert_eq!(servers.fake.hits.esi.load(Ordering::SeqCst), 2);
    assert_eq!(status.short_days, 0);
    assert_eq!(db.state_i64("reconcile_v1_done").await.unwrap(), Some(1));
}

#[tokio::test]
async fn unreadable_zkill_totals_leave_the_marks_alone() {
    let mut world = day_world(&[10, 11], 2, 5, &[10, 11, 12, 13, 14]);
    world.zkill_totals = None; // 500
    let servers = spawn(world).await;
    let client = client(&servers);
    let db = db_with_coverage().await;

    // EVE Ref 部分照旧：按它的数，这一天完整
    run_round(&client, &db, 2, TODAY).await;
    let status = db.status(90).await.unwrap();
    assert_eq!(status.kill_count, 2);
    assert_eq!(status.archive_days, 1);
    assert_eq!(servers.fake.hits.index.load(Ordering::SeqCst), 0);
    assert_eq!(servers.fake.hits.esi.load(Ordering::SeqCst), 0);
    assert_eq!(db.state_i64("reconcile_v1_done").await.unwrap(), None);

    // 之后 zKill 的数读不到：已有的完整标记不动
    run_round(&client, &db, 2, TODAY).await;
    assert_eq!(db.status(90).await.unwrap().archive_days, 1);
}

#[tokio::test]
async fn a_429_records_the_block_and_stops_all_r2z2_requests() {
    let mut world = day_world(&[10, 11], 2, 4, &[10, 11, 12, 13]);
    world.totals_status = 429;
    let servers = spawn(world).await;
    let client = client(&servers);
    let db = db_with_coverage().await;

    run_round(&client, &db, 2, TODAY).await;
    assert_eq!(servers.fake.hits.totals.load(Ordering::SeqCst), 1);
    assert!(
        db.blocked_until().await.unwrap() > 0,
        "the block is remembered"
    );
    // 封禁期间再来一轮：不再发任何 R2Z2 请求，EVE Ref 部分照旧
    run_round(&client, &db, 2, TODAY).await;
    assert_eq!(servers.fake.hits.totals.load(Ordering::SeqCst), 1);
    assert_eq!(servers.fake.hits.index.load(Ordering::SeqCst), 0);
    assert_eq!(servers.fake.hits.esi.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn a_429_on_the_day_index_blocks_the_rest_of_the_round() {
    let mut world = day_world(&[10, 11], 2, 4, &[10, 11, 12, 13]);
    world.index_status = 429;
    let servers = spawn(world).await;
    let client = client(&servers);
    let db = db_with_coverage().await;

    run_round(&client, &db, 2, TODAY).await;
    assert_eq!(servers.fake.hits.index.load(Ordering::SeqCst), 1);
    assert_eq!(servers.fake.hits.esi.load(Ordering::SeqCst), 0);
    assert!(db.blocked_until().await.unwrap() > 0);
    assert_eq!(db.status(90).await.unwrap().short_days, 1);

    run_round(&client, &db, 2, TODAY).await;
    assert_eq!(servers.fake.hits.index.load(Ordering::SeqCst), 1, "blocked");
    assert_eq!(servers.fake.hits.totals.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn at_most_500_kills_are_fetched_per_day_per_round() {
    let ids: Vec<i64> = (1000..1000 + 620).collect();
    let servers = spawn(day_world(&[10], 1, 621, &{
        let mut all = vec![10];
        all.extend(&ids);
        all
    }))
    .await;
    let client = client(&servers);
    let db = db_with_coverage().await;

    run_round(&client, &db, 2, TODAY).await;
    assert_eq!(
        servers.fake.hits.esi.load(Ordering::SeqCst) as usize,
        RECONCILE_MAX_PER_DAY
    );
    let status = db.status(90).await.unwrap();
    assert_eq!(status.kill_count, 1 + RECONCILE_MAX_PER_DAY as i64);
    assert_eq!(status.short_days, 1);

    // 下一轮接着补剩下的
    run_round(&client, &db, 2, TODAY).await;
    assert_eq!(db.status(90).await.unwrap().kill_count, 621);
    assert_eq!(db.status(90).await.unwrap().short_days, 0);
}

// ---------- 实时采集：中间缺一个文件 ----------

struct Feed {
    existing: Mutex<HashSet<i64>>,
    head: i64,
    sequence_hits: AtomicU32,
}

async fn feed_sequence(State(feed): State<Arc<Feed>>) -> Json<Value> {
    feed.sequence_hits.fetch_add(1, Ordering::SeqCst);
    Json(json!({ "sequence": feed.head }))
}

async fn feed_file(State(feed): State<Arc<Feed>>, Path(name): Path<String>) -> Response {
    let Some(number) = name
        .strip_suffix(".json")
        .and_then(|n| n.parse::<i64>().ok())
    else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    if !feed.existing.lock().unwrap().contains(&number) {
        return StatusCode::NOT_FOUND.into_response();
    }
    Json(json!({
        "killmail_id": number,
        "hash": hash_of(number),
        "esi": kill_json(number, "2026-12-09T10:00:00Z"),
        "zkb": { "totalValue": 1.0, "points": 1, "npc": false, "solo": false, "awox": false, "labels": [] },
        "sequence_id": number
    }))
    .into_response()
}

async fn spawn_feed(existing: impl IntoIterator<Item = i64>, head: i64) -> (String, Arc<Feed>) {
    let feed = Arc::new(Feed {
        existing: Mutex::new(existing.into_iter().collect()),
        head,
        sequence_hits: AtomicU32::new(0),
    });
    let app = Router::new()
        .route("/ephemeral/sequence.json", get(feed_sequence))
        .route("/ephemeral/{name}", get(feed_file))
        .with_state(Arc::clone(&feed));
    (serve(app).await, feed)
}

fn fast() -> Pacing {
    Pacing {
        pace: Duration::from_millis(1),
        not_found_wait: Duration::from_millis(20),
        error_wait: Duration::from_millis(20),
    }
}

async fn run_collector(base: &str, db: &Arc<KillsDb>, millis: u64) {
    let client = Arc::new(R2z2Client::new(base, "eve-multitool-test"));
    let task = tokio::spawn(collector::run(client, Arc::clone(db), fast()));
    tokio::time::sleep(Duration::from_millis(millis)).await;
    task.abort();
}

#[tokio::test]
async fn a_single_missing_file_is_skipped_when_the_feed_is_a_little_ahead() {
    // 1001 缺了，1002 到 1010 在；sequence.json 说已经到 1100（落后 100，不到 2000）
    let (base, feed) = spawn_feed(1002..=1010, 1100).await;
    let db = Arc::new(KillsDb::in_memory());
    db.set_last_sequence(1000).await.unwrap();
    let before = NOON_09;
    db.reset_coverage(before).await.unwrap();

    run_collector(&base, &db, 600).await;

    let status = db.status(90).await.unwrap();
    assert_eq!(status.kill_count, 9, "1002..=1010 are stored");
    assert_eq!(status.holes_skipped, 1);
    assert_eq!(status.coverage_from, before, "the coverage start is kept");
    assert!(feed.sequence_hits.load(Ordering::SeqCst) <= 2);
}

#[tokio::test]
async fn a_far_behind_feed_still_jumps_ahead_and_resets_coverage() {
    let (base, _feed) = spawn_feed(4001..=4003, 4001).await;
    let db = Arc::new(KillsDb::in_memory());
    db.set_last_sequence(1000).await.unwrap();
    db.reset_coverage(NOON_09).await.unwrap();

    run_collector(&base, &db, 600).await;

    let status = db.status(90).await.unwrap();
    assert_eq!(status.kill_count, 3);
    assert_eq!(status.holes_skipped, 0);
    assert!(
        status.coverage_from > NOON_09,
        "coverage restarts at the jump"
    );
}

#[tokio::test]
async fn a_known_lag_does_not_refresh_the_catch_up_time() {
    // 落后 499，但 1002 也不存在：既不能跳过，也不能当作已经追平
    let (base, _feed) = spawn_feed([1300], 1500).await;
    let db = Arc::new(KillsDb::in_memory());
    db.set_last_sequence(1000).await.unwrap();

    run_collector(&base, &db, 500).await;

    let status = db.status(90).await.unwrap();
    assert_eq!(status.kill_count, 0);
    assert_eq!(status.holes_skipped, 0);
    assert_eq!(status.caught_up_at, 0, "still behind, so not caught up");
}

#[tokio::test]
async fn a_feed_at_the_live_edge_still_records_catching_up() {
    // 追平：sequence.json 比下一个只多 20（每 51 封才更新一次）
    let (base, _feed) = spawn_feed(1001..=1010, 1030).await;
    let db = Arc::new(KillsDb::in_memory());
    db.set_last_sequence(1000).await.unwrap();

    run_collector(&base, &db, 500).await;

    let status = db.status(90).await.unwrap();
    assert_eq!(status.kill_count, 10);
    assert!(status.caught_up_at > 0);
    assert_eq!(status.holes_skipped, 0);
}

#[tokio::test]
async fn an_old_kills_days_table_gets_the_new_columns() {
    use sqlx::sqlite::SqliteConnectOptions;
    use sqlx::{Connection, SqliteConnection};

    let dir = std::env::temp_dir().join(format!("eve-kills-days-migrate-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    {
        let options = SqliteConnectOptions::new()
            .filename(dir.join("kills.db"))
            .create_if_missing(true);
        let mut connection = SqliteConnection::connect_with(&options).await.unwrap();
        sqlx::query("CREATE TABLE kills_days (day TEXT PRIMARY KEY, size INTEGER NOT NULL, complete INTEGER NOT NULL, kills INTEGER NOT NULL, at INTEGER NOT NULL)")
            .execute(&mut connection)
            .await
            .unwrap();
        sqlx::query("INSERT INTO kills_days VALUES ('2026-12-09', 100, 1, 5, 1)")
            .execute(&mut connection)
            .await
            .unwrap();
    }
    let db = KillsDb::open(dir.to_str().unwrap());
    let record = db.day_record("2026-12-09").await.unwrap().unwrap();
    // 记录保留，但这个旧库没有原文列：标成未完成、等归档回填重写
    assert_eq!((record.kills, record.complete, record.size), (5, false, -1));
    assert_eq!(record.zkill, 0);
    assert_eq!(db.status(90).await.unwrap().archive_days, 0);
}
