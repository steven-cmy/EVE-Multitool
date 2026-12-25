//! 疑似投送：判定规则用手写的击杀，端到端用内存库和假的 SDE。

use std::sync::Arc;

use axum::{
    body::Body,
    http::{Request, StatusCode},
    routing::get,
    Json, Router,
};
use eve_mod_kills::{
    camps::{Side, Types},
    db::KillsDb,
    drops::{detect, run, DropFinder, DropKill},
    http::{self, KillsState},
    model::{R2z2Entry, SystemDrops},
    time::format_iso,
};
use eve_mod_sde::{service::SdeService, store::SdeStore, upstream::SdeUpstream};
use serde_json::{json, Value};
use tower::ServiceExt;

const BLOPS: i64 = 22_430;
const DREAD: i64 = 19_720;
const CRUISER: i64 = 621;
const TOWER: i64 = 16_213;
const HOUR: i64 = 3600;

fn types() -> Types {
    Types {
        groups: [(BLOPS, 898), (DREAD, 485), (CRUISER, 26), (TOWER, 365)].into(),
        categories: [(898, 6), (485, 6), (26, 6), (365, 23)].into(),
    }
}

fn kill(ts: i64, victim_ship: i64, attackers: &[(i64, i64)]) -> DropKill {
    DropKill {
        ts,
        system: 30_000_001,
        victim_side: Some(Side::Alliance(1)),
        victim_ship,
        attackers: attackers
            .iter()
            .map(|(id, ship)| (*id, Some(Side::Alliance(2)), Some(*ship)))
            .collect(),
    }
}

fn drops(kills: &[DropKill]) -> Vec<(usize, i64)> {
    detect(kills, &types())
        .iter()
        .map(|row| (row.drops, row.last_at))
        .collect()
}

#[test]
fn black_ops_or_capitals_on_a_smaller_ship_count() {
    assert_eq!(drops(&[kill(0, CRUISER, &[(1, BLOPS)])]), [(1, 0)]);
    assert_eq!(drops(&[kill(0, CRUISER, &[(1, DREAD)])]), [(1, 0)]);
    assert_eq!(drops(&[kill(0, DREAD, &[(1, BLOPS)])]), [(1, 0)]);
    assert_eq!(drops(&[kill(0, DREAD, &[(1, DREAD)])]), []);
    assert_eq!(drops(&[kill(0, CRUISER, &[(1, CRUISER)])]), []);
    assert_eq!(drops(&[kill(0, TOWER, &[(1, DREAD)])]), [], "打建筑不算");
    let mut own = kill(0, CRUISER, &[(1, BLOPS)]);
    own.victim_side = Some(Side::Alliance(2));
    assert_eq!(drops(&[own]), [], "自己人互打不算");
}

#[test]
fn kills_close_together_are_one_drop() {
    let at = |minute: i64| kill(minute * 60, CRUISER, &[(1, BLOPS)]);
    assert_eq!(drops(&[at(0), at(10), at(20)]), [(1, 1200)]);
    assert_eq!(drops(&[at(60), at(0)]), [(2, 3600)]);
}

#[test]
fn capital_battles_do_not_count() {
    let fleet: Vec<(i64, i64)> = (0..30).map(|id| (id, DREAD)).collect();
    let mut kills: Vec<DropKill> = (0..3).map(|n| kill(n * 60, DREAD, &fleet)).collect();
    kills.push(kill(200, CRUISER, &fleet));
    assert_eq!(drops(&kills), []);
    assert_eq!(drops(&kills[1..]), [(1, 200)], "旗舰损失不够多");
}

fn entry(id: i64, ts: i64, ship: i64) -> R2z2Entry {
    serde_json::from_value(json!({
        "killmail_id": id,
        "hash": format!("hash{id}"),
        "esi": {
            "killmail_id": id,
            "killmail_time": format_iso(ts),
            "solar_system_id": 30_000_001,
            "victim": {
                "character_id": id, "corporation_id": 98_000_001, "ship_type_id": CRUISER, "damage_taken": 1,
                "items": []
            },
            "attackers": [
                {"character_id": 500, "corporation_id": 98_009_999, "ship_type_id": ship, "damage_done": 1, "final_blow": true}
            ]
        },
        "zkb": {"totalValue": 1.0, "points": 1, "npc": false, "solo": false, "awox": false, "labels": []},
        "sequence_id": id
    }))
    .unwrap()
}

async fn sde(with_types: bool) -> Arc<SdeService> {
    let record = |group: i64| get(move || async move { Json(json!({ "groupID": group })) });
    let mut router = Router::new()
        .route(
            "/tranquility/latest/",
            get(|| async {
                Json(json!({ "release": "r1", "tables": {
                    "groups": { "version": "1" }, "types": { "version": "1" }
                } }))
            }),
        )
        .route(
            "/tranquility/r1/groups.jsonl",
            get(|| async {
                "{\"groupID\":898,\"categoryID\":6}\n{\"groupID\":26,\"categoryID\":6}\n"
            }),
        );
    if with_types {
        router = router
            .route("/tranquility/r1/types/22430.json", record(898))
            .route("/tranquility/r1/types/621.json", record(26));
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
    for (id, ago, ship) in [
        (1, 200, BLOPS),
        (2, 30, BLOPS),
        (3, 5, BLOPS),
        (4, 1, CRUISER),
    ] {
        db.insert(&entry(id, now - ago * HOUR, ship)).await.unwrap();
    }
    db
}

#[tokio::test]
async fn counts_the_last_seven_days() {
    let now = 1_800_000_000;
    let mut finder = DropFinder::new(seeded(now).await, sde(true).await);
    let found = finder.find(now).await.unwrap().unwrap();
    assert_eq!(found.generated_at, now);
    assert_eq!(found.window_seconds, 7 * 86_400);
    assert_eq!(
        found.systems,
        vec![SystemDrops {
            system_id: 30_000_001,
            drops: 2,
            last_at: now - 5 * HOUR
        }]
    );
}

#[tokio::test]
async fn gives_no_result_until_every_ship_is_known() {
    let now = 1_800_000_000;
    let mut finder = DropFinder::new(seeded(now).await, sde(false).await);
    assert!(finder.find(now).await.unwrap().is_none());
}

#[tokio::test]
async fn the_endpoint_serves_the_latest_result() {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs();
    let db = seeded(i64::try_from(now).unwrap()).await;
    let state = Arc::new(KillsState::new(Arc::clone(&db), 90));
    let app = http::routes(Arc::clone(&state));
    let fetch = || async {
        let request = Request::get("/drops").body(Body::empty()).unwrap();
        let response = app.clone().oneshot(request).await.unwrap();
        let status = response.status();
        let body = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        (status, serde_json::from_slice::<Value>(&body).unwrap())
    };
    assert_eq!(fetch().await.0, StatusCode::SERVICE_UNAVAILABLE);
    let task = tokio::spawn(run(
        DropFinder::new(db, sde(true).await),
        Arc::clone(&state.drops),
    ));
    for _ in 0..200 {
        if state.drops.latest().is_some() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
    }
    let (status, body) = fetch().await;
    task.abort();
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["systems"][0]["systemId"], 30_000_001);
    assert_eq!(body["systems"][0]["drops"], 2);
}
