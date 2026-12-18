//! 联盟进出：三种日期来源的优先级、后台队列，ESI 用本地假服务。

use std::sync::Arc;

use axum::{
    body::Body,
    extract::Path,
    http::{Request, StatusCode},
    routing::get,
    Json, Router,
};
use eve_mod_esi::client::UpstreamClient;
use eve_mod_kills::{
    db::KillsDb,
    intel::{self, changes, save_snapshot, step, store_history, HistoryRecord, IntelState, Step},
    model::R2z2Entry,
    time::parse_iso,
};
use serde_json::{json, Value};
use tower::ServiceExt;

const ALLIANCE: i64 = 99;

fn at(day: u32) -> i64 {
    parse_iso(&format!("2026-12-{day:02}T12:00:00Z")).unwrap()
}

fn record(record_id: i64, day: u32, alliance_id: Option<i64>) -> HistoryRecord {
    HistoryRecord {
        record_id,
        start_date: format!("2026-12-{day:02}T00:00:00Z"),
        alliance_id,
    }
}

/// 军团 `corp` 以本联盟身份上了一封击杀。
async fn sighted(db: &KillsDb, id: i64, day: u32, corp: i64) {
    let entry: R2z2Entry = serde_json::from_value(json!({
        "killmail_id": id,
        "hash": "h",
        "esi": {
            "killmail_id": id,
            "killmail_time": format!("2026-12-{day:02}T20:00:00Z"),
            "solar_system_id": 30000142,
            "victim": { "character_id": 1, "ship_type_id": 670, "damage_taken": 1 },
            "attackers": [{ "character_id": 2, "corporation_id": corp, "alliance_id": ALLIANCE, "damage_done": 1, "final_blow": true }]
        },
        "zkb": {"totalValue": 1.0, "points": 1, "npc": false, "solo": false, "awox": false, "labels": []},
        "sequence_id": id
    }))
    .unwrap();
    db.insert(&entry).await.unwrap();
}

fn dates(list: &[intel::AllianceChange]) -> Vec<(i64, &str, &str)> {
    list.iter()
        .map(|c| (c.corporation_id, c.date.as_str(), c.source.as_str()))
        .collect()
}

#[tokio::test]
async fn esi_beats_snapshot_which_beats_kills() {
    let db = KillsDb::in_memory();
    // 10 和 11 是后来出现在名单里的，12 一直在名单里，13 离开了
    save_snapshot(&db, ALLIANCE, &[12, 13], at(1))
        .await
        .unwrap();
    save_snapshot(&db, ALLIANCE, &[10, 11, 12], at(5))
        .await
        .unwrap();
    for (id, corp) in [(1, 10), (2, 11), (3, 12), (4, 13)] {
        sighted(&db, id, 8, corp).await;
    }
    store_history(
        &db,
        10,
        &[record(1, 1, Some(8)), record(2, 3, Some(ALLIANCE))],
        at(5),
    )
    .await
    .unwrap();

    let found = changes(&db, ALLIANCE, at(9)).await.unwrap();
    assert_eq!(
        dates(&found.joined),
        vec![
            (12, "2026-12-08", "kills"),
            (11, "2026-12-05", "snapshot"),
            (10, "2026-12-03", "esi"),
        ]
    );
    assert_eq!(found.joined[2].other_alliance_id, Some(8));
    assert_eq!(dates(&found.left), vec![(13, "2026-12-05", "snapshot")]);
    assert_eq!((found.pending, found.total), (3, 4));

    // 记录到了以后换成 ESI 的日期
    store_history(
        &db,
        13,
        &[record(1, 1, Some(ALLIANCE)), record(2, 4, Some(7))],
        at(9),
    )
    .await
    .unwrap();
    let found = changes(&db, ALLIANCE, at(9)).await.unwrap();
    assert_eq!(dates(&found.left), vec![(13, "2026-12-04", "esi")]);
    assert_eq!(found.left[0].other_alliance_id, Some(7));
    assert_eq!(found.pending, 2);
}

async fn fake_esi() -> String {
    let app = Router::new()
        .route(
            "/alliances/{id}/corporations/",
            get(|Path(id): Path<i64>| async move {
                if id == ALLIANCE {
                    Ok(Json(vec![10, 11]))
                } else {
                    Err(StatusCode::NOT_FOUND)
                }
            }),
        )
        .route(
            "/corporations/{id}/alliancehistory/",
            get(|Path(id): Path<i64>| async move {
                Json(json!([{ "record_id": id, "start_date": "2026-11-20T00:00:00Z", "alliance_id": ALLIANCE }]))
            }),
        );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    format!("http://{address}")
}

#[tokio::test]
async fn first_open_queues_and_the_background_fills_in() {
    let client = UpstreamClient::new(&fake_esi().await, "2026-11-19", "test");
    let state = Arc::new(IntelState::new(Arc::new(KillsDb::in_memory()), client));
    let call = |path: &'static str| {
        let routes = intel::routes(Arc::clone(&state));
        async move {
            let response = routes
                .oneshot(Request::get(path).body(Body::empty()).unwrap())
                .await
                .unwrap();
            let status = response.status();
            let body = axum::body::to_bytes(response.into_body(), usize::MAX)
                .await
                .unwrap();
            (status, serde_json::from_slice::<Value>(&body).unwrap())
        }
    };
    assert_eq!(call("/alliance/5/changes").await.0, StatusCode::NOT_FOUND);
    let (status, first) = call("/alliance/99/changes").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!((&first["pending"], &first["total"]), (&json!(2), &json!(2)));

    let now = parse_iso("2030-01-01T00:00:00Z").unwrap();
    // 到了新的一天先补快照，再取两个军团的记录
    for _ in 0..3 {
        assert_eq!(step(&state, now).await.unwrap(), Step::Worked);
    }
    assert_eq!(step(&state, now).await.unwrap(), Step::Idle);
    let (_, done) = call("/alliance/99/changes").await;
    assert_eq!(done["pending"], 0);
    assert_eq!(done["joined"][0]["source"], "esi");
    assert_eq!(done["joined"][0]["date"], "2026-11-20");
}
