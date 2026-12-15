//! 房间中心（Hub）、REST 接口与 WebSocket 连接处理。

use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::extract::ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Path, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use rand::RngExt;
use serde::{Deserialize, Serialize};
use tracing::{debug, info};
use utoipa::{OpenApi, ToSchema};

use crate::protocol::{
    ClientMsg, Detail, MemberRow, ServerMsg, Snapshot, MAX_MESSAGE_BYTES, PROTOCOL_VERSION,
};
use crate::room::{delta, Reject, Room};

const CODE_ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
pub const MAX_ROOM_SECS: i64 = 6 * 3600;
pub const IDLE_SECS: i64 = 30 * 60;
const MAX_BINS_PER_MESSAGE: usize = 40;
const MAX_CHARS_PER_CONN: usize = 16;
/// 每连接的令牌桶：容量 30 条、每秒补 2 条（稳态上传是每秒 1 条，掉线重连时允许快速补发）。
const BUCKET_CAP: f64 = 30.0;
const BUCKET_REFILL: f64 = 2.0;

pub fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_secs()).unwrap_or(0))
}

#[derive(Debug, Clone)]
pub struct Limits {
    pub max_rooms: usize,
    pub max_members: usize,
    pub conns_per_ip: usize,
    pub rooms_per_ip_per_hour: usize,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            max_rooms: 200,
            max_members: 256,
            conns_per_ip: 32,
            rooms_per_ip_per_hour: 10,
        }
    }
}

struct RoomEntry {
    room: Mutex<Room>,
    host_token: String,
    closed: AtomicBool,
}

#[derive(Default)]
struct IpState {
    conns: HashMap<String, usize>,
    creations: HashMap<String, Vec<i64>>,
}

#[derive(Default)]
struct Stats {
    msgs_in: AtomicU64,
    bytes_in: AtomicU64,
    msgs_out: AtomicU64,
    bytes_out: AtomicU64,
}

pub struct Hub {
    rooms: Mutex<HashMap<String, Arc<RoomEntry>>>,
    ip: Mutex<IpState>,
    limits: Limits,
    stats: Stats,
}

fn random_string(alphabet: &[u8], n: usize) -> String {
    let mut rng = rand::rng();
    (0..n)
        .map(|_| alphabet[rng.random_range(0..alphabet.len())] as char)
        .collect()
}

fn client_ip(headers: &HeaderMap) -> String {
    // 部署在 Cloudflare 隧道后面，取 CF-Connecting-IP；没有时取 X-Forwarded-For 的第一项，再没有就共用一个桶（更严格）。
    let pick = |name: &str| {
        headers
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(|v| v.split(',').next().unwrap_or("").trim().to_owned())
    };
    pick("cf-connecting-ip")
        .or_else(|| pick("x-forwarded-for"))
        .filter(|s| s.parse::<IpAddr>().is_ok())
        .unwrap_or_else(|| "unknown".to_owned())
}

impl Hub {
    pub fn new(limits: Limits) -> Self {
        Self {
            rooms: Mutex::new(HashMap::new()),
            ip: Mutex::new(IpState::default()),
            limits,
            stats: Stats::default(),
        }
    }

    pub fn from_env() -> Self {
        let mut limits = Limits::default();
        if let Some(n) = std::env::var("RELAY_MAX_ROOMS")
            .ok()
            .and_then(|v| v.trim().parse().ok())
        {
            limits.max_rooms = n;
        }
        if let Some(n) = std::env::var("RELAY_MAX_MEMBERS")
            .ok()
            .and_then(|v| v.trim().parse().ok())
        {
            limits.max_members = n;
        }
        Self::new(limits)
    }

    pub fn create(&self, ip: &str, now: i64) -> Result<(String, String), &'static str> {
        {
            let mut st = self.ip.lock().expect("ip lock");
            let list = st.creations.entry(ip.to_owned()).or_default();
            list.retain(|t| now - t < 3600);
            if list.len() >= self.limits.rooms_per_ip_per_hour {
                return Err("rate");
            }
            list.push(now);
        }
        let mut rooms = self.rooms.lock().expect("rooms lock");
        if rooms.len() >= self.limits.max_rooms {
            return Err("full");
        }
        let code = loop {
            let c = random_string(CODE_ALPHABET, 8);
            if !rooms.contains_key(&c) {
                break c;
            }
        };
        let token = random_string(
            b"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
            32,
        );
        rooms.insert(
            code.clone(),
            Arc::new(RoomEntry {
                room: Mutex::new(Room::new(now, self.limits.max_members)),
                host_token: token.clone(),
                closed: AtomicBool::new(false),
            }),
        );
        info!(target: "relay", "room created");
        Ok((code, token))
    }

    fn get(&self, code: &str) -> Option<Arc<RoomEntry>> {
        self.rooms
            .lock()
            .expect("rooms lock")
            .get(&code.to_ascii_uppercase())
            .cloned()
    }

    fn acquire(&self, ip: &str) -> bool {
        let mut st = self.ip.lock().expect("ip lock");
        let n = st.conns.entry(ip.to_owned()).or_insert(0);
        if *n >= self.limits.conns_per_ip {
            return false;
        }
        *n += 1;
        true
    }

    fn release(&self, ip: &str) {
        let mut st = self.ip.lock().expect("ip lock");
        if let Some(n) = st.conns.get_mut(ip) {
            *n = n.saturating_sub(1);
            if *n == 0 {
                st.conns.remove(ip);
            }
        }
    }

    /// 关掉空闲和超时的房间。
    pub fn sweep(&self, now: i64) -> usize {
        let mut rooms = self.rooms.lock().expect("rooms lock");
        let dead: Vec<String> = rooms
            .iter()
            .filter(|(_, e)| {
                let r = e.room.lock().expect("room lock");
                e.closed.load(Ordering::Relaxed)
                    || now - r.last_activity > IDLE_SECS
                    || now - r.created > MAX_ROOM_SECS
            })
            .map(|(k, _)| k.clone())
            .collect();
        for k in &dead {
            if let Some(e) = rooms.remove(k) {
                e.closed.store(true, Ordering::Relaxed);
            }
        }
        dead.len()
    }

    pub async fn sweep_loop(&self) {
        let mut tick = tokio::time::interval(Duration::from_secs(30));
        loop {
            tick.tick().await;
            let n = self.sweep(now_secs());
            if n > 0 {
                info!(target: "relay", closed = n, "rooms closed");
            }
        }
    }

    pub fn status(&self) -> serde_json::Value {
        let rooms = self.rooms.lock().expect("rooms lock");
        let members: usize = rooms
            .values()
            .map(|e| e.room.lock().expect("room lock").member_count())
            .sum();
        let conns: usize = self.ip.lock().expect("ip lock").conns.values().sum();
        serde_json::json!({
            "rooms": rooms.len(),
            "members": members,
            "connections": conns,
            "msgsIn": self.stats.msgs_in.load(Ordering::Relaxed),
            "bytesIn": self.stats.bytes_in.load(Ordering::Relaxed),
            "msgsOut": self.stats.msgs_out.load(Ordering::Relaxed),
            "bytesOut": self.stats.bytes_out.load(Ordering::Relaxed),
        })
    }
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreatedRoom {
    /// 8 位房间码（A–Z、2–7），队员凭它加入
    pub code: String,
    /// 房主令牌，只用于踢人和关房，请妥善保管
    pub host_token: String,
    pub max_seconds: i64,
    pub idle_seconds: i64,
    pub max_members: usize,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct RoomInfo {
    pub members: usize,
    pub age_seconds: i64,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct KickRequest {
    /// 要踢出的角色键
    pub char: String,
}

#[utoipa::path(post, path = "/v1/relay/rooms", responses((status = 201, body = CreatedRoom), (status = 429, description = "建房过于频繁或房间已满")))]
async fn create_room(State(hub): State<Arc<Hub>>, headers: HeaderMap) -> Response {
    match hub.create(&client_ip(&headers), now_secs()) {
        Ok((code, host_token)) => (
            StatusCode::CREATED,
            Json(CreatedRoom {
                code,
                host_token,
                max_seconds: MAX_ROOM_SECS,
                idle_seconds: IDLE_SECS,
                max_members: hub.limits.max_members,
            }),
        )
            .into_response(),
        Err(_) => StatusCode::TOO_MANY_REQUESTS.into_response(),
    }
}

#[utoipa::path(get, path = "/v1/relay/rooms/{code}", params(("code" = String, Path)), responses((status = 200, body = RoomInfo), (status = 404)))]
async fn room_info(State(hub): State<Arc<Hub>>, Path(code): Path<String>) -> Response {
    match hub.get(&code) {
        Some(e) => {
            let r = e.room.lock().expect("room lock");
            Json(RoomInfo {
                members: r.member_count(),
                age_seconds: now_secs() - r.created,
            })
            .into_response()
        }
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

fn authorized(entry: &RoomEntry, headers: &HeaderMap) -> bool {
    headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .is_some_and(|t| {
            t.len() == entry.host_token.len()
                && t.bytes()
                    .zip(entry.host_token.bytes())
                    .fold(0, |a, (x, y)| a | (x ^ y))
                    == 0
        })
}

#[utoipa::path(post, path = "/v1/relay/rooms/{code}/kick", params(("code" = String, Path)), request_body = KickRequest, responses((status = 204), (status = 401), (status = 404)))]
async fn kick(
    State(hub): State<Arc<Hub>>,
    Path(code): Path<String>,
    headers: HeaderMap,
    Json(body): Json<KickRequest>,
) -> StatusCode {
    let Some(e) = hub.get(&code) else {
        return StatusCode::NOT_FOUND;
    };
    if !authorized(&e, &headers) {
        return StatusCode::UNAUTHORIZED;
    }
    e.room.lock().expect("room lock").kick(&body.char);
    StatusCode::NO_CONTENT
}

#[utoipa::path(post, path = "/v1/relay/rooms/{code}/close", params(("code" = String, Path)), responses((status = 204), (status = 401), (status = 404)))]
async fn close(
    State(hub): State<Arc<Hub>>,
    Path(code): Path<String>,
    headers: HeaderMap,
) -> StatusCode {
    let Some(e) = hub.get(&code) else {
        return StatusCode::NOT_FOUND;
    };
    if !authorized(&e, &headers) {
        return StatusCode::UNAUTHORIZED;
    }
    e.closed.store(true, Ordering::Relaxed);
    hub.sweep(now_secs());
    StatusCode::NO_CONTENT
}

/// WebSocket：上传端先发 `hello` 再发 `bins`；观看端发 `sub`。协议见 `protocol`。
#[utoipa::path(get, path = "/v1/relay/rooms/{code}/ws", params(("code" = String, Path)), responses((status = 101, description = "升级为 WebSocket"), (status = 404), (status = 429)))]
async fn ws_route(
    State(hub): State<Arc<Hub>>,
    Path(code): Path<String>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Response {
    let Some(entry) = hub.get(&code) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let ip = client_ip(&headers);
    if !hub.acquire(&ip) {
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    }
    let code = code.to_ascii_uppercase();
    ws.max_message_size(MAX_MESSAGE_BYTES * 2)
        .max_frame_size(MAX_MESSAGE_BYTES * 2)
        .on_upgrade(move |socket| async move {
            run(socket, Arc::clone(&hub), entry, &code).await;
            hub.release(&ip);
        })
}

#[derive(OpenApi)]
#[openapi(
    paths(create_room, room_info, kick, close, ws_route),
    components(schemas(CreatedRoom, RoomInfo, KickRequest))
)]
pub struct RelayApi;

pub fn routes(hub: Arc<Hub>) -> Router {
    Router::new()
        .route("/rooms", post(create_room))
        .route("/rooms/{code}", get(room_info))
        .route("/rooms/{code}/kick", post(kick))
        .route("/rooms/{code}/close", post(close))
        .route("/rooms/{code}/ws", get(ws_route))
        .with_state(hub)
}

struct Viewer {
    every: u32,
    detail: Detail,
    prev: Option<HashMap<String, MemberRow>>,
    prev_snap: Option<Arc<Snapshot>>,
}

async fn send(socket: &mut WebSocket, hub: &Hub, text: String) -> bool {
    hub.stats.msgs_out.fetch_add(1, Ordering::Relaxed);
    hub.stats
        .bytes_out
        .fetch_add(text.len() as u64, Ordering::Relaxed);
    socket.send(Message::Text(text.into())).await.is_ok()
}

async fn fail(socket: &mut WebSocket, hub: &Hub, code: &str) {
    let text = serde_json::to_string(&ServerMsg::Error { code }).unwrap_or_default();
    let _ = send(socket, hub, text).await;
    let _ = socket
        .send(Message::Close(Some(CloseFrame {
            code: 1008,
            reason: code.to_owned().into(),
        })))
        .await;
}

async fn run(mut socket: WebSocket, hub: Arc<Hub>, entry: Arc<RoomEntry>, code: &str) {
    let welcome = serde_json::to_string(&ServerMsg::Welcome {
        v: PROTOCOL_VERSION,
        room: code,
    })
    .unwrap_or_default();
    if !send(&mut socket, &hub, welcome).await {
        return;
    }
    let mut chars: Vec<String> = Vec::new();
    let mut viewer: Option<Viewer> = None;
    let mut tick = tokio::time::interval(Duration::from_secs(1));
    let mut ticks: u64 = 0;
    let mut bucket = BUCKET_CAP;
    let mut last_refill = tokio::time::Instant::now();
    loop {
        tokio::select! {
            msg = socket.recv() => {
                let Some(Ok(msg)) = msg else { break };
                let text = match msg {
                    Message::Text(t) => t,
                    Message::Close(_) => break,
                    Message::Ping(_) | Message::Pong(_) => continue,
                    Message::Binary(_) => { fail(&mut socket, &hub, "bad-message").await; break }
                };
                hub.stats.msgs_in.fetch_add(1, Ordering::Relaxed);
                hub.stats.bytes_in.fetch_add(text.len() as u64, Ordering::Relaxed);
                let nowi = tokio::time::Instant::now();
                bucket = (bucket + nowi.duration_since(last_refill).as_secs_f64() * BUCKET_REFILL).min(BUCKET_CAP);
                last_refill = nowi;
                if bucket < 1.0 { fail(&mut socket, &hub, "too-fast").await; break }
                bucket -= 1.0;
                if text.len() > MAX_MESSAGE_BYTES { fail(&mut socket, &hub, "too-large").await; break }
                let Ok(parsed) = serde_json::from_str::<ClientMsg>(&text) else { fail(&mut socket, &hub, "bad-message").await; break };
                match parsed {
                    ClientMsg::Hello { v, chars: list, .. } => {
                        if v != PROTOCOL_VERSION { fail(&mut socket, &hub, "version").await; break }
                        let now = now_secs();
                        let bad = {
                            let mut room = entry.room.lock().expect("room lock");
                            let mut bad = None;
                            for c in list.iter().take(MAX_CHARS_PER_CONN) {
                                match room.join(&c.char, c.name.as_deref().unwrap_or(""), now) {
                                    Ok(()) => { if !chars.contains(&c.char) { chars.push(c.char.clone()); } }
                                    Err(Reject::Full) => { bad = Some("full"); break }
                                    Err(Reject::Banned) => { bad = Some("banned"); break }
                                    Err(_) => { bad = Some("bad-message"); break }
                                }
                            }
                            bad
                        };
                        if let Some(code) = bad { fail(&mut socket, &hub, code).await; break }
                    }
                    ClientMsg::Bins { bins } => {
                        if chars.is_empty() || bins.len() > MAX_BINS_PER_MESSAGE { fail(&mut socket, &hub, "bad-message").await; break }
                        let now = now_secs();
                        let mut acks: Vec<(String, u64)> = Vec::new();
                        {
                            let mut room = entry.room.lock().expect("room lock");
                            for b in &bins {
                                if !chars.contains(&b.char) { continue }
                                let up_to = match room.push(b, now) {
                                    Ok(s) => s,
                                    Err(Reject::Duplicate) => room.last_seq(&b.char),
                                    Err(_) => continue,
                                };
                                match acks.iter_mut().find(|(c, _)| *c == b.char) {
                                    Some(a) => a.1 = a.1.max(up_to),
                                    None => acks.push((b.char.clone(), up_to)),
                                }
                            }
                        }
                        for (c, up_to) in acks {
                            let text = serde_json::to_string(&ServerMsg::Ack { char: &c, up_to }).unwrap_or_default();
                            if !send(&mut socket, &hub, text).await { return }
                        }
                    }
                    ClientMsg::Gap { char, from_t, to_t } => debug!(target: "relay", %char, from_t, to_t, "client reported a data gap"),
                    ClientMsg::Sub { every, detail } => {
                        viewer = Some(Viewer { every: every.clamp(1, 10), detail, prev: None, prev_snap: None });
                        ticks = 0;
                        if !push_snapshot(&mut socket, &hub, &entry, viewer.as_mut().expect("viewer set")).await { break }
                    }
                }
            }
            _ = tick.tick() => {
                ticks += 1;
                if entry.closed.load(Ordering::Relaxed) { fail(&mut socket, &hub, "closed").await; break }
                let banned = !chars.is_empty() && {
                    let room = entry.room.lock().expect("room lock");
                    chars.iter().any(|c| room.is_banned(c))
                };
                if banned { fail(&mut socket, &hub, "banned").await; break }
                if ticks.is_multiple_of(30) && socket.send(Message::Ping(Vec::new().into())).await.is_err() { break }
                if let Some(v) = viewer.as_mut() {
                    if ticks.is_multiple_of(u64::from(v.every)) && !push_snapshot(&mut socket, &hub, &entry, v).await { break }
                }
            }
        }
    }
}

async fn push_snapshot(
    socket: &mut WebSocket,
    hub: &Hub,
    entry: &RoomEntry,
    v: &mut Viewer,
) -> bool {
    let (rows, snap) = entry.room.lock().expect("room lock").snapshot(now_secs());
    let team = v.detail == Detail::Team;
    let empty = HashMap::new();
    let out = delta(
        &snap,
        v.prev_snap
            .as_deref()
            .map(|p| (v.prev.as_ref().unwrap_or(&empty), p)),
        team,
    );
    let unchanged = v.prev_snap.is_some()
        && out.members.is_empty()
        && out.removed.is_empty()
        && out.targets.is_none()
        && out.ctl.is_none()
        && out.dry.is_none()
        && out.energy.is_none()
        && v.prev_snap.as_ref().is_some_and(|p| {
            p.focus == snap.focus
                && p.team_dps == snap.team_dps
                && p.team_hps30 == snap.team_hps30
                && p.team_cap == snap.team_cap
        });
    if !team {
        v.prev = Some(rows.iter().map(|r| (r.char.clone(), r.clone())).collect());
    }
    v.prev_snap = Some(Arc::clone(&snap));
    if unchanged {
        return true;
    }
    send(socket, hub, serde_json::to_string(&out).unwrap_or_default()).await
}
