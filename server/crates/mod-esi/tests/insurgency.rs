use std::sync::{Arc, Mutex};

use axum::{
    body::Body,
    http::{Request, StatusCode},
    response::IntoResponse,
    routing::get,
    Router,
};
use eve_core::{Config, Ctx, Module};
use eve_mod_esi::insurgency::{parse, InsurgencyState, WarzoneModule};
use serde_json::{json, Value};
use tower::ServiceExt;

/// 官网 2026-12-24 的真实格式，删去了大部分星系
fn sample() -> Value {
    json!([{
        "campaignId": 185,
        "pirateFactionId": 500_010,
        "corruptionThresHold": 12,
        "endDateTime": null,
        "startDateTime": "2026-12-21T00:35:57.544Z",
        "state": "ACTIVE",
        "suppressionThresHold": 5,
        "originSolarSystem": { "id": 30_045_352, "name": "Nisuwa", "security": 0.309, "securityBand": "Low-Sec" },
        "insurgencies": [{
            "corruptionDate": "2026-12-24T02:10:46.719Z",
            "corruptionPercentage": 100,
            "corruptionState": 5,
            "suppressionDate": null,
            "suppressionPercentage": 12.75,
            "suppressionState": 1,
            "solarSystem": { "id": 30_045_344, "name": "Kedama", "occupierFactionId": 500_001, "ownerFactionId": 500_001, "security": 0.34, "securityBand": "Low-Sec" }
        }]
    }])
}

type Reply = (StatusCode, String);

async fn setup(first: Reply) -> (Arc<Mutex<Reply>>, Arc<InsurgencyState>) {
    let reply = Arc::new(Mutex::new(first));
    let source = Arc::clone(&reply);
    let app = Router::new().route(
        "/",
        get(move || {
            let (status, body) = source.lock().unwrap().clone();
            async move {
                let headers = [
                    ("cache-control", "public,max-age=150,s-maxage=600"),
                    ("retry-after", "1800"),
                ];
                (status, headers, body).into_response()
            }
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (reply, Arc::new(InsurgencyState::new(&url, "test")))
}

async fn read(state: &Arc<InsurgencyState>) -> (StatusCode, Value) {
    let ctx = Ctx {
        config: Config::default(),
        started_at: std::time::Instant::now(),
        build: "t".into(),
        version: "0".into(),
        mounted: vec![],
    };
    let response = WarzoneModule::with_state(Arc::clone(state))
        .routes(&ctx)
        .oneshot(
            Request::builder()
                .uri("/insurgency")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status();
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    (status, serde_json::from_slice(&bytes).unwrap())
}

#[tokio::test]
async fn serves_the_last_good_data_when_the_source_fails_or_changes() {
    let (reply, state) = setup((StatusCode::BAD_GATEWAY, String::new())).await;
    assert_eq!(read(&state).await.0, StatusCode::SERVICE_UNAVAILABLE);
    state.refresh().await;
    assert_eq!(read(&state).await.0, StatusCode::SERVICE_UNAVAILABLE);

    *reply.lock().unwrap() = (StatusCode::OK, sample().to_string());
    assert_eq!(state.refresh().await.as_secs(), 600);
    let (status, good) = read(&state).await;
    assert_eq!(status, StatusCode::OK);
    assert!(good["fetchedAt"].as_u64().unwrap() > 0);
    assert_eq!(
        good["campaigns"],
        json!([{
            "factionId": 500_010,
            "systems": [{
                "systemId": 30_045_344,
                "corruption": { "stage": 5, "percent": 100.0 },
                "suppression": { "stage": 1, "percent": 12.75 },
            }]
        }])
    );

    // 被限流：按 Retry-After 等，数据和它的时间都不变
    *reply.lock().unwrap() = (StatusCode::TOO_MANY_REQUESTS, String::new());
    assert_eq!(state.refresh().await.as_secs(), 1800);
    assert_eq!(read(&state).await.1, good);
    // 格式变了
    *reply.lock().unwrap() = (StatusCode::OK, json!({ "campaigns": [] }).to_string());
    state.refresh().await;
    assert_eq!(read(&state).await.1, good);
}

#[test]
fn rejects_values_that_do_not_make_sense() {
    let with = |path: &str, value: Value| {
        let mut body = sample();
        *body.pointer_mut(path).unwrap() = value;
        parse(body.to_string().as_bytes())
    };
    assert!(with("/0/campaignId", json!(1)).is_ok());
    for (path, value) in [
        ("/0/insurgencies/0/corruptionState", json!(6)),
        ("/0/insurgencies/0/corruptionState", json!("5")),
        ("/0/insurgencies/0/suppressionPercentage", json!(-1)),
        ("/0/insurgencies/0/corruptionPercentage", json!(null)),
        ("/0/insurgencies/0/solarSystem/id", json!(0)),
        ("/0/pirateFactionId", json!(0)),
    ] {
        assert!(with(path, value.clone()).is_err(), "{path} = {value}");
    }
}

#[test]
fn no_active_insurgency_is_not_an_error() {
    assert_eq!(parse(b"[]").unwrap(), []);
    let mut ended = sample();
    ended[0]["state"] = json!("COMPLETED");
    assert_eq!(parse(ended.to_string().as_bytes()).unwrap(), []);
}
