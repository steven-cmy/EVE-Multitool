//! 堵门识别：判定规则用手写的击杀，端到端用内存库和假的 SDE。

use std::sync::Arc;

use axum::{
    body::Body,
    http::{Request, StatusCode},
    routing::get,
    Json, Router,
};
use eve_mod_kills::{
    camps::{detect, run, side, CampAttacker, CampFinder, GateKill, Gates, Side},
    db::KillsDb,
    http::{self, KillsState},
    model::R2z2Entry,
    time::{format_iso, parse_iso},
};
use eve_mod_sde::{service::SdeService, store::SdeStore, upstream::SdeUpstream};
use serde_json::{json, Value};
use tower::ServiceExt;

const GATE: i64 = 50_000_001;
const MINUTE: i64 = 60;

/// 受害者 `victim`（自成一个联盟）在 `minute` 分被 `attackers` 打掉。
fn kill(minute: i64, victim: i64, attackers: &[i64]) -> GateKill {
    GateKill {
        id: minute * 1000 + victim,
        ts: minute * MINUTE,
        gate: GATE,
        victim,
        victim_side: Some(Side::Alliance(victim)),
        attackers: attackers
            .iter()
            .map(|character| CampAttacker {
                character: *character,
                side: Some(Side::Alliance(9_000)),
                ship: Some(621),
                weapon: Some(2929),
                damage: 100,
            })
            .collect(),
    }
}

#[test]
fn separate_victims_of_one_crew_are_a_camp() {
    let found = detect(vec![
        kill(0, 1, &[100, 101]),
        kill(12, 2, &[101, 102]),
        kill(30, 3, &[102]),
    ]);
    assert_eq!(found.len(), 1, "通过共同攻击者连成一伙");
    assert_eq!(found[0].kills.len(), 3);
    assert_eq!(found[0].incidents, 3);
}

#[test]
fn single_kills_and_unrelated_attackers_are_not_a_camp() {
    assert!(detect(vec![kill(0, 1, &[100])]).is_empty());
    assert!(detect(vec![kill(0, 1, &[100]), kill(20, 2, &[200])]).is_empty());
    let mut elsewhere = kill(20, 2, &[100]);
    elsewhere.gate = GATE + 1;
    assert!(detect(vec![kill(0, 1, &[100]), elsewhere]).is_empty());
}

#[test]
fn ship_and_pod_or_one_engagement_count_once() {
    // 船和太空舱
    assert!(detect(vec![kill(0, 1, &[100]), kill(1, 1, &[100])]).is_empty());
    // 4 分钟内的几个不同受害者是一次交火
    assert!(detect(vec![
        kill(0, 1, &[100]),
        kill(2, 2, &[100]),
        kill(4, 3, &[100])
    ])
    .is_empty());
    // 同一个人隔很久回来又被打：受害者只有一个
    assert!(detect(vec![kill(0, 1, &[100]), kill(30, 1, &[100])]).is_empty());
    // 同一组织接连损失，每次相隔不到 10 分钟，算一次
    let fleet = [(0, 1), (8, 2), (16, 3)].map(|(minute, victim)| {
        let mut loss = kill(minute, victim, &[100]);
        loss.victim_side = Some(Side::Alliance(7));
        loss
    });
    assert!(detect(fleet.to_vec()).is_empty());
}

#[test]
fn a_busy_camp_without_pauses_still_counts_every_incident() {
    let kills = (0..10).map(|n| kill(n * 3, n + 1, &[100])).collect();
    let found = detect(kills);
    assert_eq!(found[0].incidents, 5, "每隔 5 分钟以上算新的一次");
}

#[test]
fn a_long_pause_starts_another_camp() {
    let found = detect(vec![
        kill(0, 1, &[100]),
        kill(20, 2, &[100]),
        kill(200, 3, &[100]),
        kill(230, 4, &[100]),
    ]);
    assert_eq!(found.len(), 2);
    assert!(found.iter().all(|crew| crew.incidents == 2));
    // 一天里零散的几次击杀凑不成堵门
    let scattered = (0..6).map(|n| kill(n * 120, n + 1, &[100])).collect();
    assert!(detect(scattered).is_empty());
}

#[test]
fn fights_are_not_camps() {
    // 互有损失
    let mut lost = kill(10, 100, &[1]);
    lost.victim_side = Some(Side::Alliance(9_000));
    lost.attackers[0].side = Some(Side::Alliance(1));
    let traded = vec![kill(0, 1, &[100]), lost, kill(20, 2, &[100])];
    assert!(detect(traded).is_empty());
    // 舰队战
    let blob: Vec<i64> = (100..150).collect();
    assert!(detect(vec![kill(0, 1, &blob), kill(20, 2, &blob)]).is_empty());
    // 自己人互打
    let internal = [(0, 1), (20, 2)].map(|(minute, victim)| {
        let mut loss = kill(minute, victim, &[100]);
        loss.victim_side = Some(Side::Alliance(9_000));
        loss
    });
    assert!(detect(internal.to_vec()).is_empty());
}

#[test]
fn npc_corporations_are_not_a_side() {
    assert_eq!(side(Some(1_000_180), None), None);
    assert_eq!(
        side(Some(98_000_001), None),
        Some(Side::Corporation(98_000_001))
    );
    assert_eq!(side(Some(98_000_001), Some(99)), Some(Side::Alliance(99)));
}

const STARGATES: &str = concat!(
    r#"{"stargateID":50000001,"destination":{"solarSystemID":30002,"stargateID":50000002},"position":{"x":1000000000,"y":0,"z":0},"solarSystemID":30001,"typeID":16}"#,
    "\n",
    r#"{"stargateID":50000003,"destination":{"solarSystemID":30003,"stargateID":50000004},"position":{"x":1000400000,"y":0,"z":0},"solarSystemID":30001,"typeID":16}"#,
    "\n"
);

#[test]
fn a_position_belongs_to_the_nearest_gate_in_range() {
    let gates = Gates::parse(STARGATES.as_bytes()).unwrap();
    let near = |x: f64| gates.near(30001, [x, 0.0, 0.0]).map(|gate| gate.id);
    assert_eq!(near(1_000_020_000.0), Some(50_000_001));
    assert_eq!(near(1_000_300_000.0), Some(50_000_003));
    assert_eq!(near(999_600_000.0), None, "400 km 外");
    assert!(gates.near(30002, [0.0; 3]).is_none());
    assert!(Gates::parse(b"").is_none());
}

fn entry(id: i64, ts: i64, victim: i64, weapon: i64, ship: i64) -> R2z2Entry {
    serde_json::from_value(json!({
        "killmail_id": id,
        "hash": "h",
        "esi": {
            "killmail_time": format_iso(ts),
            "solar_system_id": 30001,
            "victim": {
                "character_id": victim, "corporation_id": 98_000_000 + victim, "ship_type_id": 670,
                "damage_taken": 100, "position": {"x": 1_000_010_000.0, "y": 0.0, "z": 0.0}
            },
            "attackers": [
                {"character_id": 500, "corporation_id": 98_009_999, "ship_type_id": ship, "weapon_type_id": weapon, "damage_done": 90, "final_blow": true},
                {"corporation_id": 1_000_125, "ship_type_id": 1, "weapon_type_id": 1, "damage_done": 10, "final_blow": false}
            ]
        },
        "zkb": {"totalValue": 1.0, "points": 1, "npc": false, "solo": false, "awox": false, "labels": []},
        "sequence_id": id
    }))
    .unwrap()
}

/// 假的 SDE：星门表、立体炸弹（9001）、拦截舰（9002）和普通物品（9003）。
async fn sde(with_types: bool) -> Arc<SdeService> {
    let record = |group: i64| get(move || async move { Json(json!({ "groupID": group })) });
    let mut router = Router::new()
        .route(
            "/tranquility/latest/",
            get(|| async {
                Json(json!({ "release": "r1", "tables": {
                    "mapStargates": { "version": "1" }, "types": { "version": "1" }
                } }))
            }),
        )
        .route(
            "/tranquility/r1/mapStargates.jsonl",
            get(|| async { STARGATES }),
        );
    if with_types {
        router = router
            .route("/tranquility/r1/types/9001.json", record(72))
            .route("/tranquility/r1/types/9002.json", record(541))
            .route("/tranquility/r1/types/9003.json", record(27));
    } else {
        router = router.route(
            "/tranquility/r1/types/{file}",
            get(|| async { StatusCode::INTERNAL_SERVER_ERROR }),
        );
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    SdeService::new(
        SdeUpstream::new(&base, "tranquility", "eve-multitool-test"),
        SdeStore::in_memory(),
    )
}

async fn seeded(now: i64) -> Arc<KillsDb> {
    let db = Arc::new(KillsDb::in_memory());
    for kill in [
        entry(1, now - 100 * MINUTE, 11, 9001, 9003),
        entry(2, now - 40 * MINUTE, 12, 9001, 9003),
        entry(3, now - 25 * MINUTE, 13, 9003, 9002),
        entry(4, now - 5 * MINUTE, 14, 9001, 9003),
    ] {
        db.insert(&kill).await.unwrap();
    }
    db
}

#[tokio::test]
async fn camps_carry_counts_and_kinds() {
    let now = parse_iso("2026-12-10T12:00:00Z").unwrap();
    let mut finder = CampFinder::new(seeded(now).await, sde(true).await);
    let first = finder.find(now).await.unwrap().unwrap();
    assert_eq!(first.camps[0].smartbomb_kills, None, "武器还没查");
    assert!(finder.learn().await);
    let found = finder.find(now).await.unwrap().unwrap();
    assert!(!finder.learn().await, "都查过了");
    assert_eq!(found.generated_at, now);
    assert_eq!(found.covered_from, now - 100 * MINUTE, "库里最早的一封");
    assert_eq!(found.camps.len(), 1);
    let camp = &found.camps[0];
    assert_eq!(
        (camp.system_id, camp.gate_id, camp.destination_id),
        (30001, GATE, 30002)
    );
    assert_eq!((camp.kills, camp.incidents, camp.victims), (3, 3, 3));
    assert_eq!(camp.attackers, 1, "NPC 不算人");
    assert_eq!(camp.smartbomb_kills, Some(2));
    assert_eq!(camp.interdictor_kills, Some(1));
    assert_eq!(camp.first_at, now - 40 * MINUTE);
    assert_eq!(camp.last_at, now - 5 * MINUTE);
    assert_eq!(camp.kill_ids, vec![4, 3, 2], "停手一小时以前的那封不算");

    let later = finder.find(now + 24 * 60 * MINUTE).await.unwrap().unwrap();
    assert!(later.camps.is_empty(), "过了 24 小时就不再列出");
}

#[tokio::test]
async fn unknown_types_leave_the_kind_out() {
    let now = parse_iso("2026-12-10T12:00:00Z").unwrap();
    let mut finder = CampFinder::new(seeded(now).await, sde(false).await);
    finder.find(now).await.unwrap();
    assert!(!finder.learn().await);
    let found = finder.find(now).await.unwrap().unwrap();
    assert_eq!(found.camps[0].kills, 3);
    assert_eq!(found.camps[0].smartbomb_kills, None);
    assert_eq!(found.camps[0].interdictor_kills, None);
}

#[tokio::test]
async fn the_endpoint_serves_the_latest_result() {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs()
        .cast_signed();
    let db = seeded(now).await;
    let state = Arc::new(KillsState::new(Arc::clone(&db), 90));
    let app = http::routes(Arc::clone(&state));
    let fetch = || async {
        let response = app
            .clone()
            .oneshot(Request::get("/camps").body(Body::empty()).unwrap())
            .await
            .unwrap();
        let status = response.status();
        let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        (status, serde_json::from_slice::<Value>(&bytes).unwrap())
    };
    assert_eq!(fetch().await.0, StatusCode::SERVICE_UNAVAILABLE);

    let task = tokio::spawn(run(
        CampFinder::new(db, sde(true).await),
        Arc::clone(&state.camps),
    ));
    for _ in 0..200 {
        if (state.camps.latest()).is_some_and(|found| found.camps[0].smartbomb_kills.is_some()) {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
    }
    let (status, body) = fetch().await;
    task.abort();
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["windowSeconds"], 86_400);
    assert_eq!(body["camps"][0]["gateId"], GATE);
    assert_eq!(body["camps"][0]["smartbombKills"], 2);
}
