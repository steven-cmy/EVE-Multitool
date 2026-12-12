use std::time::Duration;

use eve_helper::server::{ingest_for_test, router, Shared};
use eve_helper::tail::FileLines;
use futures_util::{SinkExt, StreamExt};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::Message;

async fn start(extra: Vec<String>) -> (u16, std::sync::Arc<Shared>) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let shared = Shared::new(
        port,
        "t".repeat(32),
        extra,
        Some("https://api.example".into()),
        None,
    );
    let app = router(shared.clone());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (port, shared)
}

fn lines(file: &str, header: bool, ls: &[&str]) -> Vec<FileLines> {
    vec![FileLines {
        file: file.into(),
        header: header.then(|| vec!["  Listener: Alpha".to_string()]),
        lines: ls.iter().map(|s| s.to_string()).collect(),
    }]
}

async fn connect(
    port: u16,
    token: &str,
    origin: Option<&str>,
    host: Option<&str>,
) -> Result<
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>,
    tokio_tungstenite::tungstenite::Error,
> {
    let mut req = format!("ws://127.0.0.1:{port}/ws?token={token}")
        .into_client_request()
        .unwrap();
    if let Some(o) = origin {
        req.headers_mut().insert("Origin", o.parse().unwrap());
    }
    if let Some(h) = host {
        req.headers_mut().insert("Host", h.parse().unwrap());
    }
    tokio_tungstenite::connect_async(req).await.map(|(s, _)| s)
}

async fn next_json(
    ws: &mut (impl StreamExt<Item = Result<Message, tokio_tungstenite::tungstenite::Error>> + Unpin),
) -> serde_json::Value {
    loop {
        let m = tokio::time::timeout(Duration::from_secs(3), ws.next())
            .await
            .expect("timeout")
            .expect("closed")
            .expect("error");
        if let Message::Text(t) = m {
            return serde_json::from_str(&t).unwrap();
        }
    }
}

#[tokio::test]
async fn rejects_missing_token_foreign_origin_and_foreign_host() {
    let (port, _s) = start(vec!["https://site.example".into()]).await;
    assert!(connect(port, "wrong", None, None).await.is_err());
    assert!(
        connect(port, &"t".repeat(32), Some("https://evil.example"), None)
            .await
            .is_err()
    );
    assert!(connect(port, &"t".repeat(32), None, Some("evil.example"))
        .await
        .is_err());
    assert!(
        connect(port, &"t".repeat(32), Some("https://site.example"), None)
            .await
            .is_ok()
    );
    assert!(connect(
        port,
        &"t".repeat(32),
        Some(&format!("http://127.0.0.1:{port}")),
        None
    )
    .await
    .is_ok());
}

#[tokio::test]
async fn replays_from_the_given_sequence_then_streams_live() {
    let (port, s) = start(vec![]).await;
    ingest_for_test(&s, lines("a.txt", true, &["l1", "l2", "l3"]));
    let mut ws = connect(port, &"t".repeat(32), None, None).await.unwrap();
    assert_eq!(next_json(&mut ws).await["type"], "hello");
    ws.send(Message::text(r#"{"type":"resume","after":1}"#))
        .await
        .unwrap();
    let h = next_json(&mut ws).await;
    assert_eq!(h["type"], "header");
    assert_eq!(h["file"], "a.txt");
    let l = next_json(&mut ws).await;
    assert_eq!(l["type"], "lines");
    assert_eq!(l["from"], 2);
    assert_eq!(l["lines"], serde_json::json!(["l2", "l3"]));
    ingest_for_test(&s, lines("a.txt", false, &["l4"]));
    let l = next_json(&mut ws).await;
    assert_eq!(l["from"], 4);
    assert_eq!(l["lines"], serde_json::json!(["l4"]));
}

#[tokio::test]
async fn a_connection_that_never_resumes_is_closed() {
    let (port, _s) = start(vec![]).await;
    let mut ws = connect(port, &"t".repeat(32), None, None).await.unwrap();
    assert_eq!(next_json(&mut ws).await["type"], "hello");
    let end = tokio::time::timeout(Duration::from_secs(8), async {
        loop {
            match ws.next().await {
                None | Some(Err(_)) | Some(Ok(Message::Close(_))) => break,
                _ => {}
            }
        }
    })
    .await;
    assert!(end.is_ok());
}

#[tokio::test]
async fn the_capture_page_carries_the_token_and_settings_and_unknown_files_are_404() {
    let (port, _s) = start(vec![]).await;
    let get = |path: &str, host: &str| {
        let url = format!("http://127.0.0.1:{port}{path}");
        let host = host.to_string();
        async move {
            use tokio::io::{AsyncReadExt, AsyncWriteExt};
            let mut c = tokio::net::TcpStream::connect(("127.0.0.1", port))
                .await
                .unwrap();
            let p = url.split_once(&format!(":{port}")).unwrap().1.to_string();
            c.write_all(
                format!("GET {p} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n").as_bytes(),
            )
            .await
            .unwrap();
            let mut out = String::new();
            c.read_to_string(&mut out).await.unwrap();
            out
        }
    };
    let ok = get("/", &format!("127.0.0.1:{port}")).await;
    assert!(ok.starts_with("HTTP/1.1 200"));
    assert!(ok.contains(&format!("&quot;token&quot;:&quot;{}&quot;", "t".repeat(32))));
    assert!(ok.contains("https://api.example"));
    assert!(ok.to_lowercase().contains("content-security-policy"));
    assert!(ok.contains(
        "connect-src 'self' ws://127.0.0.1:* ws://localhost:* wss: https: https://api.example"
    ));
    assert!(get("/nope.js", &format!("127.0.0.1:{port}"))
        .await
        .starts_with("HTTP/1.1 404"));
    assert!(get("/", "evil.example").await.starts_with("HTTP/1.1 403"));
}
