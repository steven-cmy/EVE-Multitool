//! 只读运维接口：最近日志 + 各模块状态，用 `ADMIN_TOKEN` 保护。
//! 没设置令牌就不挂载。令牌只通过 `Authorization: Bearer` 传，不进查询串、不写日志。

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use std::time::Instant;

use axum::{
    extract::{Query, Request, State},
    http::{header, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use eve_core::logbuf::{self, LogBuffer, LogQuery};
use eve_core::{Ctx, Secret, StatusFn};
use serde::{Deserialize, Serialize};
use tracing::warn;
use utoipa::{IntoParams, OpenApi, ToSchema};

/// 令牌至少这么长，太短的当作没设置，避免配成弱口令暴露出去。
pub const MIN_TOKEN_LEN: usize = 24;
/// 每分钟最多处理的请求数（含认证失败的），防止暴力猜测和刷接口。
const MAX_PER_MINUTE: usize = 60;

pub struct AdminState {
    token: Secret,
    logs: Arc<LogBuffer>,
    statuses: BTreeMap<String, StatusFn>,
    ctx_summary: serde_json::Value,
    daily_check_minute: u32,
    started_at: Instant,
    hits: Mutex<std::collections::VecDeque<Instant>>,
}

type Shared = State<Arc<AdminState>>;

impl AdminState {
    pub fn new(
        token: Secret,
        logs: Arc<LogBuffer>,
        statuses: BTreeMap<String, StatusFn>,
        ctx: &Ctx,
    ) -> Self {
        Self {
            token,
            logs,
            statuses,
            ctx_summary: serde_json::json!({
                "version": ctx.version,
                "build": ctx.build,
                "tenant": ctx.config.tenant,
                "modules": ctx.mounted,
            }),
            daily_check_minute: ctx.config.daily_check_minute,
            started_at: ctx.started_at,
            hits: Mutex::new(std::collections::VecDeque::new()),
        }
    }

    /// 滑动窗口限速：一分钟内超过上限就拒绝。
    fn allow(&self) -> bool {
        let now = Instant::now();
        let mut hits = self.hits.lock().expect("admin hits lock");
        while hits
            .front()
            .is_some_and(|at| now.duration_since(*at).as_secs() >= 60)
        {
            hits.pop_front();
        }
        if hits.len() >= MAX_PER_MINUTE {
            return false;
        }
        hits.push_back(now);
        true
    }
}

/// 常量时间比较，不因为前缀相同而更快返回。
pub fn tokens_match(expected: &str, given: &str) -> bool {
    let expected = expected.as_bytes();
    let given = given.as_bytes();
    let mut diff = expected.len() ^ given.len();
    for index in 0..expected.len().max(given.len()) {
        let a = expected.get(index).copied().unwrap_or(0);
        let b = given.get(index).copied().unwrap_or(0);
        diff |= usize::from(a ^ b);
    }
    diff == 0
}

fn bearer(request: &Request) -> Option<&str> {
    request
        .headers()
        .get(header::AUTHORIZATION)?
        .to_str()
        .ok()?
        .strip_prefix("Bearer ")
}

async fn guard(State(state): Shared, request: Request, next: Next) -> Response {
    if !state.allow() {
        warn!(target: "admin", "admin rate limit exceeded");
        return (
            StatusCode::TOO_MANY_REQUESTS,
            [(header::RETRY_AFTER, "60")],
            Json(serde_json::json!({ "error": "too many requests" })),
        )
            .into_response();
    }
    let ok = bearer(&request).is_some_and(|given| tokens_match(state.token.expose(), given));
    if !ok {
        warn!(target: "admin", "admin request rejected");
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "unauthorized" })),
        )
            .into_response();
    }
    let mut response = next.run(request).await;
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, "no-store".parse().expect("static"));
    response
}

#[derive(Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct AdminStatus {
    pub version: String,
    pub build: String,
    pub tenant: String,
    pub modules: Vec<String>,
    pub uptime_seconds: u64,
    pub log_buffer: LogBufferInfo,
    /// 各模块自己报告的状态，键是模块 id
    #[schema(value_type = Object)]
    pub module_status: BTreeMap<String, serde_json::Value>,
    /// 每日维护任务：统一的检查时间（UTC `HH:MM`）和每个任务的上次结果、下次时间
    #[schema(value_type = Object)]
    pub daily: serde_json::Value,
}

#[derive(Serialize, ToSchema)]
pub struct LogBufferInfo {
    pub len: usize,
    pub capacity: usize,
}

#[utoipa::path(
    get,
    path = "/v1/admin/status",
    responses((status = 200, description = "版本、运行时间和各模块状态", body = AdminStatus), (status = 401, description = "令牌不对")),
    security(("bearer" = []))
)]
async fn status(State(state): Shared) -> Json<AdminStatus> {
    let mut module_status = BTreeMap::new();
    for (id, provider) in &state.statuses {
        module_status.insert(id.clone(), provider().await);
    }
    let summary = &state.ctx_summary;
    Json(AdminStatus {
        version: summary["version"].as_str().unwrap_or_default().to_owned(),
        build: summary["build"].as_str().unwrap_or_default().to_owned(),
        tenant: summary["tenant"].as_str().unwrap_or_default().to_owned(),
        modules: summary["modules"]
            .as_array()
            .map(|list| {
                list.iter()
                    .filter_map(|id| id.as_str().map(str::to_owned))
                    .collect()
            })
            .unwrap_or_default(),
        uptime_seconds: state.started_at.elapsed().as_secs(),
        log_buffer: LogBufferInfo {
            len: state.logs.len(),
            capacity: state.logs.capacity(),
        },
        module_status,
        daily: eve_core::daily::status_json(state.daily_check_minute),
    })
}

#[derive(Deserialize, IntoParams)]
pub struct LogParams {
    /// 最低级别：error、warn、info、debug
    level: Option<String>,
    /// 消息或字段里包含的文字（不区分大小写）
    q: Option<String>,
    /// 只要最近 N 秒内的
    since_s: Option<u64>,
    /// 返回条数，默认 200，最多 1000
    limit: Option<usize>,
}

#[derive(Serialize, ToSchema)]
pub struct LogList {
    pub entries: Vec<LogLine>,
}

#[derive(Serialize, ToSchema)]
pub struct LogLine {
    /// 毫秒时间戳
    pub ts: i64,
    pub level: String,
    pub target: String,
    pub message: String,
    #[schema(value_type = Object)]
    pub fields: serde_json::Map<String, serde_json::Value>,
}

#[utoipa::path(
    get,
    path = "/v1/admin/logs",
    params(LogParams),
    responses((status = 200, description = "符合条件的最近日志，从旧到新", body = LogList), (status = 401, description = "令牌不对")),
    security(("bearer" = []))
)]
async fn logs(State(state): Shared, Query(params): Query<LogParams>) -> Json<LogList> {
    let now_ms = i64::try_from(
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |elapsed| elapsed.as_millis()),
    )
    .unwrap_or(0);
    let query = LogQuery {
        min_level: params.level,
        contains: params.q,
        since_ms: params
            .since_s
            .map(|seconds| now_ms - i64::try_from(seconds).unwrap_or(0).saturating_mul(1000)),
        limit: params.limit.unwrap_or(200).min(logbuf::MAX_LIMIT),
    };
    Json(LogList {
        entries: state
            .logs
            .query(&query)
            .into_iter()
            .map(|entry| LogLine {
                ts: entry.ts,
                level: entry.level,
                target: entry.target,
                message: entry.message,
                fields: entry.fields,
            })
            .collect(),
    })
}

pub fn routes(state: Arc<AdminState>) -> Router {
    Router::new()
        .route("/status", get(status))
        .route("/logs", get(logs))
        .layer(middleware::from_fn_with_state(Arc::clone(&state), guard))
        .with_state(state)
}

#[derive(OpenApi)]
#[openapi(
    paths(status, logs),
    components(schemas(AdminStatus, LogBufferInfo, LogList, LogLine)),
    modifiers(&BearerScheme)
)]
pub struct AdminApi;

struct BearerScheme;

impl utoipa::Modify for BearerScheme {
    fn modify(&self, openapi: &mut utoipa::openapi::OpenApi) {
        use utoipa::openapi::security::{HttpAuthScheme, HttpBuilder, SecurityScheme};
        openapi
            .components
            .get_or_insert_with(Default::default)
            .add_security_scheme(
                "bearer",
                SecurityScheme::Http(HttpBuilder::new().scheme(HttpAuthScheme::Bearer).build()),
            );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_comparison() {
        assert!(tokens_match("abc", "abc"));
        assert!(!tokens_match("abc", "abd"));
        assert!(!tokens_match("abc", "abcd"));
        assert!(!tokens_match("abc", ""));
    }
}
