//! `/v1/sde/*` 接口。

use std::sync::Arc;

use axum::{
    extract::{Path, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use serde::Serialize;
use utoipa::{OpenApi, ToSchema};

use crate::service::{Freshness, Key, SdeService, ServeError, Served};
use crate::tables::{is_record_table, is_whole_table, parse_id, RECORD_TABLES, TABLE_TABLES};

/// 新鲜数据让浏览器缓存多久。
const FRESH_MAX_AGE: u32 = 3600;
/// 旧数据（后台正在更新）只让浏览器缓存这么久。
const STALE_MAX_AGE: u32 = 60;

fn error(status: StatusCode, message: &str) -> Response {
    (status, Json(serde_json::json!({ "error": message }))).into_response()
}

fn serve_error(error: ServeError) -> Response {
    match error {
        ServeError::NotFound => {
            let mut response = self::error(StatusCode::NOT_FOUND, "not found");
            response.headers_mut().insert(
                header::CACHE_CONTROL,
                HeaderValue::from_static("public, max-age=60"),
            );
            response
        }
        ServeError::Busy(seconds) => {
            let mut response = self::error(StatusCode::SERVICE_UNAVAILABLE, "sde unavailable");
            if let Ok(value) = HeaderValue::from_str(&seconds.to_string()) {
                response.headers_mut().insert(header::RETRY_AFTER, value);
            }
            response
        }
        ServeError::Unavailable => self::error(StatusCode::BAD_GATEWAY, "sde unavailable"),
    }
}

fn respond(served: Served, content_type: &'static str, request_headers: &HeaderMap) -> Response {
    let max_age = if served.freshness == Freshness::Stale {
        STALE_MAX_AGE
    } else {
        FRESH_MAX_AGE
    };
    let not_modified = served.etag.as_deref().is_some_and(|etag| {
        request_headers
            .get(header::IF_NONE_MATCH)
            .and_then(|value| value.to_str().ok())
            .is_some_and(|sent| sent == etag)
    });
    let mut response = if not_modified {
        StatusCode::NOT_MODIFIED.into_response()
    } else {
        (StatusCode::OK, served.body.as_ref().clone()).into_response()
    };
    let headers = response.headers_mut();
    if !not_modified {
        headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(content_type));
    }
    if let Ok(value) = HeaderValue::from_str(&format!("public, max-age={max_age}")) {
        headers.insert(header::CACHE_CONTROL, value);
    }
    if let Some(value) = served
        .etag
        .as_deref()
        .and_then(|etag| HeaderValue::from_str(etag).ok())
    {
        headers.insert(header::ETAG, value);
    }
    if let Ok(value) = HeaderValue::from_str(&served.release) {
        headers.insert("x-sde-release", value);
    }
    headers.insert(
        "x-sde-cache",
        HeaderValue::from_static(match served.freshness {
            Freshness::Hit => "hit",
            Freshness::Stale => "stale",
            Freshness::Miss => "miss",
        }),
    );
    response
}

/// 单条记录：原样返回 SDE 里这条记录的 JSON。
#[utoipa::path(
    get,
    path = "/v1/sde/{table}/{id}",
    params(
        ("table" = String, Path, description = "SDE 表名（白名单），如 types、groups、typeDogma"),
        ("id" = u32, Path, description = "记录的整数键"),
    ),
    responses(
        (status = 200, description = "记录的 JSON，和 sde.evetech.net 上的一致", body = serde_json::Value),
        (status = 400, description = "表名不在白名单里，或 id 不是数字"),
        (status = 404, description = "SDE 里没有这条记录"),
        (status = 502, description = "上游取不到且没有旧数据"),
        (status = 503, description = "限流闸门关着，按 Retry-After 稍后再来"),
    )
)]
async fn record(
    State(service): State<Arc<SdeService>>,
    Path((table, id)): Path<(String, String)>,
    headers: HeaderMap,
) -> Response {
    let Some(table) = RECORD_TABLES.iter().copied().find(|name| *name == table) else {
        return error(StatusCode::BAD_REQUEST, "table is not available");
    };
    let Some(id) = parse_id(&id) else {
        return error(StatusCode::BAD_REQUEST, "id must be a number");
    };
    match service.get(&Key::Record { table, id }).await {
        Ok(served) => respond(served, "application/json", &headers),
        Err(err) => serve_error(err),
    }
}

/// 整表（JSON Lines，一行一条记录）。只开放几张小表。
#[utoipa::path(
    get,
    path = "/v1/sde/{table}",
    params(("table" = String, Path, description = "小表的表名（白名单），如 groups、marketGroups")),
    responses(
        (status = 200, description = "JSON Lines", body = String, content_type = "application/x-ndjson"),
        (status = 400, description = "这张表不开放整表读取"),
        (status = 502, description = "上游取不到且没有旧数据"),
        (status = 503, description = "限流闸门关着，按 Retry-After 稍后再来"),
    )
)]
async fn whole_table(
    State(service): State<Arc<SdeService>>,
    Path(table): Path<String>,
    headers: HeaderMap,
) -> Response {
    let Some(table) = TABLE_TABLES.iter().copied().find(|name| *name == table) else {
        return error(StatusCode::BAD_REQUEST, "table is not available");
    };
    debug_assert!(is_whole_table(table) && !table.is_empty());
    match service.get(&Key::Table { table }).await {
        Ok(served) => respond(served, "application/x-ndjson", &headers),
        Err(err) => serve_error(err),
    }
}

#[derive(Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseInfo {
    pub release: String,
    pub build_number: Option<u64>,
    pub release_date: Option<String>,
}

/// 当前 SDE release。
#[utoipa::path(
    get,
    path = "/v1/sde/release",
    responses((status = 200, description = "当前 release", body = ReleaseInfo), (status = 502, description = "取不到"))
)]
async fn release(State(service): State<Arc<SdeService>>) -> Response {
    match service.index().await {
        Some(index) => {
            let mut response = Json(ReleaseInfo {
                release: index.release.clone(),
                build_number: index.build_number,
                release_date: index.release_date.clone(),
            })
            .into_response();
            // 和 CCP 给 latest 的缓存时间一致
            response.headers_mut().insert(
                header::CACHE_CONTROL,
                HeaderValue::from_static("public, max-age=300"),
            );
            response
        }
        None => error(StatusCode::BAD_GATEWAY, "sde unavailable"),
    }
}

pub fn routes(service: Arc<SdeService>) -> Router {
    debug_assert!(RECORD_TABLES.iter().all(|name| is_record_table(name)));
    Router::new()
        .route("/release", get(release))
        .route("/{table}", get(whole_table))
        .route("/{table}/{id}", get(record))
        .with_state(service)
}

#[derive(OpenApi)]
#[openapi(paths(record, whole_table, release), components(schemas(ReleaseInfo)))]
pub struct SdeApi;
