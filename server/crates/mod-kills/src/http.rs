//! `/v1/kills/*` 接口。

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};

use axum::{
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, OpenApi, ToSchema};

use crate::camps::CampBoard;
use crate::db::{EntityFilter, EntityKind, KillsDb, ShareRecord, Side, MAX_RESULT};
use crate::drops::DropBoard;
use crate::fw::FactionWarfare;
use crate::model::{
    CampHeat, CampKind, CampShips, Copresence, CopresencePilot, CopresenceSystem, Kill,
    KillAttacker, KillCamp, KillCamps, KillDrops, KillFitItem, KillHeat, KillHeatSystem, KillList,
    KillPosition, KillVictim, KillZkb, KillsStatus, SystemDrops, ZkbRequest, ZkbRequestResult,
};
use crate::names::NameEntry;
use crate::time::parse_iso;
use crate::zkb::{MAX_REQUEST_IDS, WANTED_TTL_SECS};

pub struct KillsState {
    pub db: Arc<KillsDb>,
    pub retention_days: u32,
    /// 堵门识别的最近一次结果，由后台任务更新
    pub camps: Arc<CampBoard>,
    /// 疑似投送的最近一次结果，由后台任务更新
    pub drops: Arc<DropBoard>,
    shares: ShareLimiter,
}

impl KillsState {
    pub fn new(db: Arc<KillsDb>, retention_days: u32) -> Self {
        Self {
            db,
            retention_days,
            camps: Arc::default(),
            drops: Arc::default(),
            shares: ShareLimiter::new(SHARES_PER_HOUR),
        }
    }
}

/// 保存战报：每个客户端 IP 每小时最多这么多次。
pub const SHARES_PER_HOUR: usize = 30;
/// `/ids` 和 `/missing` 一次最多多少个 ID。
pub const MAX_ID_BATCH: usize = 1000;
/// 一份快照最多引用多少封击杀。
pub const MAX_SHARE_KILLS: usize = 20_000;
/// 快照里前端状态的大小上限（字节）。
pub const MAX_STATE_BYTES: usize = 64 * 1024;
/// 分享图（PNG）解码后的大小上限
pub const MAX_IMAGE_BYTES: usize = 2 * 1024 * 1024;
/// 一次保存最多随带多少封库里没有的击杀。
pub const MAX_NEW_KILLS: usize = 5000;
/// 保存请求的请求体上限（带 5000 封击杀时比默认的 2 MiB 大得多）。
const SHARE_BODY_LIMIT: usize = 32 * 1024 * 1024;

/// 内存里的固定窗口计数，重启清零。
struct ShareLimiter {
    per_hour: usize,
    hits: Mutex<HashMap<String, Vec<i64>>>,
}

impl ShareLimiter {
    fn new(per_hour: usize) -> Self {
        Self {
            per_hour,
            hits: Mutex::new(HashMap::new()),
        }
    }

    /// 记一次；超限返回 false。
    fn allow(&self, ip: &str, now: i64) -> bool {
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
#[into_params(parameter_in = Query)]
pub struct HeatQuery {
    /// 往前看多少小时，1 到 168，默认 24
    pub hours: Option<u32>,
}

/// `/heat` 最长看多久。
pub const MAX_HEAT_HOURS: u32 = 168;

#[derive(Debug, Deserialize, IntoParams)]
pub struct EntityQuery {
    pub from: String,
    pub to: String,
    /// `kills`（只要击杀）、`losses`（只要损失），不填是两者
    pub side: Option<String>,
    pub limit: Option<i64>,
    /// 只要这艘船的：该实体用这个舰船类型出手的击杀，和丢了这艘船的损失
    pub ship_type_id: Option<i64>,
    /// `1` 或 `true` 时给该实体丢的击杀带上装配（`fit`），需要库里有原文
    pub fit: Option<String>,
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

/// 最近一段时间里每个星系的击杀汇总，给星图着色用。
#[utoipa::path(
    get,
    path = "/v1/kills/heat",
    params(HeatQuery),
    responses((status = 200, description = "各星系汇总", body = KillHeat), (status = 400, description = "hours 超出 1..168"))
)]
async fn heat(State(state): Shared, Query(query): Query<HeatQuery>) -> Response {
    let hours = query.hours.unwrap_or(24);
    if !(1..=MAX_HEAT_HOURS).contains(&hours) {
        return error(StatusCode::BAD_REQUEST, "hours must be between 1 and 168");
    }
    let now = now_secs();
    match state.db.heat(now - i64::from(hours) * 3600, now).await {
        Ok(systems) => cached(
            Json(KillHeat {
                hours,
                generated_at: now,
                systems,
            })
            .into_response(),
            "public, max-age=60",
        ),
        Err(failure) => database_error(&failure),
    }
}

/// 近 24 小时有玩家被杀的星门和各自的热度，大型舰队战单独列出。每分钟重算一次；
/// 要看更短的时间，按 `lastAt` 筛选。
#[utoipa::path(
    get,
    path = "/v1/kills/camps",
    responses((status = 200, description = "堵门列表", body = KillCamps), (status = 503, description = "还没有算出结果"))
)]
async fn camps(State(state): Shared) -> Response {
    match state.camps.latest() {
        Some(camps) => cached(Json(&*camps).into_response(), "public, max-age=30"),
        None => error(StatusCode::SERVICE_UNAVAILABLE, "gate camps not ready"),
    }
}

/// 近 7 天每个星系有几次疑似投送（hot drop）、最近一次的时间。按攻击者的船型推断，每 10 分钟重算一次。
#[utoipa::path(
    get,
    path = "/v1/kills/drops",
    responses((status = 200, description = "有疑似投送的星系", body = KillDrops), (status = 503, description = "还没有算出结果"))
)]
async fn drops(State(state): Shared) -> Response {
    match state.drops.latest() {
        Some(drops) => cached(Json(&*drops).into_response(), "public, max-age=300"),
        None => error(StatusCode::SERVICE_UNAVAILABLE, "suspected drops not ready"),
    }
}

#[derive(Debug, Deserialize, IntoParams)]
pub struct CopresenceQuery {
    /// 往前看的天数（含今天），1 到 90，默认 90；库里没那么久时按实际天数
    pub days: Option<u32>,
}

/// 和某角色多次同天同星系出现、却从没上过同一封击杀的角色，按偶然重合的概率从低到高。只读本库。
#[utoipa::path(
    get,
    path = "/v1/kills/copresence/{id}",
    params(("id" = i64, Path, description = "角色 id"), CopresenceQuery),
    responses((status = 200, description = "结果", body = Copresence), (status = 400, description = "参数不合法"))
)]
async fn copresence(
    State(state): Shared,
    Path(id): Path<i64>,
    Query(query): Query<CopresenceQuery>,
) -> Response {
    let days = query.days.unwrap_or(90);
    if id <= 0 || !(1..=90).contains(&days) {
        return error(
            StatusCode::BAD_REQUEST,
            "id must be positive and days 1..90",
        );
    }
    match state.db.copresence(id, days, now_secs()).await {
        Ok(result) => cached(Json(result).into_response(), "public, max-age=300"),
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
        .entity(
            kind,
            id,
            EntityFilter {
                side,
                ship: query.ship_type_id,
            },
            from,
            to,
            query.limit.unwrap_or(5000),
        )
        .await
    {
        Ok(mut list) => {
            if matches!(query.fit.as_deref(), Some("1" | "true")) {
                if let Err(failure) = state.db.attach_fits(kind, id, &mut list.kills).await {
                    return database_error(&failure);
                }
            }
            cached(Json(list).into_response(), "public, max-age=30")
        }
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

#[derive(Debug, Deserialize, ToSchema)]
pub struct IdsRequest {
    /// 击杀邮件 id，一次最多 1000 个
    pub ids: Vec<i64>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct MissingResult {
    /// 库里没有的 id（升序、去重）
    pub missing: Vec<i64>,
}

/// 给的 ID 里库里没有的。保存战报前用它找出需要前端补上的击杀。
#[utoipa::path(
    post,
    path = "/v1/kills/missing",
    request_body = IdsRequest,
    responses((status = 200, description = "缺的 id", body = MissingResult), (status = 400, description = "ID 太多"))
)]
async fn missing(State(state): Shared, Json(body): Json<IdsRequest>) -> Response {
    if body.ids.len() > MAX_ID_BATCH {
        return error(StatusCode::BAD_REQUEST, "too_many_ids");
    }
    match state.db.missing_ids(&body.ids).await {
        Ok(missing) => Json(MissingResult { missing }).into_response(),
        Err(failure) => database_error(&failure),
    }
}

/// 按 ID 取击杀，格式同 `/window`；库里没有的跳过。
#[utoipa::path(
    post,
    path = "/v1/kills/ids",
    request_body = IdsRequest,
    responses((status = 200, description = "击杀列表", body = KillList), (status = 400, description = "ID 太多"))
)]
async fn by_ids(State(state): Shared, Json(body): Json<IdsRequest>) -> Response {
    if body.ids.len() > MAX_ID_BATCH {
        return error(StatusCode::BAD_REQUEST, "too_many_ids");
    }
    match state.db.kills_by_ids(&body.ids).await {
        Ok(list) => Json(list).into_response(),
        Err(failure) => database_error(&failure),
    }
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ShareRequest {
    /// 前端的编辑状态，原样保存，序列化后不超过 64 KB
    #[schema(value_type = Object)]
    pub state: serde_json::Value,
    /// 快照用到的全部击杀 ID，去重后 1 到 20000 个
    pub kill_ids: Vec<i64>,
    /// 前端补上的、库里没有的击杀，最多 5000 封；ID 必须在 `killIds` 里
    #[serde(default)]
    pub kills: Vec<Kill>,
    /// 分享图：base64 编码的 PNG，解码后不超过 2 MB；可以不带
    #[serde(default)]
    pub image: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ShareCreated {
    /// 10 位随机码
    pub code: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct Share {
    pub code: String,
    /// 保存时间（秒级时间戳）
    pub created_at: i64,
    pub kill_count: i64,
    #[schema(value_type = Object)]
    pub state: serde_json::Value,
    pub kill_ids: Vec<i64>,
}

const BASE62: &[u8] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

fn new_code() -> String {
    use rand::RngExt;
    let mut rng = rand::rng();
    (0..10)
        .map(|_| BASE62[rng.random_range(0..BASE62.len())] as char)
        .collect()
}

fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| {
            i64::try_from(elapsed.as_secs()).unwrap_or(i64::MAX)
        })
}

/// 前端随带的击杀要过的结构检查。
fn valid_supplied(kill: &Kill) -> bool {
    kill.killmail_id > 0
        && kill.solar_system_id > 0
        && kill.victim.ship_type_id > 0
        && parse_iso(&kill.time).is_some()
        && kill.hash.len() <= 64
        && kill.attackers.len() <= 5000
        && kill
            .items
            .as_ref()
            .is_none_or(|items| items.len() <= 20_000)
}

/// 保存一份战报快照：冻结用到的击杀 ID 和前端的编辑状态，返回可分享的短码。
/// 快照引用的击杀不会被保留期清理删掉；不提供修改、删除，再保存就是新的码。
#[utoipa::path(
    post,
    path = "/v1/kills/shares",
    request_body = ShareRequest,
    responses(
        (status = 201, description = "已保存", body = ShareCreated),
        (status = 400, description = "too_many_kills、bad_image（不是 2 MB 以内的 PNG）、state_too_large、too_many_new_kills、bad_state、invalid_kill、kill_not_listed 或 kills_missing（带缺的 ids）"),
        (status = 429, description = "rate_limited：同一 IP 每小时最多 30 次")
    )
)]
async fn create_share(
    State(state): Shared,
    headers: HeaderMap,
    Json(body): Json<ShareRequest>,
) -> Response {
    let now = now_secs();
    if !state.shares.allow(&eve_core::net::client_ip(&headers), now) {
        return error(StatusCode::TOO_MANY_REQUESTS, "rate_limited");
    }
    let mut ids = body.kill_ids;
    ids.sort_unstable();
    ids.dedup();
    if ids.is_empty() || ids.len() > MAX_SHARE_KILLS {
        return error(StatusCode::BAD_REQUEST, "too_many_kills");
    }
    if !body.state.is_object() {
        return error(StatusCode::BAD_REQUEST, "bad_state");
    }
    let image = match body.image.as_deref().map(decode_png).transpose() {
        Ok(image) => image,
        Err(()) => return error(StatusCode::BAD_REQUEST, "bad_image"),
    };
    let state_text = body.state.to_string();
    if state_text.len() > MAX_STATE_BYTES {
        return error(StatusCode::BAD_REQUEST, "state_too_large");
    }
    if body.kills.len() > MAX_NEW_KILLS {
        return error(StatusCode::BAD_REQUEST, "too_many_new_kills");
    }
    let listed: HashSet<i64> = ids.iter().copied().collect();
    for kill in &body.kills {
        if !listed.contains(&kill.killmail_id) {
            return error(StatusCode::BAD_REQUEST, "kill_not_listed");
        }
        if !valid_supplied(kill) {
            return error(StatusCode::BAD_REQUEST, "invalid_kill");
        }
    }
    if !body.kills.is_empty() {
        if let Err(failure) = state.db.insert_supplied(&body.kills, now).await {
            return database_error(&failure);
        }
    }
    match state.db.missing_ids(&ids).await {
        Ok(missing) if missing.is_empty() => {}
        Ok(missing) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({ "error": "kills_missing", "ids": missing })),
            )
                .into_response();
        }
        Err(failure) => return database_error(&failure),
    }
    for _ in 0..8 {
        let code = new_code();
        match state
            .db
            .create_share(&code, now, &state_text, &ids, image.as_deref())
            .await
        {
            Ok(true) => {
                return (StatusCode::CREATED, Json(ShareCreated { code })).into_response();
            }
            Ok(false) => {}
            Err(failure) => return database_error(&failure),
        }
    }
    error(StatusCode::INTERNAL_SERVER_ERROR, "code_exhausted")
}

const PNG_MAGIC: &[u8] = b"\x89PNG\r\n\x1a\n";

/// base64 的 PNG：先按长度挡一道再解码，解码后检查文件头和大小。
fn decode_png(text: &str) -> Result<Vec<u8>, ()> {
    use base64::Engine;
    if text.len() > MAX_IMAGE_BYTES.div_ceil(3) * 4 + 4 {
        return Err(());
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(text.trim())
        .map_err(|_| ())?;
    if bytes.len() > MAX_IMAGE_BYTES || !bytes.starts_with(PNG_MAGIC) {
        return Err(());
    }
    Ok(bytes)
}

/// 保存战报时带的分享图（PNG），给聊天软件做链接预览。快照不可变，可以长期缓存。
#[utoipa::path(
    get,
    path = "/v1/kills/shares/{code}/image.png",
    params(("code" = String, Path, description = "保存时返回的 10 位码")),
    responses(
        (status = 200, description = "PNG 图片", content_type = "image/png"),
        (status = 404, description = "没有这个码，或这份快照没存图")
    )
)]
async fn get_share_image(State(state): Shared, Path(code): Path<String>) -> Response {
    if code.len() > 32 {
        return error(StatusCode::NOT_FOUND, "image not found");
    }
    match state.db.share_image(&code).await {
        Ok(Some(bytes)) => cached(
            ([(header::CONTENT_TYPE, "image/png")], bytes).into_response(),
            "public, max-age=31536000, immutable",
        ),
        Ok(None) => error(StatusCode::NOT_FOUND, "image not found"),
        Err(failure) => database_error(&failure),
    }
}

fn share_json(record: ShareRecord) -> Share {
    Share {
        code: record.code,
        created_at: record.created_at,
        kill_count: record.kill_count,
        state: serde_json::from_str(&record.state).unwrap_or(serde_json::Value::Null),
        kill_ids: record.kill_ids,
    }
}

/// 读一份保存的战报快照。快照不可变，可以长期缓存。
#[utoipa::path(
    get,
    path = "/v1/kills/shares/{code}",
    params(("code" = String, Path, description = "保存时返回的 10 位码")),
    responses((status = 200, description = "快照", body = Share), (status = 404, description = "没有这个码"))
)]
async fn get_share(State(state): Shared, Path(code): Path<String>) -> Response {
    if code.len() > 32 {
        return error(StatusCode::NOT_FOUND, "share not found");
    }
    match state.db.get_share(&code).await {
        Ok(Some(record)) => cached(
            Json(share_json(record)).into_response(),
            "public, max-age=31536000, immutable",
        ),
        Ok(None) => error(StatusCode::NOT_FOUND, "share not found"),
        Err(failure) => database_error(&failure),
    }
}

pub fn routes(state: Arc<KillsState>) -> Router {
    Router::new()
        .route("/status", get(status))
        .route("/fw", get(faction_warfare))
        .route("/window", get(window))
        .route("/heat", get(heat))
        .route("/camps", get(camps))
        .route("/drops", get(drops))
        .route("/copresence/{id}", get(copresence))
        .route("/entity/{kind}/{id}", get(entity))
        .route("/kill/{id}", get(one))
        .route("/zkb", post(request_zkb))
        .route("/names", post(names))
        .route("/names/search", get(search_names))
        .route("/missing", post(missing))
        .route("/ids", post(by_ids))
        .route(
            "/shares",
            post(create_share).layer(DefaultBodyLimit::max(SHARE_BODY_LIMIT)),
        )
        .route("/shares/{code}", get(get_share))
        .route("/shares/{code}/image.png", get(get_share_image))
        .with_state(state)
}

/// 单次查询条数上限，写进文档。
pub const RESULT_LIMIT: i64 = MAX_RESULT;

/// 势力战争的敌对对子和民兵军团，每天刷新一次。
#[utoipa::path(
    get,
    path = "/v1/kills/fw",
    responses((status = 200, description = "势力战争数据", body = FactionWarfare), (status = 503, description = "还没取到过"))
)]
async fn faction_warfare(State(state): Shared) -> Response {
    match crate::fw::stored(&state.db).await {
        Ok(Some(data)) => cached(Json(data).into_response(), "public, max-age=3600"),
        Ok(None) => error(StatusCode::SERVICE_UNAVAILABLE, "fw_unavailable"),
        Err(failure) => database_error(&failure),
    }
}

#[derive(OpenApi)]
#[openapi(
    paths(
        window,
        heat,
        camps,
        drops,
        copresence,
        entity,
        one,
        status,
        request_zkb,
        names,
        search_names,
        missing,
        by_ids,
        create_share,
        get_share,
        get_share_image,
        faction_warfare
    ),
    components(schemas(
        CampHeat,
        CampKind,
        CampShips,
        Copresence,
        CopresencePilot,
        CopresenceSystem,
        Kill,
        KillAttacker,
        KillCamp,
        KillCamps,
        KillDrops,
        SystemDrops,
        KillFitItem,
        KillHeat,
        KillHeatSystem,
        KillList,
        KillPosition,
        KillVictim,
        KillZkb,
        KillsStatus,
        ZkbRequest,
        ZkbRequestResult,
        NamesRequest,
        NamesResult,
        NameEntry,
        IdsRequest,
        MissingResult,
        ShareRequest,
        ShareCreated,
        Share,
        FactionWarfare
    ))
)]
pub struct KillsApi;
