//! `/v1/share/*` 接口。

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::{
    extract::{DefaultBodyLimit, Path, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use rand::RngExt;
use serde::{Deserialize, Serialize};
use utoipa::{OpenApi, ToSchema};

use crate::store::{now_s, ShareStore};

/// 允许保存的快照类型。不接受任意类型，免得被当成通用网盘。
pub const KINDS: &[&str] = &["appraisal"];
/// 一份快照序列化后的大小上限（字节）。
pub const MAX_SNAPSHOT_BYTES: usize = 1024 * 1024;
/// 快照 id 的长度（base62，约 71 位随机，猜不出来）。
const ID_LEN: usize = 12;
/// 浏览器 / 边缘缓存读取结果的时间。
const READ_MAX_AGE: i64 = 300;

const BASE62: &[u8] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

fn new_id() -> String {
    let mut rng = rand::rng();
    (0..ID_LEN)
        .map(|_| BASE62[rng.random_range(0..BASE62.len())] as char)
        .collect()
}

/// 内存里的固定窗口计数，重启清零。
pub struct Limiter {
    per_hour: usize,
    hits: Mutex<HashMap<String, Vec<i64>>>,
}

impl Limiter {
    pub fn new(per_hour: usize) -> Self {
        Self {
            per_hour,
            hits: Mutex::new(HashMap::new()),
        }
    }

    /// 记一次；超限返回 false。
    pub fn allow(&self, ip: &str, now: i64) -> bool {
        let mut hits = self
            .hits
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let since = now - 3600;
        if hits.len() > 10_000 {
            hits.retain(|_, times| times.iter().any(|time| *time > since));
        }
        let times = hits.entry(ip.to_owned()).or_default();
        times.retain(|time| *time > since);
        if times.len() >= self.per_hour {
            return false;
        }
        times.push(now);
        true
    }
}

pub struct ShareState {
    pub store: ShareStore,
    pub limiter: Limiter,
}

type Shared = State<Arc<ShareState>>;

fn error(status: StatusCode, message: &str) -> Response {
    (status, Json(serde_json::json!({ "error": message }))).into_response()
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct ShareCreateRequest {
    /// 快照类型，目前只有 `appraisal`
    pub kind: String,
    /// 快照内容（JSON 对象），序列化后不超过 1 MiB；后端原样保存，不解释
    #[schema(value_type = Object)]
    pub data: serde_json::Value,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ShareCreated {
    /// 12 位随机 id
    pub id: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ShareSnapshot {
    pub id: String,
    pub kind: String,
    /// 保存时间（秒级时间戳）
    pub created_at: i64,
    /// 过期时间（秒级时间戳）；没有配置保存天数时为空，此时只会因为存储超限被清除
    pub expires_at: Option<i64>,
    #[schema(value_type = Object)]
    pub data: serde_json::Value,
}

/// 保存一份分享快照，返回随机 id。快照不可修改、不可删除，再保存就是新的 id。
#[utoipa::path(
    post,
    path = "/v1/share/snapshots",
    request_body = ShareCreateRequest,
    responses(
        (status = 201, description = "已保存", body = ShareCreated),
        (status = 400, description = "bad_kind（类型不在允许列表里）或 bad_data（内容不是 JSON 对象）"),
        (status = 413, description = "too_large：快照超过 1 MiB"),
        (status = 429, description = "rate_limited：同一 IP 每小时的保存次数用完了（SHARE_PER_IP_PER_HOUR）"),
    )
)]
async fn create(
    State(state): Shared,
    headers: HeaderMap,
    Json(body): Json<ShareCreateRequest>,
) -> Response {
    if !KINDS.contains(&body.kind.as_str()) {
        return error(StatusCode::BAD_REQUEST, "bad_kind");
    }
    if !body.data.is_object() {
        return error(StatusCode::BAD_REQUEST, "bad_data");
    }
    let text = body.data.to_string();
    if text.len() > MAX_SNAPSHOT_BYTES {
        return error(StatusCode::PAYLOAD_TOO_LARGE, "too_large");
    }
    // 校验通过后才计数：被挡回的请求不占用保存次数
    let now = now_s();
    if !state
        .limiter
        .allow(&eve_core::net::client_ip(&headers), now)
    {
        let mut response = error(StatusCode::TOO_MANY_REQUESTS, "rate_limited");
        response
            .headers_mut()
            .insert(header::RETRY_AFTER, HeaderValue::from_static("600"));
        return response;
    }
    for _ in 0..8 {
        let id = new_id();
        match state.store.put(&id, &body.kind, &text, now).await {
            Ok(true) => return (StatusCode::CREATED, Json(ShareCreated { id })).into_response(),
            Ok(false) => {}
            Err(failure) => {
                tracing::warn!(target: "share", %failure, "cannot save snapshot");
                return error(StatusCode::INTERNAL_SERVER_ERROR, "database");
            }
        }
    }
    error(StatusCode::INTERNAL_SERVER_ERROR, "id_exhausted")
}

fn valid_id(id: &str) -> bool {
    id.len() == ID_LEN && id.bytes().all(|byte| byte.is_ascii_alphanumeric())
}

/// 读一份分享快照。
#[utoipa::path(
    get,
    path = "/v1/share/snapshots/{id}",
    params(("id" = String, Path, description = "保存时返回的 12 位 id")),
    responses(
        (status = 200, description = "快照", body = ShareSnapshot),
        (status = 404, description = "没有这个 id、已过期或已被清除"),
    )
)]
async fn read(State(state): Shared, Path(id): Path<String>) -> Response {
    if !valid_id(&id) {
        return error(StatusCode::NOT_FOUND, "not_found");
    }
    let now = now_s();
    match state.store.get(&id, now).await {
        Ok(Some(snapshot)) => {
            let Ok(data) = serde_json::from_str(&snapshot.data) else {
                return error(StatusCode::NOT_FOUND, "not_found");
            };
            let expires_at = state
                .store
                .ttl_seconds()
                .map(|ttl| snapshot.created_at + ttl);
            // 有保存期限时，缓存不能超过剩余时间
            let max_age = expires_at.map_or(READ_MAX_AGE, |at| (at - now).clamp(0, READ_MAX_AGE));
            let mut response = Json(ShareSnapshot {
                id,
                kind: snapshot.kind,
                created_at: snapshot.created_at,
                expires_at,
                data,
            })
            .into_response();
            if let Ok(value) = HeaderValue::from_str(&format!("public, max-age={max_age}")) {
                response.headers_mut().insert(header::CACHE_CONTROL, value);
            }
            response
        }
        Ok(None) => {
            let mut response = error(StatusCode::NOT_FOUND, "not_found");
            response
                .headers_mut()
                .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
            response
        }
        Err(failure) => {
            tracing::warn!(target: "share", %failure, "cannot read snapshot");
            error(StatusCode::INTERNAL_SERVER_ERROR, "database")
        }
    }
}

pub fn routes(state: Arc<ShareState>) -> Router {
    Router::new()
        .route("/snapshots", post(create))
        .route("/snapshots/{id}", get(read))
        // 请求体上限比快照上限略大一点，超了在解析前就拒绝
        .layer(DefaultBodyLimit::max(MAX_SNAPSHOT_BYTES + 4096))
        .with_state(state)
}

#[derive(OpenApi)]
#[openapi(
    paths(create, read),
    components(schemas(ShareCreateRequest, ShareCreated, ShareSnapshot))
)]
pub struct ShareApi;
