//! `/v1/kills/*` 接口。

use std::sync::Arc;

use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, OpenApi, ToSchema};

use crate::db::{EntityKind, KillsDb, Side, MAX_RESULT};
use crate::model::{
    Kill, KillAttacker, KillList, KillPosition, KillVictim, KillZkb, KillsStatus, ZkbRequest,
    ZkbRequestResult,
};
use crate::names::NameEntry;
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

#[derive(Debug, Deserialize, ToSchema)]
pub struct NamesRequest {
    /// 角色、军团或联盟 id，一次最多 5000 个
    pub ids: Vec<i64>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct NamesResult {
    /// 已知的名称
    pub names: Vec<NameEntry>,
    /// 库里没有名称的 id（还没取到，或者没在击杀里出现过）
    #[schema(value_type = Vec<i64>)]
    pub unknown: Vec<i64>,
}

#[derive(Debug, Deserialize, IntoParams)]
pub struct NameSearchQuery {
    /// 名称前缀，不区分大小写，至少 2 个字符
    pub q: String,
    /// `character`、`corporation` 或 `alliance`，不填是全部
    pub kind: Option<String>,
    /// 最多返回多少条，默认 10，上限 50
    pub limit: Option<i64>,
}

/// 批量查名称。名称由后台在击杀入库后向 ESI 批量补全，这里只读库，不会触发 ESI 请求；
/// 前端优先用它，没有的再走 `/v1/esi/universe/names`。
#[utoipa::path(
    post,
    path = "/v1/kills/names",
    request_body = NamesRequest,
    responses((status = 200, description = "名称", body = NamesResult), (status = 400, description = "ID 太多"))
)]
async fn names(State(state): Shared, Json(body): Json<NamesRequest>) -> Response {
    if body.ids.len() > MAX_REQUEST_IDS {
        return error(StatusCode::BAD_REQUEST, "too many ids, at most 5000");
    }
    match state.db.names_by_id(&body.ids).await {
        Ok(names) => {
            let known: std::collections::HashSet<i64> = names.iter().map(|n| n.id).collect();
            let mut unknown: Vec<i64> = body
                .ids
                .iter()
                .copied()
                .filter(|id| !known.contains(id))
                .collect();
            unknown.sort_unstable();
            unknown.dedup();
            Json(NamesResult { names, unknown }).into_response()
        }
        Err(failure) => database_error(&failure),
    }
}

/// 按名称前缀搜索击杀里出现过的角色、军团、联盟（ESI 没有公开的名称搜索，这是本地已见实体的候选）。
#[utoipa::path(
    get,
    path = "/v1/kills/names/search",
    params(NameSearchQuery),
    responses((status = 200, description = "候选", body = Vec<NameEntry>), (status = 400, description = "参数不合法"))
)]
async fn search_names(State(state): Shared, Query(query): Query<NameSearchQuery>) -> Response {
    if query.q.chars().count() < 2 {
        return error(StatusCode::BAD_REQUEST, "q must be at least 2 characters");
    }
    let kind = match query.kind.as_deref() {
        None | Some("") => None,
        Some(kind @ ("character" | "corporation" | "alliance")) => Some(kind),
        Some(_) => {
            return error(
                StatusCode::BAD_REQUEST,
                "kind must be character, corporation or alliance",
            )
        }
    };
    let limit = query.limit.unwrap_or(10).clamp(1, 50);
    match state.db.search_names(&query.q, kind, limit).await {
        Ok(entries) => cached(Json(entries).into_response(), "public, max-age=60"),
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
        .route("/names", post(names))
        .route("/names/search", get(search_names))
        .with_state(state)
}

/// 单次查询条数上限，写进文档。
pub const RESULT_LIMIT: i64 = MAX_RESULT;

#[derive(OpenApi)]
#[openapi(
    paths(window, entity, one, status, request_zkb, names, search_names),
    components(schemas(
        Kill,
        KillAttacker,
        KillList,
        KillPosition,
        KillVictim,
        KillZkb,
        KillsStatus,
        ZkbRequest,
        ZkbRequestResult,
        NamesRequest,
        NamesResult,
        NameEntry
    ))
)]
pub struct KillsApi;
