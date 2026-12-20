//! 原文入库、补原文、旧库迁移、势力字段和 `/fw`。假上游，不联网。

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Arc;

use axum::{
    body::Body,
    extract::State,
    http::{Request, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use eve_mod_esi::client::UpstreamClient;
use eve_mod_kills::{
    db::KillsDb,
    fw,
    http::{self, KillsState},
    model::{ArchiveKill, Kill, R2z2Entry},
    raw_fill,
};
use eve_mod_sde::{service::SdeService, store::SdeStore, upstream::SdeUpstream};
use serde_json::{json, Value};
use tower::ServiceExt;

fn esi(id: i64) -> Value {
    json!({
        "killmail_id": id,
        "killmail_time": "2026-12-09T10:00:00Z",
        "solar_system_id": 30000142,
        "war_id": 7, "moon_id": 8,
        "victim": {
            "character_id": 97, "corporation_id": 98, "faction_id": 500001,
            "ship_type_id": 587, "damage_taken": 100,
            "items": [{ "item_type_id": 34, "quantity_destroyed": 2, "flag": 5, "singleton": 0 }]
        },
        "attackers": [
            { "character_id": 1, "corporation_id": 2, "faction_id": 500004, "ship_type_id": 11,
              "damage_done": 100, "final_blow": true, "security_status": 1.5 },
            { "character_id": 3, "corporation_id": 4, "damage_done": 0, "final_blow": false }
        ]
    })
}

fn entry_json(id: i64) -> Value {
    json!({
        "killmail_id": id,
        "hash": "abc",
        "esi": esi(id),
        "zkb": { "totalValue": 5.5, "points": 2, "hash": "abc", "href": "https://example.invalid/x", "labels": ["pvp"] },
        "sequence_id": 42,
        "uploaded_at": 1796810000,
        "sequence_updated": 43
    })
}

fn entry(id: i64) -> R2z2Entry {
    serde_json::from_str(&entry_json(id).to_string()).unwrap()
}

fn archived(id: i64, body: &Value) -> ArchiveKill {
    ArchiveKill::from_slice_with_id(id, body.to_string().as_bytes()).unwrap()
}

/// 库里聚合对象的 JSON。
async fn stored(db: &KillsDb, id: i64) -> Value {
    serde_json::to_value(db.raw(id).await.unwrap().expect("raw")).unwrap()
}

#[tokio::test]
async fn the_feed_entry_is_kept_whole() {
    let db = KillsDb::in_memory();
    assert!(db.insert(&entry(1)).await.unwrap());
    let raw = stored(&db, 1).await;
    let mut rebuilt = raw["r2z2"].as_object().unwrap().clone();
    rebuilt.insert("esi".into(), raw["esi"].clone());
    rebuilt.insert("zkb".into(), raw["zkb"].clone());
    assert_eq!(Value::Object(rebuilt), entry_json(1));
    assert_eq!(raw["sources"], json!(["r2z2"]));
}

#[tokio::test]
async fn sources_are_combined_without_overwriting() {
    let db = KillsDb::in_memory();
    db.insert_archive(&[archived(1, &esi(1))]).await.unwrap();
    assert!(db.get(1).await.unwrap().unwrap().zkb.is_none());
    assert!(!db.insert(&entry(1)).await.unwrap());
    let raw = stored(&db, 1).await;
    assert_eq!(raw["esi"], esi(1));
    assert_eq!(raw["zkb"], entry_json(1)["zkb"]);
    assert_eq!(raw["r2z2"]["sequence_id"], 42);
    assert_eq!(raw["sources"], json!(["everef", "r2z2"]));
    let kill = db.get(1).await.unwrap().unwrap();
    assert_eq!(kill.zkb.unwrap().points, 2, "zkb columns are filled too");
    assert_eq!(kill.attackers.len(), 2, "attackers are not duplicated");

    let other = KillsDb::in_memory();
    other.insert(&entry(1)).await.unwrap();
    other.insert_archive(&[archived(1, &esi(1))]).await.unwrap();
    let raw = stored(&other, 1).await;
    assert_eq!(raw["sources"], json!(["r2z2", "everef"]));
    assert_eq!(raw.get("esi_conflicts"), None);
}

#[tokio::test]
async fn a_different_killmail_is_recorded_but_does_not_replace_the_first() {
    let db = KillsDb::in_memory();
    db.insert(&entry(1)).await.unwrap();
    let mut changed = esi(1);
    changed["solar_system_id"] = json!(30000144);
    db.insert_archive(&[archived(1, &changed)]).await.unwrap();
    db.insert_archive(&[archived(1, &changed)]).await.unwrap();
    let raw = stored(&db, 1).await;
    assert_eq!(raw["esi"], esi(1));
    assert_eq!(raw["esi_conflicts"], json!([changed]));
}

fn supplied(id: i64) -> Kill {
    serde_json::from_value(json!({
        "killmailID": id, "hash": "abc", "time": "2026-12-09T10:00:00Z", "solarSystemID": 30000142,
        "victim": { "corporationID": 98, "shipTypeID": 587, "damageTaken": 100 },
        "attackers": [{ "characterID": 1, "damageDone": 100, "finalBlow": true }]
    }))
    .unwrap()
}

#[tokio::test]
async fn an_original_completes_a_supplied_kill_once() {
    let db = KillsDb::in_memory();
    db.insert_supplied(&[supplied(1)], 0).await.unwrap();
    assert!(db.raw(1).await.unwrap().is_none());
    assert_eq!(db.status(90).await.unwrap().missing_raw, 1);

    for _ in 0..2 {
        db.insert_archive(&[archived(1, &esi(1))]).await.unwrap();
        let kill = db.get(1).await.unwrap().unwrap();
        assert_eq!(kill.victim.faction_id, Some(500001));
        assert_eq!(kill.attackers.len(), 2);
        assert_eq!(kill.attackers[0].faction_id, Some(500004));
        assert_eq!(kill.attackers[1].faction_id, None);
        assert_eq!(stored(&db, 1).await["sources"], json!(["everef"]));
    }
    assert_eq!(db.status(90).await.unwrap().missing_raw, 0);
}

async fn spawn(app: Router) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    format!("http://{address}")
}

#[tokio::test]
async fn missing_originals_are_fetched_from_esi() {
    let asked = Arc::new(AtomicU32::new(0));
    let counter = Arc::clone(&asked);
    let base = spawn(Router::new().route(
        "/killmails/{id}/{hash}/",
        get(move || {
            let counter = Arc::clone(&counter);
            async move {
                counter.fetch_add(1, Ordering::SeqCst);
                Json(esi(1))
            }
        }),
    ))
    .await;
    let client = UpstreamClient::new(&base, "2026-01-01", "eve-multitool-test");
    let db = KillsDb::in_memory();
    db.insert_supplied(&[supplied(1)], 0).await.unwrap();
    assert!(raw_fill::step(&client, &db, 10).await.unwrap());
    assert_eq!(stored(&db, 1).await["sources"], json!(["esi"]));
    assert!(!raw_fill::step(&client, &db, 20).await.unwrap());
    assert_eq!(asked.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn an_old_database_is_marked_for_rewriting_without_losing_rows() {
    use sqlx::sqlite::SqliteConnectOptions;
    use sqlx::{Connection, SqliteConnection};

    let dir = std::env::temp_dir().join(format!("eve-kills-raw-migrate-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    {
        let db = KillsDb::open(dir.to_str().unwrap());
        db.insert(&entry(1)).await.unwrap();
        db.record_day("2026-12-09", 100, true, 1).await.unwrap();
    }
    {
        // 退回没有原文列时的结构
        let options = SqliteConnectOptions::new().filename(dir.join("kills.db"));
        let mut connection = SqliteConnection::connect_with(&options).await.unwrap();
        for statement in [
            "DROP INDEX kills_kill_no_raw",
            "ALTER TABLE kills_kill DROP COLUMN raw",
            "ALTER TABLE kills_kill DROP COLUMN victim_faction",
            "ALTER TABLE kills_kill DROP COLUMN has_esi",
            "ALTER TABLE kills_kill DROP COLUMN raw_next_try",
            "ALTER TABLE kills_attacker DROP COLUMN faction_id",
        ] {
            sqlx::query(statement)
                .execute(&mut connection)
                .await
                .unwrap();
        }
    }
    let db = KillsDb::open(dir.to_str().unwrap());
    assert_eq!(db.status(90).await.unwrap().kill_count, 1);
    assert_eq!(db.rebuild_days().await.unwrap(), ["2026-12-09"]);
    assert!(db.raw_rebuild_pending().await.unwrap());
    assert!(!db.day_record("2026-12-09").await.unwrap().unwrap().complete);
    db.insert_archive(&[archived(1, &esi(1))]).await.unwrap();
    assert_eq!(
        db.get(1).await.unwrap().unwrap().victim.faction_id,
        Some(500001)
    );
}

async fn body(app: &Router, uri: &str) -> (StatusCode, Value) {
    let response = app
        .clone()
        .oneshot(Request::get(uri).body(Body::empty()).unwrap())
        .await
        .unwrap();
    let status = response.status();
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

async fn wars(State(down): State<Arc<AtomicBool>>) -> Response {
    if down.load(Ordering::SeqCst) {
        return StatusCode::BAD_GATEWAY.into_response();
    }
    Json(json!([
        { "faction_id": 500004, "against_id": 500001 },
        { "faction_id": 500001, "against_id": 500004 }
    ]))
    .into_response()
}

#[tokio::test]
async fn faction_warfare_is_cached_and_survives_an_outage() {
    let down = Arc::new(AtomicBool::new(false));
    let esi_base = spawn(
        Router::new()
            .route("/fw/wars/", get(wars))
            .with_state(Arc::clone(&down)),
    )
    .await;
    let sde_base = spawn(
        Router::new()
            .route(
                "/tranquility/latest/",
                get(|| async {
                    Json(json!({ "release": "r1", "tables": { "factions": { "version": "1" } } }))
                }),
            )
            .route(
                "/tranquility/r1/factions.jsonl",
                get(|| async {
                    "{\"factionID\":500001,\"militiaCorporationID\":1000180}\n{\"factionID\":500005}\n"
                }),
            ),
    )
    .await;
    let client = UpstreamClient::new(&esi_base, "2026-01-01", "eve-multitool-test");
    let sde = SdeService::new(
        SdeUpstream::new(&sde_base, "tranquility", "eve-multitool-test"),
        SdeStore::in_memory(),
    );
    let db = Arc::new(KillsDb::in_memory());
    let app = http::routes(Arc::new(KillsState::new(Arc::clone(&db), 90)));
    assert_eq!(body(&app, "/fw").await.0, StatusCode::SERVICE_UNAVAILABLE);

    assert!(fw::refresh(&client, &sde, &db, 1_796_688_000).await);
    let (status, data) = body(&app, "/fw").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(data["wars"], json!([[500001, 500004], [500004, 500001]]));
    assert_eq!(data["militia"], json!({ "500001": 1000180 }));

    down.store(true, Ordering::SeqCst);
    assert!(!fw::refresh(&client, &sde, &db, 1_796_774_400).await);
    let (_, later) = body(&app, "/fw").await;
    assert_eq!(later["wars"], data["wars"]);
    assert_eq!(
        later["fetchedAt"], data["fetchedAt"],
        "the older of the two"
    );
}

#[tokio::test]
async fn kills_carry_faction_ids_only_when_they_have_one() {
    let db = Arc::new(KillsDb::in_memory());
    db.insert(&entry(1)).await.unwrap();
    let app = http::routes(Arc::new(KillsState::new(Arc::clone(&db), 90)));
    let (_, kill) = body(&app, "/kill/1").await;
    assert_eq!(kill["victim"]["factionID"], 500001);
    assert_eq!(kill["attackers"][0]["factionID"], 500004);
    assert_eq!(kill["attackers"][1].get("factionID"), None);
}

#[tokio::test]
async fn entity_fit_lists_fitted_slots_of_own_losses() {
    let db = Arc::new(KillsDb::in_memory());
    let item = |type_id: i64, flag: i64, quantity: i64| json!({ "item_type_id": type_id, "flag": flag, "quantity_destroyed": quantity, "singleton": 0 });
    let mut body = esi(1);
    body["victim"]["items"] = json!([
        item(2048, 11, 1),
        { "item_type_id": 2048, "flag": 11, "quantity_dropped": 1, "singleton": 0 },
        item(3170, 27, 1),
        item(215, 27, 120),
        item(2456, 87, 5),
        item(34, 5, 1000),
        item(33, 89, 1),
        { "item_type_id": 3467, "flag": 5, "quantity_destroyed": 1, "singleton": 0, "items": [item(2048, 12, 1)] }
    ]);
    db.insert_archive(&[archived(1, &body)]).await.unwrap();
    let app = http::routes(Arc::new(KillsState::new(db, 90)));
    let base = "/entity/character/97?from=2026-12-09T00:00:00Z&to=2026-12-10T00:00:00Z";
    let get = |path: String| {
        let app = app.clone();
        async move {
            let response = app
                .oneshot(Request::get(path).body(Body::empty()).unwrap())
                .await
                .unwrap();
            let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
                .await
                .unwrap();
            serde_json::from_slice::<Value>(&bytes).unwrap()
        }
    };

    assert!(get(base.to_owned()).await["kills"][0].get("fit").is_none());
    assert_eq!(
        get(format!("{base}&fit=true")).await["kills"][0]["fit"],
        json!([
            { "flag": 11, "typeID": 2048, "quantity": 2 },
            { "flag": 27, "typeID": 215, "quantity": 120 },
            { "flag": 27, "typeID": 3170, "quantity": 1 },
            { "flag": 87, "typeID": 2456, "quantity": 5 }
        ])
    );
    // 别人的损失（这个角色只是攻击者）不带装配
    let other = get(format!(
        "{}&fit=true",
        base.replace("character/97", "character/1")
    ))
    .await;
    assert_eq!(other["kills"].as_array().unwrap().len(), 1);
    assert!(other["kills"][0].get("fit").is_none());
}
