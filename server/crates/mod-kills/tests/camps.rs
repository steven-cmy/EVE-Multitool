//! 堵门识别：热度规则用手写的击杀，端到端用内存库和假的 SDE。

use std::sync::Arc;

use axum::{
    body::Body,
    http::{Request, StatusCode},
    routing::get,
    Json, Router,
};
use eve_mod_kills::{
    camps::{
        detect, run, side, CampAttacker, CampFinder, GateKill, Gates, Past, Side, Spot, Types,
    },
    db::KillsDb,
    http::{self, KillsState},
    model::{CampHeat, CampKind, CampShips, R2z2Entry},
    time::{format_iso, parse_iso},
};
use eve_mod_sde::{service::SdeService, store::SdeStore, upstream::SdeUpstream};
use serde_json::{json, Value};
use tower::ServiceExt;

const GATE: i64 = 50_000_001;
const MINUTE: i64 = 60;
const CRUISER: i64 = 621;
const BUBBLE: i64 = 12200;
const INTERDICTOR: i64 = 22456;
const DAY: i64 = 86_400;

fn types() -> Types {
    Types {
        groups: [(CRUISER, 26), (BUBBLE, 361), (INTERDICTOR, 541)].into(),
        categories: [(26, 6), (361, 22), (541, 6)].into(),
    }
}

/// `minute` 分时的结果。
fn at(minute: i64, kills: Vec<GateKill>) -> Vec<Spot> {
    detect(
        kills,
        &Past::default(),
        &[].into(),
        &types(),
        minute * MINUTE,
    )
}

/// 受害者 `victim`（自成一个联盟）在 `minute` 分被 `attackers` 打掉。
fn kill(minute: i64, victim: i64, attackers: &[i64]) -> GateKill {
    GateKill {
        id: minute * 1000 + victim,
        ts: minute * MINUTE,
        gate: GATE,
        distance: 10_000.0,
        victim: Some(victim),
        victim_side: Some(Side::Alliance(victim)),
        victim_ship: CRUISER,
        attackers: attackers
            .iter()
            .map(|character| CampAttacker {
                character: *character,
                side: Some(Side::Alliance(9_000)),
                ship: Some(CRUISER),
                weapon: Some(2929),
                damage: 100,
            })
            .collect(),
        objects: Vec::new(),
    }
}

#[test]
fn a_single_kill_heats_the_gate_and_fades() {
    let spots = at(1, vec![kill(0, 1, &[100])]);
    assert_eq!(spots.len(), 1);
    assert_eq!(spots[0].heat(), CampHeat::Low);
    let heat = |minute| at(minute, vec![kill(0, 1, &[100])])[0].heat();
    assert_eq!(heat(10), CampHeat::Low);
    assert_eq!(heat(60), CampHeat::Faint);
    assert!(at(24 * 60 + 1, vec![kill(0, 1, &[100])]).is_empty());
    assert!(at(-1, vec![kill(0, 1, &[100])]).is_empty(), "还没发生");
}

#[test]
fn pilots_known_at_this_gate_are_hotter() {
    let spot = |past: &Past| {
        let kills = vec![kill(20 * 24 * 60, 1, &[100, 101])];
        let now = 20 * DAY + 5 * MINUTE;
        detect(kills, past, &[].into(), &types(), now).remove(0)
    };
    let known = |gate, pilot, days: std::ops::Range<i64>| Past {
        days: [((gate, pilot), days.collect())].into(),
        ..Past::default()
    };
    let stranger = spot(&Past::default());
    assert_eq!((stranger.heat(), stranger.regulars), (CampHeat::Low, false));
    let regular = spot(&known(GATE, 101, 10..15));
    assert_eq!((regular.heat(), regular.regulars), (CampHeat::High, true));
    let same = |past| (spot(&past).chance - stranger.chance).abs() < 1e-9;
    assert!(same(known(GATE + 1, 101, 10..15)), "别的门上的记录不算");
    assert!(same(known(GATE, 102, 10..15)), "别人的记录不算");
    assert!(same(known(GATE, 101, 0..5)), "两周以前的不算");
}

#[test]
fn an_often_camped_gate_is_only_noted() {
    let past = Past {
        busy: [(GATE, 0.3)].into(),
        ..Past::default()
    };
    let kills = vec![kill(0, 1, &[100])];
    let spot = &detect(kills.clone(), &past, &[].into(), &types(), 5 * MINUTE)[0];
    assert!(spot.often);
    assert!((spot.chance - at(5, kills)[0].chance).abs() < 1e-9);
}

#[test]
fn more_kills_by_the_same_pilots_are_hotter() {
    let chance = |kills| at(5, kills)[0].chance;
    let one = chance(vec![kill(0, 1, &[100])]);
    let pod = chance(vec![kill(0, 1, &[100]), kill(1, 1, &[100])]);
    assert!((one - pod).abs() < 1e-9, "船和太空舱算一次");
    let same = chance(vec![kill(0, 1, &[100, 101]), kill(1, 2, &[101, 102])]);
    let others = chance(vec![kill(0, 1, &[100]), kill(1, 2, &[200])]);
    assert!(same > one && others > one);
    let run: Vec<GateKill> = (0..6).map(|n| kill(n - 1, n + 1, &[100])).collect();
    assert_eq!(at(5, run)[0].heat(), CampHeat::High, "没来过的人连着杀也热");
    let mut elsewhere = kill(1, 2, &[100]);
    elsewhere.gate = GATE + 1;
    assert_eq!(at(5, vec![kill(0, 1, &[100]), elsewhere]).len(), 2);
}

#[test]
fn an_anchored_bubble_counts_until_it_is_destroyed() {
    let mut caught = kill(0, 1, &[100]);
    caught.objects = vec![BUBBLE];
    let plain = at(5, vec![kill(0, 1, &[100])]).remove(0);
    let bubble = at(5, vec![caught.clone()]).remove(0);
    assert!(bubble.anchored_bubble && !plain.anchored_bubble);
    assert!(bubble.chance > plain.chance);
    let mut destroyed = kill(3, 0, &[300]);
    destroyed.victim = None;
    destroyed.victim_ship = BUBBLE;
    let gone = at(5, vec![caught, destroyed]);
    assert_eq!(gone.len(), 1, "打掉泡泡不算堵门");
    assert!(!gone[0].anchored_bubble);
    assert!((gone[0].chance - plain.chance).abs() < 1e-9);
}

#[test]
fn bubbles_reach_farther_from_the_gate() {
    let far = |distance: f64, bubble: bool| {
        let mut far = kill(0, 1, &[100]);
        far.distance = distance;
        if bubble {
            far.objects = vec![BUBBLE];
        }
        at(5, vec![far]).len()
    };
    assert_eq!((far(400_000.0, false), far(400_000.0, true)), (0, 1));
    assert_eq!(far(510_000.0, true), 0);
}

#[test]
fn interdictors_matter_in_low_security_space() {
    let mut caught = kill(0, 1, &[100]);
    caught.attackers[0].ship = Some(INTERDICTOR);
    let spot = |low_sec: &[i64]| {
        let low_sec = low_sec.iter().copied().collect();
        let kills = vec![caught.clone()];
        detect(kills, &Past::default(), &low_sec, &types(), 5 * MINUTE).remove(0)
    };
    let (null, low) = (spot(&[]), spot(&[GATE]));
    assert!(null.bubble_ships && low.bubble_ships);
    assert!((null.chance - at(5, vec![kill(0, 1, &[100])])[0].chance).abs() < 1e-9);
    assert_eq!((null.heat(), low.heat()), (CampHeat::Low, CampHeat::Medium));
}

#[test]
fn only_ships_killed_by_other_players_count() {
    let mut own = kill(0, 1, &[100]);
    own.victim_side = Some(Side::Alliance(9_000));
    let mut bubble = kill(0, 1, &[100]);
    bubble.victim_ship = BUBBLE;
    assert!(at(5, vec![own, bubble, kill(0, 2, &[])]).is_empty());
}

#[test]
fn fleet_battles_are_listed_apart() {
    let blob: Vec<i64> = (100..140).collect();
    let mut kills: Vec<GateKill> = (0..6).map(|n| kill(n, n + 1, &blob)).collect();
    kills.push(kill(60, 50, &[7]));
    let spots = at(61, kills.clone());
    assert_eq!(spots.len(), 2);
    let battle = spots.iter().find(|spot| spot.fleet).unwrap();
    let camp = spots.iter().find(|spot| !spot.fleet).unwrap();
    assert_eq!((battle.kills.len(), camp.kills.len()), (6, 1));
    // 刚打完很热，过几个小时就不热了
    kills.truncate(6);
    assert_eq!(at(6, kills.clone())[0].heat(), CampHeat::High);
    assert_eq!(at(600, kills.clone())[0].heat(), CampHeat::Faint);
    // 人多但只杀了几个：不是舰队战
    kills.truncate(4);
    assert!(!at(6, kills)[0].fleet);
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
    let near = |x: f64| gates.near(30001, [x, 0.0, 0.0]).map(|(gate, _)| gate.id);
    assert_eq!(near(1_000_020_000.0), Some(50_000_001));
    assert_eq!(near(1_000_300_000.0), Some(50_000_003));
    assert_eq!(near(999_600_000.0), Some(GATE), "400 km 外，泡泡还够得着");
    assert_eq!(near(999_400_000.0), None, "600 km 外");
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
                    "groups": { "version": "1" }, "mapStargates": { "version": "1" }, "types": { "version": "1" },
                    "mapSolarSystems": { "version": "1" }
                } }))
            }),
        )
        .route(
            "/tranquility/r1/mapStargates.jsonl",
            get(|| async { STARGATES }),
        )
        .route(
            "/tranquility/r1/mapSolarSystems.jsonl",
            get(|| async { "{\"solarSystemID\":30001,\"securityStatus\":0.3}\n" }),
        )
        .route(
            "/tranquility/r1/groups.jsonl",
            get(|| async {
                [(27, 6), (541, 6), (72, 7)].map(|(id, category)| {
                    format!("{{\"groupID\":{id},\"categoryID\":{category}}}\n")
                }).concat()
            }),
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
    assert_eq!(first.camps[0].kinds, vec![CampKind::Normal], "武器还没查");
    assert!(first.camps[0].ships.is_empty());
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
    assert_eq!(camp.kinds, vec![CampKind::Smartbomb]);
    assert_eq!(camp.heat, CampHeat::High, "同一人连着杀，又是低安的拦截舰");
    assert_eq!(camp.kills, 4);
    assert_eq!(camp.attackers, 1, "NPC 不算人");
    assert_eq!(
        camp.ships,
        vec![CampShips {
            group_id: 27,
            pilots: 1
        }],
        "取最近开的船"
    );
    assert_eq!(camp.last_at, now - 5 * MINUTE);
    assert_eq!(camp.kill_ids, vec![4, 3, 2, 1]);

    let later = finder.find(now + 24 * 60 * MINUTE).await.unwrap().unwrap();
    assert!(later.camps.is_empty(), "过了 24 小时就不再列出");
}

#[tokio::test]
async fn the_past_two_weeks_are_read() {
    let now = 1_800_000_000;
    let db = seeded(now).await;
    for day in 2..14 {
        for hour in 0..4 {
            let id = 1000 + day * 10 + hour;
            let ts = now - day * 24 * 60 * MINUTE - hour * 60 * MINUTE;
            db.insert(&entry(id, ts, id, 9001, 9003)).await.unwrap();
        }
    }
    let mut finder = CampFinder::new(db, sde(true).await);
    let found = finder.find(now).await.unwrap().unwrap();
    assert_eq!(found.camps[0].heat, CampHeat::High);
    assert!(found.camps[0].regulars && found.camps[0].often);
    assert_eq!(found.camps[0].kills, 4, "以前的击杀不计入次数");
}

#[tokio::test]
async fn unknown_types_leave_the_kind_out() {
    let now = parse_iso("2026-12-10T12:00:00Z").unwrap();
    let mut finder = CampFinder::new(seeded(now).await, sde(false).await);
    finder.find(now).await.unwrap();
    assert!(!finder.learn().await);
    let found = finder.find(now).await.unwrap().unwrap();
    assert_eq!(found.camps[0].kills, 4);
    assert_eq!(found.camps[0].kinds, vec![CampKind::Normal]);
    assert!(found.camps[0].ships.is_empty());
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
        if (state.camps.latest()).is_some_and(|found| !found.camps[0].ships.is_empty()) {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
    }
    let (status, body) = fetch().await;
    task.abort();
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["windowSeconds"], 86_400);
    assert_eq!(body["camps"][0]["gateId"], GATE);
    assert_eq!(body["camps"][0]["kinds"], json!(["smartbomb"]));
    assert_eq!(body["camps"][0]["heat"], "high");
    assert_eq!(body["camps"][0]["bubbleShips"], true);
}
