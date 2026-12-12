use std::collections::HashMap;
use std::sync::Arc;

use eve_mod_relay::protocol::{CtlEntry, SecondBin};
use eve_mod_relay::room::Room;
use eve_mod_relay::service::{now_secs, routes, Hub, Limits};
use futures_util::{SinkExt, StreamExt};
use tokio_tungstenite::tungstenite::Message;

async fn serve(hub: Arc<Hub>) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, routes(hub)).await.unwrap() });
    format!("ws://{addr}")
}

fn bin(t: i64, seq: u64) -> SecondBin {
    SecondBin {
        char: "id:1".into(),
        t,
        seq,
        dmg_out: HashMap::from([("Rat".to_owned(), 100.0)]),
        ..SecondBin::default()
    }
}

async fn next_json(
    ws: &mut (impl StreamExt<Item = Result<Message, tokio_tungstenite::tungstenite::Error>> + Unpin),
) -> serde_json::Value {
    loop {
        match tokio::time::timeout(std::time::Duration::from_secs(5), ws.next())
            .await
            .expect("timeout")
            .expect("closed")
            .expect("ws error")
        {
            Message::Text(t) => return serde_json::from_str(&t).unwrap(),
            _ => continue,
        }
    }
}

#[tokio::test]
async fn uploader_gets_acks_and_viewer_gets_merged_snapshots() {
    let hub = Arc::new(Hub::new(Limits::default()));
    let (code, _token) = hub.create("1.2.3.4", now_secs()).unwrap();
    let base = serve(Arc::clone(&hub)).await;
    let url = format!("{base}/rooms/{code}/ws");

    let (mut up, _) = tokio_tungstenite::connect_async(&url).await.unwrap();
    assert_eq!(next_json(&mut up).await["type"], "welcome");
    up.send(Message::Text(
        r#"{"type":"hello","v":1,"client":"t","chars":[{"char":"id:1","name":"Alpha"}]}"#.into(),
    ))
    .await
    .unwrap();
    let now = now_secs();
    let bins = serde_json::json!({"type":"bins","bins":[bin(now - 2, 0), bin(now - 1, 1)]});
    up.send(Message::Text(bins.to_string().into()))
        .await
        .unwrap();
    let ack = next_json(&mut up).await;
    assert_eq!(
        (ack["type"].as_str(), ack["upTo"].as_u64()),
        (Some("ack"), Some(1))
    );
    // 重发同样的桶：不重复入账，确认仍是 1
    up.send(Message::Text(bins.to_string().into()))
        .await
        .unwrap();
    assert_eq!(next_json(&mut up).await["upTo"], 1);

    let (mut view, _) = tokio_tungstenite::connect_async(&url).await.unwrap();
    assert_eq!(next_json(&mut view).await["type"], "welcome");
    view.send(Message::Text(
        r#"{"type":"sub","every":1,"detail":"members"}"#.into(),
    ))
    .await
    .unwrap();
    let snap: Snapshot2 = serde_json::from_value(next_json(&mut view).await).unwrap();
    assert!(snap.full);
    assert_eq!(snap.members.len(), 1);
    assert_eq!(snap.members[0]["name"], "Alpha");
    assert_eq!(snap.members[0]["dmgOut"], 200.0);
    assert_eq!(snap.targets.unwrap()[0]["key"], "Rat");
}

#[derive(serde::Deserialize)]
struct Snapshot2 {
    full: bool,
    members: Vec<serde_json::Value>,
    targets: Option<Vec<serde_json::Value>>,
}

#[tokio::test]
async fn oversize_messages_and_bad_versions_are_rejected() {
    let hub = Arc::new(Hub::new(Limits::default()));
    let (code, _) = hub.create("1.2.3.4", now_secs()).unwrap();
    let base = serve(Arc::clone(&hub)).await;
    let (mut ws, _) = tokio_tungstenite::connect_async(&format!("{base}/rooms/{code}/ws"))
        .await
        .unwrap();
    let _ = next_json(&mut ws).await;
    ws.send(Message::Text(
        format!(
            r#"{{"type":"hello","v":1,"chars":[],"client":"{}"}}"#,
            "x".repeat(3000)
        )
        .into(),
    ))
    .await
    .unwrap();
    assert_eq!(next_json(&mut ws).await["code"], "too-large");

    let (mut ws2, _) = tokio_tungstenite::connect_async(&format!("{base}/rooms/{code}/ws"))
        .await
        .unwrap();
    let _ = next_json(&mut ws2).await;
    ws2.send(Message::Text(
        r#"{"type":"hello","v":99,"chars":[]}"#.into(),
    ))
    .await
    .unwrap();
    assert_eq!(next_json(&mut ws2).await["code"], "version");
}

#[tokio::test]
async fn unknown_rooms_404_and_per_ip_room_creation_is_limited() {
    let hub = Arc::new(Hub::new(Limits {
        rooms_per_ip_per_hour: 2,
        ..Limits::default()
    }));
    let base = serve(Arc::clone(&hub)).await;
    assert!(
        tokio_tungstenite::connect_async(&format!("{base}/rooms/ZZZZZZZZ/ws"))
            .await
            .is_err()
    );
    let now = now_secs();
    assert!(hub.create("9.9.9.9", now).is_ok());
    assert!(hub.create("9.9.9.9", now).is_ok());
    assert!(hub.create("9.9.9.9", now).is_err());
    assert!(hub.create("8.8.8.8", now).is_ok());
}

/// 带宽实测（序列化后的字节数，未计 WebSocket 帧头、TCP/TLS；服务端不做 permessage-deflate）。
#[test]
fn bandwidth_numbers_for_a_256_member_room() {
    let now = 1_800_000_000_i64;
    let mut room = Room::new(now, 256);
    let mut up_total = 0usize;
    let mut up_max = 0usize;
    for m in 0..256 {
        let ch = format!("id:{m}");
        room.join(&ch, &format!("Pilot Number {m}"), now).unwrap();
        for s in 0..60_i64 {
            let mut b = SecondBin {
                char: ch.clone(),
                t: now - 60 + s,
                seq: s as u64,
                dmg_in: 350.0,
                hits_in: 2,
                hits_out: 3,
                ..SecondBin::default()
            };
            for k in 0..3 {
                b.dmg_out
                    .insert(format!("Hostile Pilot {k} (Loki)"), 400.0 + s as f64);
            }
            b.rep_out.insert("armor".into(), 120.0);
            if s % 4 == 0 {
                b.ctl.push(CtlEntry {
                    dir: "out".into(),
                    kind: "scram".into(),
                    other: format!("Hostile Pilot {}", s % 3),
                    n: 1,
                    gj: 0.0,
                });
            }
            let msg = serde_json::json!({"type":"bins","bins":[b.clone()]}).to_string();
            up_total += msg.len();
            up_max = up_max.max(msg.len());
            room.push(&b, now).unwrap();
        }
    }
    let (rows, snap) = room.snapshot(now);
    let full = serde_json::to_string(&*snap).unwrap().len();
    let prev: HashMap<_, _> = rows.iter().map(|r| (r.char.clone(), r.clone())).collect();
    let team = serde_json::to_string(&eve_mod_relay::room::delta(&snap, None, true))
        .unwrap()
        .len();
    let unchanged = serde_json::to_string(&eve_mod_relay::room::delta(
        &snap,
        Some((&prev, &snap)),
        false,
    ))
    .unwrap()
    .len();
    println!(
        "BANDWIDTH upload/member: avg {} B per 1-second message, max {} B",
        up_total / (256 * 60),
        up_max
    );
    println!(
        "BANDWIDTH 256 uploaders inbound: ~{} KB/s",
        up_total / 60 / 1024
    );
    println!("BANDWIDTH snapshot full(256 members): {full} B; team-only: {team} B; delta with nothing changed: {unchanged} B");
    assert!(up_max <= 2048);
    assert!(team < 4000);
}
