//! `/v1/esi/*` 接口。

use std::sync::Arc;
use std::time::{Duration, SystemTime};

use axum::{
    extract::State,
    http::{header, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use tokio::sync::Mutex;
use tracing::{info, warn};
use utoipa::OpenApi;

use crate::client::{UpstreamClient, UpstreamError};
use crate::names::{NameCache, NameRow, MAX_IDS};

/// 上游挂了时，最多还用过期这么久的旧数据
const STALE_LIMIT: Duration = Duration::from_secs(24 * 3600);
/// 上游没给 Expires 时的缓存时长
const DEFAULT_TTL: Duration = Duration::from_secs(3600);
const MIN_TTL: Duration = Duration::from_secs(30);

struct Cached {
    body: Arc<Vec<u8>>,
    fetched_at: SystemTime,
    expires: SystemTime,
}

pub struct EsiState {
    client: UpstreamClient,
    industry: Mutex<Option<Cached>>,
    names: NameCache,
}

impl EsiState {
    pub fn new(client: UpstreamClient) -> Self {
        Self {
            client,
            industry: Mutex::new(None),
            names: NameCache::default(),
        }
    }

    pub async fn status(&self) -> serde_json::Value {
        let now = SystemTime::now();
        let industry = self.industry.lock().await;
        serde_json::json!({
            "industrySystems": industry.as_ref().map(|cached| serde_json::json!({
                "bytes": cached.body.len(),
                "ageSeconds": now.duration_since(cached.fetched_at).map_or(0, |d| d.as_secs()),
                "expiresInSeconds": cached.expires.duration_since(now).map_or(0, |d| d.as_secs()),
            })),
            "namesCached": self.names.len(),
        })
    }

    /// 成本指数：没过期直接给；过期了去上游取（同一时刻只有一个请求在取，其余等它）；
    /// 取不到就用旧的。
    async fn industry_systems(&self) -> Result<(Arc<Vec<u8>>, Duration), StatusCode> {
        let mut slot = self.industry.lock().await;
        let now = SystemTime::now();
        if let Some(cached) = slot.as_ref() {
            if let Ok(left) = cached.expires.duration_since(now) {
                return Ok((Arc::clone(&cached.body), left));
            }
        }
        match self.client.get("/industry/systems/").await {
            Ok(upstream) => {
                let expires = upstream
                    .expires
                    .unwrap_or(now + DEFAULT_TTL)
                    .max(now + MIN_TTL);
                let body = Arc::new(upstream.body);
                info!(bytes = body.len(), "industry systems refreshed");
                *slot = Some(Cached {
                    body: Arc::clone(&body),
                    fetched_at: now,
                    expires,
                });
                Ok((body, expires.duration_since(now).unwrap_or_default()))
            }
            Err(error) => {
                warn!(%error, "industry systems refresh failed");
                match slot.as_ref() {
                    Some(cached)
                        if now.duration_since(cached.fetched_at).unwrap_or_default()
                            < STALE_LIMIT =>
                    {
                        // 旧数据只给一小会儿，免得下游把它当新的缓存很久
                        Ok((Arc::clone(&cached.body), MIN_TTL))
                    }
                    _ if matches!(error, UpstreamError::Busy(_)) => {
                        Err(StatusCode::SERVICE_UNAVAILABLE)
                    }
                    _ => Err(StatusCode::BAD_GATEWAY),
                }
            }
        }
    }
}

fn json_response(body: Vec<u8>, max_age: Duration) -> Response {
    let mut response = (StatusCode::OK, body).into_response();
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json"),
    );
    if let Ok(value) = HeaderValue::from_str(&format!(
        "public, max-age={}, s-maxage={}",
        max_age.as_secs(),
        max_age.as_secs()
    )) {
        headers.insert(header::CACHE_CONTROL, value);
    }
    if let Ok(value) = HeaderValue::from_str(&httpdate::fmt_http_date(SystemTime::now() + max_age))
    {
        headers.insert(header::EXPIRES, value);
    }
    response
}

/// 各星系的工业成本指数，原样转发 ESI 的 `/industry/systems/`。
#[utoipa::path(
    get,
    path = "/v1/esi/industry/systems",
    responses((status = 200, description = "ESI 的星系成本指数数组", body = Vec<serde_json::Value>), (status = 502, description = "上游取不到且没有可用的旧数据"))
)]
async fn industry_systems(State(state): State<Arc<EsiState>>) -> Response {
    match state.industry_systems().await {
        Ok((body, max_age)) => json_response(body.as_ref().clone(), max_age),
        Err(status) => (
            status,
            Json(serde_json::json!({ "error": "esi unavailable" })),
        )
            .into_response(),
    }
}

/// 批量解析名称：请求体是 id 数组（最多 1000 个），不存在的 id 不在结果里。
#[utoipa::path(
    post,
    path = "/v1/esi/universe/names",
    request_body = Vec<i64>,
    responses((status = 200, description = "名称列表", body = Vec<NameRow>), (status = 400, description = "id 不合法或太多"), (status = 502, description = "上游取不到"))
)]
async fn universe_names(State(state): State<Arc<EsiState>>, Json(ids): Json<Vec<i64>>) -> Response {
    let mut ids: Vec<i64> = ids;
    ids.sort_unstable();
    ids.dedup();
    if ids.is_empty() || ids.len() > MAX_IDS || ids.iter().any(|id| *id <= 0) {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "send 1 to 1000 positive ids" })),
        )
            .into_response();
    }
    match state.names.resolve(&state.client, &ids).await {
        Ok(rows) => {
            let mut response = Json(rows).into_response();
            response
                .headers_mut()
                .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
            response
        }
        Err(error) => {
            warn!(%error, "names lookup failed");
            let (status, retry) = match error {
                UpstreamError::Busy(seconds) => (StatusCode::SERVICE_UNAVAILABLE, Some(seconds)),
                _ => (StatusCode::BAD_GATEWAY, None),
            };
            let mut response = (
                status,
                Json(serde_json::json!({ "error": "esi unavailable" })),
            )
                .into_response();
            if let Some(value) = retry.and_then(|s| HeaderValue::from_str(&s.to_string()).ok()) {
                response.headers_mut().insert(header::RETRY_AFTER, value);
            }
            response
        }
    }
}

pub fn routes(state: Arc<EsiState>) -> Router {
    Router::new()
        .route("/industry/systems", get(industry_systems))
        .route("/universe/names", post(universe_names))
        .with_state(state)
}

#[derive(OpenApi)]
#[openapi(paths(industry_systems, universe_names), components(schemas(NameRow)))]
pub struct EsiApi;
