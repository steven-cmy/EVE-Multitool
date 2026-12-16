use std::io::Write;
use std::sync::Arc;

use axum::{extract::State, routing::get, Json, Router};
use eve_mod_kills::archive::{parse_archive, run_round, ArchiveClient};
use eve_mod_kills::db::KillsDb;
use serde_json::{json, Value};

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

struct Fake {
    files: Vec<(String, Vec<u8>)>,
    totals: Value,
}

async fn spawn(fake: Fake) -> String {
    let fake = Arc::new(fake);
    let year = fake
        .files
        .first()
        .map(|(day, _)| day[..4].to_owned())
        .unwrap_or_default();
    let index = {
        let files: Vec<Value> = fake
            .files
            .iter()
            .map(|(day, bytes)| json!({ "name": format!("killmails-{day}.tar.bz2"), "size": bytes.len() }))
            .collect();
        json!({ "path": "killmails", "files": files })
    };
    let mut app = Router::new()
        .route(
            "/killmails/totals.json",
            get({
                let totals = fake.totals.clone();
                move || async move { Json(totals) }
            }),
        )
        .route(
            &format!("/killmails/{year}/index.json"),
            get({
                let index = index.clone();
                move || async move { Json(index) }
            }),
        );
    for (day, _) in &fake.files {
        let day = day.clone();
        let state = Arc::clone(&fake);
        app = app.route(
            &format!("/killmails/{}/killmails-{day}.tar.bz2", &day[..4]),
            get(move |State(()): State<()>| {
                let bytes = state
                    .files
                    .iter()
                    .find(|(d, _)| *d == day)
                    .unwrap()
                    .1
                    .clone();
                async move { bytes }
            }),
        );
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app.with_state(())).await.unwrap() });
    base
}

#[test]
fn parses_a_tar_bz2_archive() {
    let bytes = make_archive(&[
        kill_json(1, "2026-12-07T10:00:00Z"),
        kill_json(2, "2026-12-07T11:00:00Z"),
    ]);
    let kills = parse_archive(&bytes).unwrap();
    assert_eq!(
        kills.iter().map(|k| k.killmail_id).collect::<Vec<_>>(),
        [1, 2]
    );
    assert_eq!(kills[0].esi.victim.ship_type_id, 587);
    assert_eq!(kills[0].esi.attackers.len(), 1);
}

#[tokio::test]
async fn backfill_ingests_days_without_zkb_and_extends_coverage() {
    let day7 = make_archive(&[
        kill_json(10, "2026-12-07T10:00:00Z"),
        kill_json(11, "2026-12-07T23:59:00Z"),
    ]);
    let day6 = make_archive(&[kill_json(9, "2026-12-06T01:00:00Z")]);
    let base = spawn(Fake {
        files: vec![("2026-12-07".into(), day7), ("2026-12-06".into(), day6)],
        totals: json!({ "20261207": 2, "20261206": 1 }),
    })
    .await;
    let client = ArchiveClient::new(&base, "eve-multitool-test");
    let db = KillsDb::in_memory();
    // 实时采集从 12-07 中午开始
    db.ensure_coverage(1_796_644_800).await.unwrap(); // 2026-12-07T12:00:00Z
    let before = db.status(90).await.unwrap();
    assert_eq!(before.coverage_from, 1_796_644_800);

    let today = 1_796_860_800; // 2026-12-10T00:00:00Z
    run_round(&client, &db, 5, today).await;

    let status = db.status(90).await.unwrap();
    assert_eq!(status.kill_count, 3);
    assert_eq!(status.archive_days, 2);
    // 12-07 和 12-06 都完整，覆盖起点前移到 12-06 的 0 点
    assert_eq!(status.coverage_from, 1_796_515_200, "2026-12-06T00:00:00Z");

    let kill = db.get(10).await.unwrap().unwrap();
    assert!(kill.zkb.is_none(), "archive kills carry no zKill data");
    assert_eq!(kill.attackers.len(), 1);
    assert_eq!(kill.victim.ship_type_id, 587);

    // 再跑一轮：已经完整的天不会再下载（库里的数量不变）
    run_round(&client, &db, 5, today).await;
    assert_eq!(db.status(90).await.unwrap().kill_count, 3);
}

#[tokio::test]
async fn a_day_with_fewer_kills_than_announced_does_not_extend_coverage() {
    let day7 = make_archive(&[kill_json(10, "2026-12-07T10:00:00Z")]);
    let base = spawn(Fake {
        files: vec![("2026-12-07".into(), day7)],
        totals: json!({ "20261207": 5 }),
    })
    .await;
    let client = ArchiveClient::new(&base, "eve-multitool-test");
    let db = KillsDb::in_memory();
    db.ensure_coverage(1_796_644_800).await.unwrap();
    run_round(&client, &db, 3, 1_796_860_800).await;
    let status = db.status(90).await.unwrap();
    assert_eq!(status.kill_count, 1);
    assert_eq!(status.archive_days, 0);
    assert_eq!(
        status.coverage_from, 1_796_644_800,
        "an incomplete day must not move the start"
    );
}

#[tokio::test]
async fn archive_kills_do_not_overwrite_live_ones() {
    use eve_mod_kills::model::R2z2Entry;
    let db = KillsDb::in_memory();
    let live: R2z2Entry = serde_json::from_value(json!({
        "killmail_id": 10, "hash": "abc",
        "esi": kill_json(10, "2026-12-07T10:00:00Z"),
        "zkb": { "totalValue": 123.0, "points": 5, "npc": false, "solo": false, "awox": false, "labels": ["pvp"] },
        "sequence_id": 1
    }))
    .unwrap();
    assert!(db.insert(&live).await.unwrap());
    let archive = parse_archive(&make_archive(&[kill_json(10, "2026-12-07T10:00:00Z")])).unwrap();
    assert_eq!(db.insert_archive(&archive).await.unwrap(), 0);
    let kill = db.get(10).await.unwrap().unwrap();
    assert!((kill.zkb.unwrap().total_value - 123.0).abs() < f64::EPSILON);
    assert_eq!(kill.attackers.len(), 1);
}

#[tokio::test]
async fn a_big_day_is_written_in_small_transactions_and_rewriting_is_harmless() {
    let json: Vec<_> = (1..=1203)
        .map(|id| kill_json(id, "2026-12-07T10:00:00Z"))
        .collect();
    let bytes = make_archive(&json);
    let kills = parse_archive(&bytes).unwrap();
    let db = KillsDb::in_memory();
    assert_eq!(db.insert_archive(&kills).await.unwrap(), 1203);
    // 重启后重来：已经写过的不重复，也不报错
    assert_eq!(db.insert_archive(&kills).await.unwrap(), 0);
}

#[tokio::test]
async fn a_round_reports_when_yesterdays_archive_is_not_published_yet() {
    let day7 = make_archive(&[kill_json(10, "2026-12-07T10:00:00Z")]);
    let base = spawn(Fake {
        files: vec![("2026-12-07".into(), day7)],
        totals: json!({ "20261207": 1 }),
    })
    .await;
    let client = ArchiveClient::new(&base, "eve-multitool-test");
    let db = KillsDb::in_memory();
    // 今天是 12-08：昨天 12-07 已发布，不需要重试
    assert!(!run_round(&client, &db, 3, 1_796_688_000).await);
    // 今天是 12-10：昨天 12-09 没有归档，要稍后重试
    assert!(run_round(&client, &db, 3, 1_796_860_800).await);
}

#[tokio::test]
async fn a_day_marked_for_rewriting_is_downloaded_again_even_though_it_is_complete() {
    let day7 = make_archive(&[kill_json(10, "2026-12-07T10:00:00Z")]);
    let base = spawn(Fake {
        files: vec![("2026-12-07".into(), day7)],
        totals: json!({ "20261207": 1 }),
    })
    .await;
    let client = ArchiveClient::new(&base, "eve-multitool-test");
    let db = KillsDb::in_memory();
    run_round(&client, &db, 3, 1_796_688_000).await;
    assert!(db.rebuild_days().await.unwrap().is_empty());
    db.record_day("2026-12-07", -1, false, 1).await.unwrap();
    // 回填范围只有 1 天，也要重下这一天
    run_round(&client, &db, 1, 1_796_860_800).await;
    assert!(db.rebuild_days().await.unwrap().is_empty());
    assert!(!db.raw_rebuild_pending().await.unwrap());
    assert!(db.day_record("2026-12-07").await.unwrap().unwrap().complete);
}
