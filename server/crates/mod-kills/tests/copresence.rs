//! 同地点活动：概率计算对手算，端到端用内存库。

use std::sync::Arc;

use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use eve_mod_kills::{
    constellations::{parse_systems, Constellations, Unit},
    copresence::{fisher, place_probability, place_tail, time_tail},
    db::KillsDb,
    http::{self, KillsState},
    model::R2z2Entry,
    time::parse_iso,
};
use serde_json::{json, Value};
use tower::ServiceExt;

const ME: i64 = 1;
const MATE: i64 = 2;
const ALT: i64 = 3;
const HUB_ONLY: i64 = 4;
const REGULAR: i64 = 5;
const HUB: i64 = 30000142;
const HOLE: i64 = 31000001;
const HOLE2: i64 = 31000002;

fn close(a: f64, b: f64) {
    assert!((a - b).abs() <= 1e-12 * b.abs().max(1.0), "{a} != {b}");
}

#[test]
fn conditional_tails_match_hand_calculation() {
    // 概率 0.5、0.2：至少一次 1 − 0.4 = 0.6，两次都中 0.1
    close(place_tail(&[0.5, 0.2], 2), 0.1 / 0.6);
    close(place_tail(&[0.5, 0.2], 1), 1.0);
    // 10 天里对方占 3 天，我占 4 天：一天不重合 35/210，恰好 2 天 63/210，3 天 7/210
    close(time_tail(10, 3, 4, 2), 70.0 / 175.0);
    close(time_tail(10, 3, 4, 3), 7.0 / 175.0);
    close(time_tail(10, 3, 4, 1), 1.0);
    close(time_tail(10, 3, 4, 4), 0.0);
    // 天天都在的人重合多少天都不稀奇
    close(time_tail(21, 21, 17, 17), 1.0);
    // 分母为 0
    close(place_tail(&[0.0, 0.0], 2), 1.0);
    close(time_tail(10, 0, 4, 2), 1.0);
    // x = 0.05，x(1 − ln x)
    close(fisher(0.1, 0.5), 0.05 * (1.0 - 0.05_f64.ln()));
    close(fisher(1.0, 1.0), 1.0);
    close(fisher(0.0, 0.5), 0.0);
}

#[test]
fn log_domain_agrees_with_direct_enumeration() {
    let p = [0.3, 0.01, 0.7, 1.0, 0.05, 0.2];
    // 直接枚举所有成败组合
    let at_least = |k: u32| -> f64 {
        (0_u32..1 << p.len())
            .filter(|mask| mask.count_ones() >= k)
            .map(|mask| {
                p.iter()
                    .enumerate()
                    .map(|(i, p)| if mask >> i & 1 == 1 { *p } else { 1.0 - p })
                    .product::<f64>()
            })
            .sum()
    };
    for k in 2..=6 {
        close(place_tail(&p, k), at_least(k as u32) / at_least(1));
    }
    // 很小的概率也不丢精度
    let tiny = [1e-200, 1e-200];
    close(place_tail(&tiny, 2), 5e-201);
}

#[test]
fn place_probability_follows_residents_and_is_capped() {
    close(place_probability(2, 50, 1000), 0.1);
    close(place_probability(3, 500, 1000), 1.0);
    close(place_probability(1, 5, 0), 1.0);
}

/// 一封击杀：`pilots[0]` 是受害者，其余是攻击者。
fn entry(id: i64, day: i64, system: i64, pilots: &[i64]) -> Value {
    let time = format!("2026-12-{day:02}T20:{:02}:00Z", id % 60);
    let attackers: Vec<Value> = pilots[1..]
        .iter()
        .map(|pilot| json!({ "character_id": pilot, "damage_done": 1, "final_blow": false }))
        .collect();
    json!({
        "killmail_id": id,
        "hash": format!("hash{id}"),
        "esi": {
            "killmail_id": id,
            "killmail_time": time,
            "solar_system_id": system,
            "victim": { "character_id": pilots[0], "ship_type_id": 670, "damage_taken": 1 },
            "attackers": attackers
        },
        "zkb": {"totalValue": 1.0, "points": 1, "npc": false, "solo": false, "awox": false, "labels": []},
        "sequence_id": id
    })
}

async fn add(db: &KillsDb, value: Value) {
    let parsed: R2z2Entry = serde_json::from_value(value).unwrap();
    assert!(db.insert(&parsed).await.unwrap());
}

/// 3 天里：`ME` 和队友在两个冷门虫洞，小号在同样两个虫洞单独出现；`REGULAR` 和 `HUB_ONLY` 各自在热闹的贸易星系。
async fn seeded() -> KillsDb {
    let db = KillsDb::in_memory();
    let mut id = 0;
    let mut next = || {
        id += 1;
        id
    };
    for day in 1..=3 {
        add(&db, entry(next(), day, HOLE, &[900, ME, MATE])).await;
        add(&db, entry(next(), day, HOLE, &[901, ALT])).await;
        add(&db, entry(next(), day, HOLE2, &[900, ME, MATE])).await;
        add(&db, entry(next(), day, HOLE2, &[901, ALT])).await;
        add(&db, entry(next(), day, HUB, &[902, REGULAR])).await;
        add(&db, entry(next(), day, HUB, &[903, HUB_ONLY])).await;
        // 贸易星系里一大群人
        let crowd: Vec<i64> = (1000..2000).collect();
        add(&db, entry(next(), day, HUB, &crowd)).await;
        // 宇宙别处的人撑大当天总数
        let elsewhere: Vec<i64> = (3000..3200).collect();
        add(&db, entry(next(), day, 30002187, &elsewhere)).await;
    }
    db
}

fn now() -> i64 {
    parse_iso("2026-12-03T23:00:00Z").unwrap()
}

#[tokio::test]
async fn quiet_company_is_returned_and_shared_killmails_excluded() {
    let db = seeded().await;
    let found = db.copresence(ME, 90, now()).await.unwrap();
    assert_eq!(found.window_days, 3, "库里只有 3 天");
    let ids: Vec<i64> = found.results.iter().map(|r| r.character_id).collect();
    // 901 是小号那几封的受害者，出现情况和小号一样，同分按 id 排
    assert_eq!(ids, vec![ALT, 901]);
    let alt = &found.results[0];
    assert_eq!(alt.same_days, 3);
    assert_eq!(alt.systems.len(), 2);
    assert_eq!(alt.systems[0].system_id, HOLE);
    // 虫洞常客 5 人：目标、队友、小号和两个受害者
    assert_eq!(alt.systems[0].residents, 5);
    // 三天全在，同步这一项说明不了什么，全靠地点
    close(alt.time_chance, 1.0);
    assert!(alt.place_chance < 0.01);
    close(alt.chance, fisher(alt.place_chance, alt.time_chance));
    close(alt.hour_similarity, 1.0);
}

#[tokio::test]
async fn residents_of_a_busy_system_are_not_returned() {
    let db = seeded().await;
    // 同样三天全勤，但去的是热闹星系：完全可能是偶然
    let public = db.copresence(REGULAR, 90, now()).await.unwrap();
    assert!(public.candidates_tested > 1000);
    assert!(public.results.is_empty());
}

#[tokio::test]
async fn one_shared_system_on_one_day_is_not_returned() {
    let db = KillsDb::in_memory();
    let mut id = 0;
    for day in 1..=6 {
        if day <= 3 {
            id += 1;
            add(&db, entry(id, day, HOLE, &[900, ME])).await;
        }
        if day >= 3 {
            id += 1;
            add(&db, entry(id, day, HOLE, &[901, ALT])).await;
        }
        id += 1;
        let elsewhere: Vec<i64> = (3000..3200).collect();
        add(&db, entry(id, day, 30002187, &elsewhere)).await;
    }
    let now = parse_iso("2026-12-06T23:00:00Z").unwrap();
    let found = db.copresence(ME, 90, now).await.unwrap();
    // 只共用一个星系、只撞上一天：P = 1
    assert!(found.candidates_tested > 0);
    assert!(found.results.is_empty());
}

#[tokio::test]
async fn one_shared_busy_system_leaves_only_the_dates() {
    let db = KillsDb::in_memory();
    let mut id = 0;
    for day in 1..=20 {
        // 目标和小号分开上击杀，只在同样的 10 天出现在同一个热门星系
        if day % 2 == 0 {
            for pilots in [[900, ME], [901, ALT]] {
                id += 1;
                add(&db, entry(id, day, 30000142, &pilots)).await;
            }
        }
        id += 1;
        let crowd: Vec<i64> = (5000..5300).collect();
        add(&db, entry(id, day, 30000142, &crowd)).await;
    }
    let now = parse_iso("2026-12-20T23:00:00Z").unwrap();
    let found = db.copresence(ME, 90, now).await.unwrap();
    let alt = found
        .results
        .iter()
        .find(|r| r.character_id == ALT)
        .unwrap();
    assert_eq!((alt.systems.len(), alt.same_days), (1, 10));
    close(alt.place_chance, 1.0);
    close(alt.time_chance, time_tail(20, 10, 10, 10));
    close(alt.chance, fisher(1.0, alt.time_chance));
}

#[test]
fn systems_are_parsed_and_mapped_to_units() {
    let line = |system: i64, constellation: i64| {
        format!(r#"{{"_key":{system},"solarSystemID":{system},"constellationID":{constellation}}}"#)
    };
    let body = [line(2, 20), line(1, 20), line(1, 20), "坏行".to_owned()].join("\n");
    assert_eq!(parse_systems(body.as_bytes()), Some(vec![[1, 20], [2, 20]]));
    assert_eq!(parse_systems(b""), None);

    // 虫洞星系即使有星座也各自一处；没有星座信息的星系也是
    let map: Constellations = [(1, 20), (2, 20), (3, 21), (HOLE, 21), (HOLE2, 21)].into();
    assert_eq!(Unit::of(1, &map), Unit::of(2, &map));
    assert_ne!(Unit::of(1, &map), Unit::of(3, &map));
    assert_ne!(Unit::of(HOLE, &map), Unit::of(HOLE2, &map));
    assert_eq!(Unit::of(HOLE, &map), Unit::System(HOLE));
    assert_eq!(Unit::of(99, &map), Unit::System(99));
    for unit in [Unit::Constellation(20), Unit::System(HOLE)] {
        assert_eq!(Unit::from_code(unit.code()), unit);
    }
}

/// `ME` 和 `ALT` 分开上击杀，三天里都走遍 `systems`；别处有一大群人。`map` 是星系 → 星座。
async fn travelled(
    systems: &[i64],
    map: &[[i64; 2]],
    crowd: &[(i64, i64)],
) -> (eve_mod_kills::model::CopresencePilot, i64) {
    let db = KillsDb::in_memory();
    let mut id = 0;
    for day in 1..=3 {
        for &system in systems {
            for pilots in [[900, ME], [901, ALT]] {
                id += 1;
                add(&db, entry(id, day, system, &pilots)).await;
            }
        }
        // 一些星系里各有一群人
        for &(system, size) in crowd {
            id += 1;
            let people: Vec<i64> = (0..size)
                .map(|n| 10_000 + system % 1000 * 1000 + n)
                .collect();
            add(&db, entry(id, day, system, &people)).await;
        }
        id += 1;
        let elsewhere: Vec<i64> = (3000..3500).collect();
        add(&db, entry(id, day, 30002187, &elsewhere)).await;
    }
    db.set_constellations(map).await.unwrap();
    let found = db.copresence(ME, 90, now()).await.unwrap();
    assert!(found.candidates_tested > 0);
    let candidates = found.candidates_tested as i64;
    let alt = found
        .results
        .into_iter()
        .find(|r| r.character_id == ALT)
        .unwrap_or_else(|| eve_mod_kills::model::CopresencePilot {
            character_id: ALT,
            same_days: 0,
            chance: 1.0,
            place_chance: 1.0,
            time_chance: 1.0,
            hour_similarity: 0.0,
            systems: Vec::new(),
            shared_areas: Vec::new(),
        });
    (alt, candidates)
}

#[tokio::test]
async fn one_constellation_counts_once_and_separate_ones_count_each() {
    // 同一个星座里的 5 个星系：只算 1 处，什么也说明不了
    let route = [101, 102, 103, 104, 105];
    let one: Vec<[i64; 2]> = route.iter().map(|&s| [s, 20]).collect();
    let (along, _) = travelled(&route, &one, &[]).await;
    // 只有 1 处、天天都在：偶然概率为 1，不会被返回
    assert!(along.shared_areas.is_empty());
    close(along.place_chance, 1.0);

    // 三个不同星座里各一个冷门星系
    let apart = [[201, 31], [301, 32], [401, 33]];
    let (apart, _) = travelled(&[201, 301, 401], &apart, &[]).await;
    assert_eq!(apart.shared_areas.len(), 3);
    assert!(apart.chance < 0.01 * along.chance);
}

#[tokio::test]
async fn the_busy_constellation_adds_nothing_and_unit_totals_add_up() {
    // 星座 40 里还有一个热闹的星系：目标去的冷门星系和它同属一处，一处的人数是各星系的并集
    let map = [[501, 40], [502, 40], [601, 41]];
    let (alt, _) = travelled(&[501, 601], &map, &[(502, 300)]).await;
    let busy = alt.shared_areas.iter().find(|a| a.id == 40).unwrap();
    // 300 个路人 + 目标 + 小号 + 两个受害者
    assert_eq!(busy.pilots, 300 + 4);
    assert_eq!(busy.systems, vec![501]);
    let quiet = alt.shared_areas.iter().find(|a| a.id == 41).unwrap();
    assert_eq!(quiet.pilots, 4);
}

#[tokio::test]
async fn wormhole_systems_in_one_constellation_are_separate_units() {
    let map = [[HOLE, 21_000_001], [HOLE2, 21_000_001]];
    let (alt, _) = travelled(&[HOLE, HOLE2], &map, &[]).await;
    assert_eq!(alt.shared_areas.len(), 2);
    assert!(alt.shared_areas.iter().all(|a| a.kind == "system"));
}

#[tokio::test]
async fn late_kills_for_past_days_refresh_the_day_counts() {
    let db = seeded().await;
    let later = parse_iso("2030-01-01T00:00:00Z").unwrap();

    // 2030 年看：90 天窗口里没有目标的活动
    assert!(db
        .copresence(ME, 90, later)
        .await
        .unwrap()
        .results
        .is_empty());

    let before = db.copresence(ME, 3, now()).await.unwrap();
    let chance = |found: &eve_mod_kills::model::Copresence| {
        found
            .results
            .iter()
            .find(|r| r.character_id == ALT)
            .unwrap()
            .chance
    };
    // 回填 12-01 的一大批人：当天总数变大，偶然概率变小
    let late: Vec<i64> = (5000..5500).collect();
    add(&db, entry(500, 1, 30002659, &late)).await;
    let after = db.copresence(ME, 3, now()).await.unwrap();
    assert!(chance(&after) < chance(&before));
}

#[tokio::test]
async fn http_checks_days_and_sets_cache() {
    let state = Arc::new(KillsState::new(Arc::new(seeded().await), 90));
    let get = |path: &str| {
        http::routes(Arc::clone(&state)).oneshot(Request::get(path).body(Body::empty()).unwrap())
    };
    let ok = get("/copresence/1?days=90").await.unwrap();
    assert_eq!(ok.status(), StatusCode::OK);
    assert_eq!(ok.headers()["cache-control"], "public, max-age=300");
    for bad in [
        "/copresence/1?days=0",
        "/copresence/1?days=91",
        "/copresence/0",
    ] {
        assert_eq!(get(bad).await.unwrap().status(), StatusCode::BAD_REQUEST);
    }
}
