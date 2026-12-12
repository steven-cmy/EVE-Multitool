//! Local WebSocket server: only loopback, Host and Origin checked, token required.
//!
//! Protocol (JSON text frames):
//! - server → client `{"type":"hello","v":1,"app":"eve-helper","version":"…","session":"…"}`
//! - client → server `{"type":"resume","after":N}`: the last sequence number already seen (0 for none)
//! - server → client `{"type":"gap","oldest":N}` when lines after `after` were already dropped
//! - server → client `{"type":"header","file":"…","lines":[…]}` (session file header, once per file)
//! - server → client `{"type":"lines","file":"…","from":N,"lines":[…]}`; line `i` has sequence `from + i`

use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::Path;
use axum::extract::{Query, Request, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use rust_embed::RustEmbed;
use serde::Deserialize;
use serde_json::json;
use tokio::sync::broadcast;

use crate::ring::Ring;
use crate::tail::Tailer;

/// The capture page for browsers that cannot reach the helper from the website (Safari).
/// Built from the web project and copied into `capture/` before a release build; the repository
/// only holds a placeholder page.
#[derive(RustEmbed)]
#[folder = "capture/"]
struct Capture;

pub const RING_BYTES: usize = 8 * 1024 * 1024;
const POLL_EVERY: Duration = Duration::from_millis(500);
const RESUME_WAIT: Duration = Duration::from_secs(5);
const PING_EVERY: Duration = Duration::from_secs(20);
const REPLAY_CHUNK: usize = 500;

#[derive(Debug)]
struct Batch {
    file: String,
    header: Option<Vec<String>>,
    from: u64,
    lines: Vec<String>,
}

pub struct Shared {
    port: u16,
    token: String,
    /// Changes on every start, so a page can tell the helper was restarted (sequence numbers begin again).
    session: String,
    extra_origins: Vec<String>,
    /// Page settings handed to the capture page: pairing token, backend address, website address.
    page_meta: String,
    page_csp: String,
    ring: Mutex<Ring>,
    tx: broadcast::Sender<Arc<Batch>>,
}

impl Shared {
    pub fn new(
        port: u16,
        token: String,
        extra_origins: Vec<String>,
        backend: Option<String>,
        site: Option<String>,
    ) -> Arc<Self> {
        let (tx, _) = broadcast::channel(1024);
        let page_csp = page_csp(backend.as_deref());
        let page_meta = json!({"token": token, "backend": backend, "site": site}).to_string();
        let session = format!("{:016x}", rand::random::<u64>());
        Arc::new(Shared {
            port,
            token,
            session,
            extra_origins,
            page_meta,
            page_csp,
            ring: Mutex::new(Ring::new(RING_BYTES)),
            tx,
        })
    }

    fn origin_ok(&self, origin: &str) -> bool {
        let p = self.port;
        origin == format!("http://127.0.0.1:{p}")
            || origin == format!("http://localhost:{p}")
            || self.extra_origins.iter().any(|o| o == origin)
    }

    fn host_ok(&self, host: &str) -> bool {
        let p = self.port;
        host == format!("127.0.0.1:{p}")
            || host == format!("localhost:{p}")
            || host == format!("[::1]:{p}")
    }

    /// Takes new lines from the tailer's result into the ring and tells connected pages.
    fn ingest(&self, found: Vec<crate::tail::FileLines>) {
        let mut ring = self.ring.lock().expect("ring lock");
        for f in found {
            if let Some(h) = &f.header {
                ring.set_header(&f.file, h.clone());
            }
            let from = ring.push(&f.file, f.lines.clone());
            let _ = self.tx.send(Arc::new(Batch {
                file: f.file,
                header: f.header,
                from,
                lines: f.lines,
            }));
        }
    }
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Rejects requests whose Host is not this loopback address (DNS rebinding).
async fn check_host(State(s): State<Arc<Shared>>, req: Request, next: Next) -> Response {
    let ok = req
        .headers()
        .get(header::HOST)
        .and_then(|h| h.to_str().ok())
        .is_some_and(|h| s.host_ok(h));
    if ok {
        next.run(req).await
    } else {
        StatusCode::FORBIDDEN.into_response()
    }
}

#[derive(Deserialize)]
struct WsQuery {
    token: Option<String>,
}

async fn ws_handler(
    State(s): State<Arc<Shared>>,
    Query(q): Query<WsQuery>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Response {
    if let Some(origin) = headers.get(header::ORIGIN).and_then(|o| o.to_str().ok()) {
        if !s.origin_ok(origin) {
            return StatusCode::FORBIDDEN.into_response();
        }
    }
    match q.token {
        Some(t) if constant_time_eq(&t, &s.token) => {
            ws.on_upgrade(move |socket| session(socket, s))
        }
        _ => StatusCode::UNAUTHORIZED.into_response(),
    }
}

fn content_type(path: &str) -> &'static str {
    match path.rsplit('.').next().unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "woff2" => "font/woff2",
        _ => "application/octet-stream",
    }
}

/// `https://host/path` → `https://host`
pub fn origin_of(url: &str) -> Option<String> {
    let (scheme, rest) = url.split_once("://")?;
    let host = rest.split('/').next()?;
    (!host.is_empty()).then(|| format!("{scheme}://{host}"))
}

/// The capture page may talk to this helper and to the team-room service (also when that one is plain http/ws).
fn page_csp(backend: Option<&str>) -> String {
    let mut connect = String::from("'self' ws://127.0.0.1:* ws://localhost:* wss: https:");
    if let Some(origin) = backend.and_then(origin_of) {
        connect.push(' ');
        connect.push_str(&origin);
        if let Some(rest) = origin.strip_prefix("http://") {
            connect.push_str(&format!(" ws://{rest}"));
        }
    }
    format!("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src {connect}; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
}

fn asset(s: &Shared, path: &str) -> Response {
    let Some(file) = Capture::get(path) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let mut body = file.data.into_owned();
    if path == "index.html" {
        // The token goes into the page itself: it is only served to this computer's own address.
        let meta = s
            .page_meta
            .replace('&', "&amp;")
            .replace('"', "&quot;")
            .replace('<', "&lt;")
            .replace('>', "&gt;");
        let html = String::from_utf8_lossy(&body).replace(
            "<meta name=\"eve-helper\" content=\"\">",
            &format!("<meta name=\"eve-helper\" content=\"{meta}\">"),
        );
        body = html.into_bytes();
    }
    (
        [
            (header::CONTENT_TYPE, content_type(path)),
            (header::CONTENT_SECURITY_POLICY, s.page_csp.as_str()),
            (header::CACHE_CONTROL, "no-store"),
            (header::REFERRER_POLICY, "no-referrer"),
        ],
        body,
    )
        .into_response()
}

async fn index(State(s): State<Arc<Shared>>) -> Response {
    asset(&s, "index.html")
}

async fn static_file(State(s): State<Arc<Shared>>, Path(path): Path<String>) -> Response {
    if path.contains("..") {
        return StatusCode::NOT_FOUND.into_response();
    }
    asset(&s, &path)
}

pub fn router(shared: Arc<Shared>) -> Router {
    Router::new()
        .route("/", get(index))
        .route("/ws", get(ws_handler))
        .route("/{*path}", get(static_file))
        .layer(middleware::from_fn_with_state(shared.clone(), check_host))
        .with_state(shared)
}

async fn send(socket: &mut WebSocket, v: serde_json::Value) -> bool {
    socket.send(Message::text(v.to_string())).await.is_ok()
}

async fn send_lines(socket: &mut WebSocket, file: &str, from: u64, lines: &[String]) -> bool {
    for (i, chunk) in lines.chunks(REPLAY_CHUNK).enumerate() {
        let first = from + (i * REPLAY_CHUNK) as u64;
        if !send(
            socket,
            json!({"type": "lines", "file": file, "from": first, "lines": chunk}),
        )
        .await
        {
            return false;
        }
    }
    true
}

async fn session(mut socket: WebSocket, s: Arc<Shared>) {
    let hello = json!({"type": "hello", "v": 1, "app": "eve-helper", "version": env!("CARGO_PKG_VERSION"), "session": s.session});
    if !send(&mut socket, hello).await {
        return;
    }
    // The page says where it stopped, so a reconnect neither misses nor repeats lines.
    let after = match tokio::time::timeout(RESUME_WAIT, socket.recv()).await {
        Ok(Some(Ok(Message::Text(t)))) => match serde_json::from_str::<serde_json::Value>(&t) {
            Ok(v) if v["type"] == "resume" => v["after"].as_u64().unwrap_or(0),
            _ => return,
        },
        _ => return,
    };
    let (headers, entries, lost, oldest, mut rx) = {
        let ring = s.ring.lock().expect("ring lock");
        let rx = s.tx.subscribe();
        let (entries, lost) = ring.since(after);
        let oldest = entries.first().map(|e| e.seq).unwrap_or(0);
        let headers: Vec<(String, Vec<String>)> = ring
            .headers()
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect();
        (headers, entries, lost, oldest, rx)
    };
    for (file, lines) in headers {
        if !send(
            &mut socket,
            json!({"type": "header", "file": file, "lines": lines}),
        )
        .await
        {
            return;
        }
    }
    if lost && !send(&mut socket, json!({"type": "gap", "oldest": oldest})).await {
        return;
    }
    let mut i = 0;
    while i < entries.len() {
        let mut j = i + 1;
        while j < entries.len()
            && entries[j].file == entries[i].file
            && entries[j].seq == entries[j - 1].seq + 1
        {
            j += 1;
        }
        let lines: Vec<String> = entries[i..j].iter().map(|e| e.text.clone()).collect();
        if !send_lines(&mut socket, &entries[i].file, entries[i].seq, &lines).await {
            return;
        }
        i = j;
    }
    let mut ping = tokio::time::interval(PING_EVERY);
    loop {
        tokio::select! {
            batch = rx.recv() => match batch {
                Ok(b) => {
                    if let Some(h) = &b.header {
                        if !send(&mut socket, json!({"type": "header", "file": b.file, "lines": h})).await { return; }
                    }
                    if !b.lines.is_empty() && !send_lines(&mut socket, &b.file, b.from, &b.lines).await { return; }
                }
                // Too slow to keep up: close, the page reconnects and resumes from where it was.
                Err(_) => return,
            },
            msg = socket.recv() => match msg {
                Some(Ok(Message::Close(_))) | None | Some(Err(_)) => return,
                _ => {}
            },
            _ = ping.tick() => {
                if socket.send(Message::Ping(Vec::new().into())).await.is_err() { return; }
            }
        }
    }
}

/// Polls the Gamelogs folder forever and feeds the ring and the connected pages.
pub fn spawn_feeder(shared: Arc<Shared>, tailer: Tailer) {
    tokio::spawn(async move {
        let tailer = Arc::new(Mutex::new(tailer));
        let mut tick = tokio::time::interval(POLL_EVERY);
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            tick.tick().await;
            let t = tailer.clone();
            let result = tokio::task::spawn_blocking(move || {
                t.lock().expect("tailer lock").poll(SystemTime::now())
            })
            .await;
            match result {
                Ok(Ok(found)) if !found.is_empty() => shared.ingest(found),
                Ok(Err(e)) => eprintln!("cannot read the log folder: {e}"),
                _ => {}
            }
        }
    });
}

/// Starts serving on an already bound loopback listener.
pub async fn serve(listener: tokio::net::TcpListener, shared: Arc<Shared>) -> std::io::Result<()> {
    axum::serve(
        listener,
        router(shared).into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await
}

#[doc(hidden)]
pub fn ingest_for_test(shared: &Shared, found: Vec<crate::tail::FileLines>) {
    shared.ingest(found);
}
