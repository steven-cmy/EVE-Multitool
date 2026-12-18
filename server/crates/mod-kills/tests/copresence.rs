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
fn place_probability_follows_the_share_and_the_candidates_own_reach() {
    close(place_probability(0.1, 2, 2.0), 0.1);
    // 自己去过的地方多的人，偶然去到某处的可能更大
    close(place_probability(0.1, 4, 2.0), 0.2);
    close(place_probability(0.9, 4, 2.0), 1.0);
    close(place_probability(0.0, 4, 2.0), 0.0);
    close(place_probability(0.5, 1, 0.0), 1.0);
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
async fn shared_killmail_partners_are_not_candidates() {
    let db = seeded().await;
    let found = db.copresence(ME, 90, now()).await.unwrap();
    assert_eq!(found.window_days, 3, "库里只有 3 天");
    // 虫洞里只有小号和那几封的受害者（队友和 900 上过同一封击杀，不算候选）；
    // 两人做的事一模一样，在候选人群里不显眼
    assert_eq!(found.candidates_tested, 2);
    assert!(found.results.is_empty());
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

/// 一个人在一个星系出现一次：只有受害者，没有攻击者，所以谁也没有和谁同过一封击杀。
async fn world(visits: &[(i64, i64, i64)]) -> KillsDb {
    let db = KillsDb::in_memory();
    for (index, &(pilot, day, system)) in visits.iter().enumerate() {
        add(&db, entry(index as i64 + 1, day, system, &[pilot])).await;
    }
    // 每个星系各自一个星座
    let mut systems: Vec<i64> = visits.iter().map(|v| v.2).collect();
    systems.sort_unstable();
    systems.dedup();
    let map: Vec<[i64; 2]> = systems.iter().map(|&s| [s, s - 10_000_000]).collect();
    db.set_constellations(&map).await.unwrap();
    db
}

const S0: i64 = 30_000_001;
const POPULAR: i64 = 30_000_002;
const ELSEWHERE: i64 = 30_002_187;

fn ids(found: &eve_mod_kills::model::Copresence) -> Vec<i64> {
    found.results.iter().map(|r| r.character_id).collect()
}

#[tokio::test]
async fn a_place_most_candidates_visit_adds_nothing() {
    // 50 个候选人都去了 S0，其中 45 个也去了热门的 POPULAR；小号和目标一样两处都去
    let mut visits = vec![
        (ME, 1, S0),
        (ME, 2, POPULAR),
        (ALT, 1, S0),
        (ALT, 2, POPULAR),
    ];
    for filler in 100..150 {
        visits.push((filler, 1, S0));
        if filler < 145 {
            visits.push((filler, 2, POPULAR));
        }
    }
    let db = world(&visits).await;
    let now = parse_iso("2026-12-02T23:00:00Z").unwrap();
    let found = db.copresence(ME, 90, now).await.unwrap();
    assert_eq!(found.candidates_tested, 51);
    // 人人都去的两处：偶然概率接近 1，不会被返回
    assert!(!ids(&found).contains(&ALT));
}

#[tokio::test]
async fn places_few_candidates_visit_count_and_the_baseline_is_reported() {
    // 同样 51 个候选人，但 3 个冷门地方只有小号和另一个人去过（2%）
    let quiet = [30_000_011, 30_000_012, 30_000_013];
    let mut visits = vec![(ME, 1, S0), (ALT, 1, S0)];
    for (day, &system) in (3..).zip(&quiet) {
        visits.extend([(ME, day, system), (ALT, day, system), (100, day, system)]);
    }
    for filler in 100..150 {
        visits.push((filler, 1, S0));
    }
    let db = world(&visits).await;
    let now = parse_iso("2026-12-05T23:00:00Z").unwrap();
    let found = db.copresence(ME, 90, now).await.unwrap();
    assert_eq!(found.candidates_tested, 51);
    let alt = found
        .results
        .iter()
        .find(|r| r.character_id == ALT)
        .expect("returned");
    assert!(alt.place_chance < 0.01);
    assert_eq!(alt.baseline.len(), 4);
    // 冷门地方：别的 50 个候选人里只有 1 个去过；S0 人人都去
    let shares: Vec<f64> = alt.baseline.iter().map(|b| b.share).collect();
    close(shares[0], 1.0 / 50.0);
    close(shares[2], 1.0 / 50.0);
    close(shares[3], 1.0);
}

#[tokio::test]
async fn leaving_one_out_matters_when_there_are_few_candidates() {
    // 两个候选人：小号去了 S0 和一个只有他去过的地方，另一个人只去了 S0
    let lonely = 30_000_021;
    let visits = [
        (ME, 1, S0),
        (ME, 2, lonely),
        (ALT, 1, S0),
        (ALT, 2, lonely),
        (100, 1, S0),
    ];
    let db = world(&visits).await;
    let now = parse_iso("2026-12-02T23:00:00Z").unwrap();
    let found = db.copresence(ME, 90, now).await.unwrap();
    assert_eq!(found.candidates_tested, 2);
    let alt = found
        .results
        .iter()
        .find(|r| r.character_id == ALT)
        .expect("returned");
    let share = |unit: i64| {
        alt.baseline
            .iter()
            .find(|b| b.unit_id == unit)
            .unwrap()
            .share
    };
    // 不算他自己，没有别人去过那里：0，而不是 1/2
    close(share(lonely - 10_000_000), 0.0);
    close(share(S0 - 10_000_000), 1.0);
}

#[tokio::test]
async fn a_single_candidate_has_no_baseline() {
    // 只有小号一个候选人，另有其他人撑大窗口里的天数
    let mut visits = vec![];
    for day in 1..=4 {
        for system in [S0, POPULAR] {
            visits.extend([(ME, day, system), (ALT, day, system)]);
        }
    }
    for day in 1..=10 {
        visits.push((3000 + day, day, ELSEWHERE));
    }
    let db = world(&visits).await;
    let now = parse_iso("2026-12-10T23:00:00Z").unwrap();
    let found = db.copresence(ME, 90, now).await.unwrap();
    assert_eq!(found.candidates_tested, 1);
    let alt = &found.results[0];
    assert_eq!(alt.character_id, ALT);
    close(alt.place_chance, 1.0);
    assert!(alt.time_chance < 0.01);
}

/// 目标和小号在 S0 同一天出现，之后各自去了每个冷门星系（候选人里只有另一个人也去过）；
/// 另有 50 个人只去了 S0。`map` 给出星系 → 星座，缺省时每个星系各自一个星座。
async fn quiet_world(quiet: &[i64], map: Option<&[[i64; 2]]>) -> (KillsDb, i64) {
    let mut visits = vec![(ME, 1, S0), (ALT, 1, S0)];
    for (day, &system) in (3..).zip(quiet) {
        visits.extend([(ME, day, system), (ALT, day, system), (100, day, system)]);
    }
    for filler in 100..150 {
        visits.push((filler, 1, S0));
    }
    let db = world(&visits).await;
    if let Some(map) = map {
        db.set_constellations(map).await.unwrap();
    }
    let now = parse_iso(&format!("2026-12-{:02}T23:00:00Z", quiet.len() + 2)).unwrap();
    (db, now)
}

async fn alt_in(db: &KillsDb, now: i64) -> Option<eve_mod_kills::model::CopresencePilot> {
    let found = db.copresence(ME, 90, now).await.unwrap();
    found.results.into_iter().find(|r| r.character_id == ALT)
}

#[tokio::test]
async fn one_constellation_counts_once_and_separate_ones_count_each() {
    let quiet = [30_000_101, 30_000_102, 30_000_103, 30_000_104, 30_000_105];
    // 5 个冷门星系各属不同星座：6 处共同的地方，偶然概率很小
    let (db, now) = quiet_world(&quiet, None).await;
    let apart = alt_in(&db, now).await.expect("returned");
    assert_eq!(apart.shared_areas.len(), 6);
    assert_eq!(apart.systems.len(), 6);
    // 一处的人数是处内所有星系出现过的不同角色：冷门的是目标、小号和另一个人
    let quiet_area = apart
        .shared_areas
        .iter()
        .find(|a| a.id == quiet[0] - 10_000_000)
        .unwrap();
    assert_eq!(quiet_area.pilots, 3);
    let hub = apart
        .shared_areas
        .iter()
        .find(|a| a.id == S0 - 10_000_000)
        .unwrap();
    assert_eq!(hub.pilots, 52);

    // 同样的 5 个星系都在同一个星座里：只算 1 处，共 2 处，概率大得多
    let one: Vec<[i64; 2]> = quiet
        .iter()
        .map(|&s| [s, 20_000_001])
        .chain([[S0, 20_000_002]])
        .collect();
    let (db, now) = quiet_world(&quiet, Some(&one)).await;
    let together = alt_in(&db, now).await;
    assert!(together.is_none_or(|t| t.place_chance > 100.0 * apart.place_chance));
    let found = db.copresence(ME, 90, now).await.unwrap();
    assert_eq!(found.candidates_tested, 51);
}

#[tokio::test]
async fn wormhole_systems_in_one_constellation_are_separate_units() {
    let holes = [31_000_101, 31_000_102, 31_000_103, 31_000_104];
    let map: Vec<[i64; 2]> = holes
        .iter()
        .map(|&s| [s, 21_000_001])
        .chain([[S0, 20_000_002]])
        .collect();
    let (db, now) = quiet_world(&holes, Some(&map)).await;
    let alt = alt_in(&db, now).await.expect("returned");
    assert_eq!(alt.shared_areas.len(), 5);
    assert_eq!(
        alt.shared_areas
            .iter()
            .filter(|a| a.kind == "system")
            .count(),
        4
    );
}

#[tokio::test]
async fn late_kills_for_past_days_refresh_the_places_a_candidate_has_been() {
    let quiet = [30_000_011, 30_000_012, 30_000_013];
    let (db, now) = quiet_world(&quiet, None).await;
    let before = alt_in(&db, now).await.expect("returned");

    // 回填 12-01 的几封击杀：小号那天还去过别的星系，去过的地方多了，偶然撞上的可能更大
    for (index, system) in (30_000_201..30_000_204).enumerate() {
        add(&db, entry(9000 + index as i64, 1, system, &[ALT])).await;
    }
    let after = alt_in(&db, now).await.expect("still returned");
    assert!(after.place_chance > before.place_chance);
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
