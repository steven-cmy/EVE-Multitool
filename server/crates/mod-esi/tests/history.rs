use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::{http::StatusCode, response::IntoResponse, routing::get, Router};
use eve_mod_esi::client::UpstreamClient;
use eve_mod_esi::history::{
    parse_sovereignty, History, HistoryDb, Holder, NpcKillsSystem, SovereigntyChange,
};
use serde_json::{json, Value};

const HOUR: i64 = 3600;
const NOW: i64 = 1_800_000_000;

fn held(rows: &[(i64, i64, Option<i64>)]) -> HashMap<i64, Holder> {
    rows.iter()
        .map(|&(system, alliance, since)| (system, Holder { alliance, since }))
        .collect()
}

#[tokio::test]
async fn adds_up_the_last_24_hourly_snapshots_once_each() {
    let db = HistoryDb::in_memory();
    assert_eq!(db.npc(NOW).await.unwrap(), None);
    // 30 小时，每小时一份；同一份取到两次也只算一次
    for hour in 0..30 {
        let at = NOW - hour * HOUR;
        db.save_npc(at, &[(1, 10)]).await.unwrap();
        db.save_npc(at, &[(1, 10)]).await.unwrap();
    }
    let day = db.npc(NOW).await.unwrap().unwrap();
    assert_eq!((day.from, day.to, day.hours), (NOW - 24 * HOUR, NOW, 24));
    assert_eq!(
        day.systems,
        [NpcKillsSystem {
            system_id: 1,
            kills: 240
        }]
    );
}

#[tokio::test]
async fn says_how_many_hours_are_covered_and_drops_stale_data() {
    let db = HistoryDb::in_memory();
    for hour in [0, 1, 5] {
        db.save_npc(NOW - hour * HOUR, &[(2, 7)]).await.unwrap();
    }
    let part = db.npc(NOW).await.unwrap().unwrap();
    assert_eq!((part.from, part.hours), (NOW - 6 * HOUR, 3));
    assert_eq!(part.systems[0].kills, 21);
    assert_eq!(db.npc(NOW + 4 * HOUR).await.unwrap(), None);
}

#[tokio::test]
async fn records_only_changes_seen_after_the_first_check() {
    let db = HistoryDb::in_memory();
    assert_eq!(db.sovereignty(NOW).await.unwrap(), None);
    let start = held(&[
        (1, 100, None),
        (2, 100, None),
        (3, 100, None),
        (5, 100, None),
    ]);
    assert_eq!(db.save_sovereignty(NOW, &start).await.unwrap(), 0);

    let later = NOW + 1800;
    let next = held(&[
        (1, 100, Some(NOW - 9 * HOUR)),
        // 换了联盟，占领时间在两次核对之间
        (2, 200, Some(NOW + 600)),
        // 新占领，时间不可信时用发现的时间
        (4, 300, Some(NOW - 99 * HOUR)),
        (5, 100, None),
    ]);
    assert_eq!(db.save_sovereignty(later, &next).await.unwrap(), 3);
    assert_eq!(db.save_sovereignty(later + 1800, &next).await.unwrap(), 0);

    let result = db.sovereignty(later + 1800).await.unwrap().unwrap();
    assert_eq!((result.from, result.checked_at), (NOW, later + 1800));
    let change = |system_id, at, from_alliance_id, to_alliance_id| SovereigntyChange {
        system_id,
        at,
        from_alliance_id,
        to_alliance_id,
    };
    assert_eq!(
        result.changes,
        [
            change(3, later, Some(100), None),
            change(4, later, None, Some(300)),
            change(2, NOW + 600, Some(100), Some(200)),
        ]
    );

    // 超过 90 天的不留
    let much_later = later + 91 * 24 * HOUR;
    db.save_sovereignty(much_later, &next).await.unwrap();
    let result = db.sovereignty(much_later).await.unwrap().unwrap();
    assert_eq!(result.changes, []);
    assert_eq!(result.from, much_later - 90 * 24 * HOUR);
}

fn sovereignty_body(count: i64) -> Value {
    let systems: Vec<Value> = (0..count)
        .map(|id| match id {
            0 => json!({ "solar_system_id": id, "claim": { "alliance": { "alliance_id": 9, "claimed_since": "2026-12-21T00:35:57Z" } } }),
            1 => json!({ "solar_system_id": id, "claim": { "faction": { "faction_id": 500_001 } } }),
            _ => json!({ "solar_system_id": id, "claim": {} }),
        })
        .collect();
    json!({ "solar_systems": systems })
}

#[test]
fn refuses_an_incomplete_sovereignty_table() {
    let full = parse_sovereignty(sovereignty_body(3000).to_string().as_bytes()).unwrap();
    assert_eq!(full, held(&[(0, 9, Some(1_797_813_357))]));
    assert!(parse_sovereignty(sovereignty_body(2999).to_string().as_bytes()).is_err());
    assert!(parse_sovereignty(b"{}").is_err());
}

#[tokio::test]
async fn keeps_what_it_has_when_esi_fails() {
    type Reply = (StatusCode, String);
    let kills: Arc<Mutex<Reply>> = Arc::new(Mutex::new((
        StatusCode::OK,
        json!([{ "system_id": 1, "npc_kills": 5, "pod_kills": 0, "ship_kills": 0 }, { "system_id": 2, "npc_kills": 0, "pod_kills": 1, "ship_kills": 1 }]).to_string(),
    )));
    let source = Arc::clone(&kills);
    let app = Router::new()
        .route(
            "/universe/system_kills",
            get(move || {
                let (status, body) = source.lock().unwrap().clone();
                let modified = httpdate_now();
                async move { (status, [("last-modified", modified)], body).into_response() }
            }),
        )
        .route(
            "/sovereignty/systems",
            get(|| async { sovereignty_body(3000).to_string() }),
        );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let history = History::new(
        HistoryDb::in_memory(),
        UpstreamClient::new(&base, "2026-11-19", "test"),
    );

    history.refresh_npc().await;
    history.refresh_sovereignty().await;
    let now = unix_now();
    let good = history.db.npc(now).await.unwrap().unwrap();
    assert_eq!((good.hours, good.systems.len()), (1, 1));
    assert!(history.db.sovereignty(now).await.unwrap().is_some());

    *kills.lock().unwrap() = (StatusCode::BAD_GATEWAY, String::new());
    assert_eq!(history.refresh_npc().await.as_secs(), 600);
    assert_eq!(history.db.npc(now).await.unwrap().unwrap(), good);
}

fn httpdate_now() -> String {
    httpdate::fmt_http_date(std::time::SystemTime::now())
}

fn unix_now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs()
        .try_into()
        .unwrap()
}
