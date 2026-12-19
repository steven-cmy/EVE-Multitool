//! 保存战报快照：存取、限额、限流，以及保留期清理不删被引用的击杀。

use std::sync::Arc;

use axum::{
    body::Body,
    http::{Request, StatusCode},
    Router,
};
use eve_mod_kills::{
    db::KillsDb,
    http::{self, KillsState},
    model::R2z2Entry,
    time::parse_iso,
};
use serde_json::{json, Value};
use tower::ServiceExt;

fn entry(id: i64, time: &str) -> R2z2Entry {
    serde_json::from_value(json!({
        "killmail_id": id,
        "hash": format!("hash{id}"),
        "esi": {
            "killmail_id": id,
            "killmail_time": time,
            "solar_system_id": 30000142,
            "victim": {
                "character_id": id * 10, "corporation_id": 5001, "alliance_id": 100,
                "ship_type_id": 670, "damage_taken": 460,
                "position": {"x": 1.5, "y": 2.5, "z": 3.5}
            },
            "attackers": [
                {"character_id": 1, "corporation_id": 11, "alliance_id": 200, "ship_type_id": 72872, "damage_done": 300, "final_blow": true}
            ]
        },
        "zkb": {"locationID": 50014044, "totalValue": 1234.5, "points": 3, "npc": false, "solo": false, "awox": false, "labels": []},
        "sequence_id": id
    }))
    .unwrap()
}

async fn seeded() -> Arc<KillsDb> {
    let db = Arc::new(KillsDb::in_memory());
    db.insert(&entry(1, "2026-01-01T10:00:00Z")).await.unwrap();
    db.insert(&entry(2, "2026-01-01T10:05:00Z")).await.unwrap();
    db.insert(&entry(3, "2026-12-09T10:00:00Z")).await.unwrap();
    db
}

fn router(db: &Arc<KillsDb>) -> Router {
    http::routes(Arc::new(KillsState::new(Arc::clone(db), 90)))
}

async fn send(
    router: &Router,
    method: &str,
    path: &str,
    body: Option<Value>,
    ip: Option<&str>,
) -> (StatusCode, Value, Option<String>) {
    let mut builder = Request::builder().method(method).uri(path);
    if body.is_some() {
        builder = builder.header("content-type", "application/json");
    }
    if let Some(ip) = ip {
        builder = builder.header("cf-connecting-ip", ip);
    }
    let response = router
        .clone()
        .oneshot(
            builder
                .body(body.map_or_else(Body::empty, |value| Body::from(value.to_string())))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status();
    let cache = response
        .headers()
        .get("cache-control")
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        cache,
    )
}

fn supplied_kill(id: i64) -> Value {
    json!({
        "killmailID": id,
        "hash": "abc",
        "time": "2026-12-09T11:00:00Z",
        "solarSystemID": 30000144,
        "position": {"x": 1.0, "y": 2.0, "z": 3.0},
        "victim": {"characterID": 77, "corporationID": 5, "allianceID": 6, "shipTypeID": 587, "damageTaken": 10},
        "attackers": [{"characterID": 8, "corporationID": 9, "allianceID": 10, "shipTypeID": 588, "damageDone": 10, "finalBlow": true}],
        "items": [{"typeID": 3841, "quantity": 2}]
    })
}

#[tokio::test]
async fn a_saved_share_reads_back_with_its_state_and_ids() {
    let db = seeded().await;
    let router = router(&db);
    let state = json!({"v": 1, "level": "battle", "edits": {"merges": [[1, 2]], "splits": []}});
    let (status, body, _) = send(
        &router,
        "POST",
        "/shares",
        Some(json!({"state": state, "killIds": [3, 1, 2, 2]})),
        Some("203.0.113.1"),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let code = body["code"].as_str().unwrap().to_owned();
    assert_eq!(code.len(), 10);
    assert!(code.chars().all(|c| c.is_ascii_alphanumeric()));

    let (status, share, cache) = send(&router, "GET", &format!("/shares/{code}"), None, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(share["code"], code);
    assert_eq!(share["state"], state);
    assert_eq!(share["killIds"], json!([1, 2, 3]));
    assert_eq!(share["killCount"], 3);
    assert!(share["createdAt"].as_i64().unwrap() > 0);
    assert_eq!(
        cache.as_deref(),
        Some("public, max-age=31536000, immutable")
    );

    let (status, _, _) = send(&router, "GET", "/shares/doesnotexist", None, None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn limits_are_enforced() {
    let db = seeded().await;
    let router = router(&db);
    let post = |body: Value| {
        let router = router.clone();
        async move { send(&router, "POST", "/shares", Some(body), Some("203.0.113.2")).await }
    };

    let too_many: Vec<i64> = (1..=20_001).collect();
    let (status, body, _) = post(json!({"state": {}, "killIds": too_many})).await;
    assert_eq!(
        (status, body["error"].as_str()),
        (StatusCode::BAD_REQUEST, Some("too_many_kills"))
    );

    let (status, body, _) = post(json!({"state": {}, "killIds": []})).await;
    assert_eq!(
        (status, body["error"].as_str()),
        (StatusCode::BAD_REQUEST, Some("too_many_kills"))
    );

    let big = "x".repeat(64 * 1024 + 1);
    let (status, body, _) = post(json!({"state": {"blob": big}, "killIds": [1]})).await;
    assert_eq!(
        (status, body["error"].as_str()),
        (StatusCode::BAD_REQUEST, Some("state_too_large"))
    );

    let (status, body, _) = post(json!({"state": [1], "killIds": [1]})).await;
    assert_eq!(
        (status, body["error"].as_str()),
        (StatusCode::BAD_REQUEST, Some("bad_state"))
    );

    let many_new: Vec<Value> = (100..5_101).map(supplied_kill).collect();
    let ids: Vec<i64> = (100..5_101).collect();
    let (status, body, _) = post(json!({"state": {}, "killIds": ids, "kills": many_new})).await;
    assert_eq!(
        (status, body["error"].as_str()),
        (StatusCode::BAD_REQUEST, Some("too_many_new_kills"))
    );

    let (status, body, _) =
        post(json!({"state": {}, "killIds": [1], "kills": [supplied_kill(500)]})).await;
    assert_eq!(
        (status, body["error"].as_str()),
        (StatusCode::BAD_REQUEST, Some("kill_not_listed"))
    );
}

#[tokio::test]
async fn missing_kills_are_reported_unless_the_client_supplies_them() {
    let db = seeded().await;
    let router = router(&db);
    let (status, body, _) = send(
        &router,
        "POST",
        "/shares",
        Some(json!({"state": {}, "killIds": [1, 900, 901]})),
        Some("203.0.113.3"),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["error"], "kills_missing");
    assert_eq!(body["ids"], json!([900, 901]));

    let (status, body, _) = send(
        &router,
        "POST",
        "/shares",
        Some(json!({"state": {}, "killIds": [1, 900], "kills": [supplied_kill(900)]})),
        Some("203.0.113.3"),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{body}");
    let stored = db.get(900).await.unwrap().expect("supplied kill is stored");
    assert_eq!(stored.solar_system_id, 30000144);
    assert_eq!(stored.attackers.len(), 1);
    assert_eq!(stored.victim.ship_type_id, 587);
    assert!(
        stored.zkb.is_none(),
        "no zkb supplied, so it is queued to be filled"
    );
    assert_eq!(stored.items.unwrap()[0].quantity, 2);
    // 库里已有的不被覆盖
    let (_, _, _) = send(
        &router,
        "POST",
        "/shares",
        Some(json!({"state": {}, "killIds": [1], "kills": [supplied_kill(1)]})),
        Some("203.0.113.3"),
    )
    .await;
    assert_eq!(db.get(1).await.unwrap().unwrap().victim.ship_type_id, 670);
}

#[tokio::test]
async fn the_thirty_first_save_from_one_ip_is_rate_limited() {
    let db = seeded().await;
    let router = router(&db);
    for _ in 0..30 {
        let (status, _, _) = send(
            &router,
            "POST",
            "/shares",
            Some(json!({"state": {}, "killIds": [1]})),
            Some("203.0.113.9"),
        )
        .await;
        assert_eq!(status, StatusCode::CREATED);
    }
    let (status, body, _) = send(
        &router,
        "POST",
        "/shares",
        Some(json!({"state": {}, "killIds": [1]})),
        Some("203.0.113.9"),
    )
    .await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(body["error"], "rate_limited");
    let (status, _, _) = send(
        &router,
        "POST",
        "/shares",
        Some(json!({"state": {}, "killIds": [1]})),
        Some("203.0.113.10"),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::CREATED,
        "another address has its own budget"
    );
}

#[tokio::test]
async fn purge_keeps_kills_a_share_refers_to() {
    let db = seeded().await;
    let router = router(&db);
    let (status, _, _) = send(
        &router,
        "POST",
        "/shares",
        Some(json!({"state": {}, "killIds": [1]})),
        Some("203.0.113.4"),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);

    let removed = db
        .purge_before(parse_iso("2026-06-01T00:00:00Z").unwrap())
        .await
        .unwrap();
    assert_eq!(removed, 1, "only kill 2 is old and unreferenced");
    assert!(db.get(1).await.unwrap().is_some());
    assert!(db.get(2).await.unwrap().is_none());
    assert!(db.get(3).await.unwrap().is_some());

    let status = db.status(90).await.unwrap();
    assert_eq!(status.shares, 1);
    assert_eq!(status.pinned_kills, 1);
}

#[tokio::test]
async fn missing_and_ids_are_batched_and_capped() {
    let db = seeded().await;
    let router = router(&db);
    let (status, body, _) = send(
        &router,
        "POST",
        "/missing",
        Some(json!({"ids": [3, 9, 1, 9]})),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["missing"], json!([9]));

    let (status, body, _) = send(
        &router,
        "POST",
        "/ids",
        Some(json!({"ids": [3, 9, 1]})),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let ids: Vec<i64> = body["kills"]
        .as_array()
        .unwrap()
        .iter()
        .map(|kill| kill["killmailID"].as_i64().unwrap())
        .collect();
    assert_eq!(
        ids,
        vec![1, 3],
        "unknown ids are skipped, results are time ordered"
    );
    assert_eq!(body["kills"][0]["attackers"].as_array().unwrap().len(), 1);

    let many: Vec<i64> = (1..=1001).collect();
    for path in ["/missing", "/ids"] {
        let (status, body, _) = send(&router, "POST", path, Some(json!({"ids": many})), None).await;
        assert_eq!(
            (status, body["error"].as_str()),
            (StatusCode::BAD_REQUEST, Some("too_many_ids"))
        );
    }
}

async fn raw_get(
    router: &Router,
    path: &str,
) -> (StatusCode, Option<String>, Option<String>, Vec<u8>) {
    let response = router
        .clone()
        .oneshot(Request::builder().uri(path).body(Body::empty()).unwrap())
        .await
        .unwrap();
    let status = response.status();
    let kind = response
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    let cache = response
        .headers()
        .get("cache-control")
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap()
        .to_vec();
    (status, kind, cache, bytes)
}

fn png_base64(extra: usize) -> (String, Vec<u8>) {
    use base64::Engine;
    let mut bytes = b"\x89PNG\r\n\x1a\n".to_vec();
    bytes.extend(std::iter::repeat_n(7u8, extra));
    (
        base64::engine::general_purpose::STANDARD.encode(&bytes),
        bytes,
    )
}

#[tokio::test]
async fn a_share_with_an_image_serves_it_as_a_long_cached_png() {
    let db = seeded().await;
    let router = router(&db);
    let (image, bytes) = png_base64(300);
    let (status, body, _) = send(
        &router,
        "POST",
        "/shares",
        Some(json!({"state": {"v": 1}, "killIds": [1, 2], "image": image})),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let code = body["code"].as_str().unwrap().to_owned();
    let (status, kind, cache, served) =
        raw_get(&router, &format!("/shares/{code}/image.png")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(kind.as_deref(), Some("image/png"));
    assert_eq!(
        cache.as_deref(),
        Some("public, max-age=31536000, immutable")
    );
    assert_eq!(served, bytes);
}

#[tokio::test]
async fn a_share_without_an_image_or_an_unknown_code_has_no_image() {
    let db = seeded().await;
    let router = router(&db);
    let (_, body, _) = send(
        &router,
        "POST",
        "/shares",
        Some(json!({"state": {"v": 1}, "killIds": [1]})),
        None,
    )
    .await;
    let code = body["code"].as_str().unwrap().to_owned();
    let (status, ..) = raw_get(&router, &format!("/shares/{code}/image.png")).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, ..) = raw_get(&router, "/shares/nope/image.png").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn an_image_that_is_not_a_png_or_is_too_big_is_refused() {
    use base64::Engine;
    let db = seeded().await;
    let router = router(&db);
    let fake = base64::engine::general_purpose::STANDARD.encode(b"GIF89a not a png");
    let (too_big, _) = png_base64(2 * 1024 * 1024);
    for image in [fake, too_big, "!!!not base64!!!".to_owned()] {
        let (status, body, _) = send(
            &router,
            "POST",
            "/shares",
            Some(json!({"state": {"v": 1}, "killIds": [1], "image": image})),
            None,
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(body["error"], "bad_image");
    }
}
