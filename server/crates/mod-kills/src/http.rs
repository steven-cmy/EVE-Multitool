//! `/v1/kills/*` 接口。

use std::sync::Arc;

use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use utoipa::{IntoParams, OpenApi};

use crate::db::{EntityKind, KillsDb, Side, MAX_RESULT};
use crate::model::{
    Kill, KillAttacker, KillList, KillPosition, KillVictim, KillZkb, KillsStatus, ZkbRequest,
    ZkbRequestResult,
};
use crate::time::parse_iso;
use crate::zkb::{MAX_REQUEST_IDS, WANTED_TTL_SECS};

pub struct KillsState {
    pub db: Arc<KillsDb>,
    pub retention_days: u32,
}

type Shared = State<Arc<KillsState>>;

fn error(status: StatusCode, message: &str) -> Response {
    (status, Json(serde_json::json!({ "error": message }))).into_response()
}

fn database_error(failure: &sqlx::Error) -> Response {
    tracing::error!(error = %failure, "kills query failed");
    error(StatusCode::INTERNAL_SERVER_ERROR, "database error")
}

fn cached(mut response: Response, value: &'static str) -> Response {
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static(value));
    response
}

#[derive(Debug, Deserialize, IntoParams)]
pub struct WindowQuery {
    /// 星系 id
    pub system: i64,
    /// 起始时间，`YYYY-MM-DDTHH:MM:SSZ`
    pub from: String,
    /// 结束时间，`YYYY-MM-DDTHH:MM:SSZ`
    pub to: String,
    /// 最多返回多少封，默认 5000，上限 20000
    pub limit: Option<i64>,
}

#[derive(Debug, Deserialize, IntoParams)]
pub struct EntityQuery {
    pub from: String,
    pub to: String,
    /// `kills`（只要击杀）、`losses`（只要损失），不填是两者
    pub side: Option<String>,
    pub limit: Option<i64>,
}

fn range(from: &str, to: &str) -> Result<(i64, i64), Response> {
    match (parse_iso(from), parse_iso(to)) {
        (Some(from), Some(to)) if from <= to => Ok((from, to)),
        _ => Err(error(
            StatusCode::BAD_REQUEST,
            "from and to must be UTC times like 2026-12-10T03:28:40Z, from <= to",
        )),
    }
}

/// 某星系在时间窗口内的全部击杀（按时间升序）。
#[utoipa::path(
    get,
    path = "/v1/kills/window",
    params(WindowQuery),
    responses((status = 200, description = "击杀列表", body = KillList), (status = 400, description = "参数不合法"))
)]
async fn window(State(state): Shared, Query(query): Query<WindowQuery>) -> Response {
    let (from, to) = match range(&query.from, &query.to) {
        Ok(range) => range,
        Err(response) => return response,
    };
    match state
        .db
        .window(query.system, from, to, query.limit.unwrap_or(5000))
        .await
    {
        Ok(list) => cached(Json(list).into_response(), "public, max-age=30"),
        Err(failure) => database_error(&failure),
    }
}

/// 某个角色、军团或联盟在时间窗口内的击杀和损失。
#[utoipa::path(
    get,
    path = "/v1/kills/entity/{kind}/{id}",
    params(("kind" = String, Path, description = "character、corporation 或 alliance"), ("id" = i64, Path, description = "实体 id"), EntityQuery),
    responses((status = 200, description = "击杀列表", body = KillList), (status = 400, description = "参数不合法"))
)]
async fn entity(
    State(state): Shared,
    Path((kind, id)): Path<(String, i64)>,
    Query(query): Query<EntityQuery>,
) -> Response {
    let Some(kind) = EntityKind::parse(&kind) else {
        return error(
            StatusCode::BAD_REQUEST,
            "kind must be character, corporation or alliance",
        );
    };
    let side = match query.side.as_deref() {
        None | Some("") => Side::Both,
        Some("kills") => Side::Kills,
        Some("losses") => Side::Losses,
        Some(_) => return error(StatusCode::BAD_REQUEST, "side must be kills or losses"),
    };
    let (from, to) = match range(&query.from, &query.to) {
        Ok(range) => range,
        Err(response) => return response,
    };
    match state
        .db
        .entity(kind, id, side, from, to, query.limit.unwrap_or(5000))
        .await
    {
        Ok(list) => cached(Json(list).into_response(), "public, max-age=30"),
        Err(failure) => database_error(&failure),
    }
}

/// 单封击杀。
#[utoipa::path(
    get,
    path = "/v1/kills/kill/{id}",
    params(("id" = i64, Path, description = "击杀邮件 id")),
    responses((status = 200, description = "击杀", body = Kill), (status = 404, description = "库里没有（可能早于保留期）"))
)]
async fn one(State(state): Shared, Path(id): Path<i64>) -> Response {
    match state.db.get(id).await {
        Ok(Some(kill)) => cached(Json(kill).into_response(), "public, max-age=3600"),
        Ok(None) => error(StatusCode::NOT_FOUND, "kill not found"),
        Err(failure) => database_error(&failure),
    }
}

/// 登记需要补 zkb（点数、ISK 价值、NPC/Solo/Awox 标记）的击杀：这些只有 zKillboard 提供，
/// EVE Ref 归档回填的击杀没有。后台会限速地逐封向 zKill 取并存库，已经有的不重取；
/// 调用方拿到 `pending > 0` 后隔一阵再重新读击杀即可，浏览器不要直接去访问 zKill。
#[utoipa::path(
    post,
    path = "/v1/kills/zkb",
    request_body = ZkbRequest,
    responses((status = 200, description = "登记结果", body = ZkbRequestResult), (status = 400, description = "ID 太多"))
)]
async fn request_zkb(State(state): Shared, Json(body): Json<ZkbRequest>) -> Response {
    if body.ids.len() > MAX_REQUEST_IDS {
        return error(StatusCode::BAD_REQUEST, "too many ids, at most 5000");
    }
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| {
            i64::try_from(elapsed.as_secs()).unwrap_or(i64::MAX)
        });
    let wanted = match state.db.want_zkb(&body.ids, now).await {
        Ok(wanted) => wanted,
        Err(failure) => return database_error(&failure),
    };
    match state.db.zkb_queue_len(now, WANTED_TTL_SECS).await {
        Ok(queue) => Json(ZkbRequestResult {
            known: wanted.known,
            pending: wanted.pending,
            queue,
        })
        .into_response(),
        Err(failure) => database_error(&failure),
    }
}

/// 采集状态：处理到的序号、库里的条数和时间范围。
#[utoipa::path(
    get,
    path = "/v1/kills/status",
    responses((status = 200, description = "状态", body = KillsStatus))
)]
async fn status(State(state): Shared) -> Response {
    match state.db.status(state.retention_days).await {
        Ok(status) => Json(status).into_response(),
        Err(failure) => database_error(&failure),
    }
}

pub fn routes(state: Arc<KillsState>) -> Router {
    Router::new()
        .route("/status", get(status))
        .route("/window", get(window))
        .route("/entity/{kind}/{id}", get(entity))
        .route("/kill/{id}", get(one))
        .route("/zkb", post(request_zkb))
        .with_state(state)
}

/// 单次查询条数上限，写进文档。
pub const RESULT_LIMIT: i64 = MAX_RESULT;

#[derive(OpenApi)]
#[openapi(
    paths(window, entity, one, status, request_zkb),
    components(schemas(
        Kill,
        KillAttacker,
        KillList,
        KillPosition,
        KillVictim,
        KillZkb,
        KillsStatus,
        ZkbRequest,
        ZkbRequestResult
    ))
)]
pub struct KillsApi;
