//! `/v1/market/*` 接口。

use std::sync::Arc;

use axum::{
    extract::{rejection::JsonRejection, Path, Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, OpenApi, ToSchema};

use crate::cache::TtlCache;
use crate::esi::{EsiClient, EsiError};
use crate::model::{
    EsiOrder, HistoryEntry, ReferencePrice, Snapshot, StatsRequest, StatsResponse, StatsRow,
    TypeStats, UniverseOrder, UniverseOrders, WalkItem, WalkRequest, WalkResponse,
};
use crate::regional::{RegionalAverage, RegionalStore};
use crate::snapshot_orders::{SnapshotStore, STRUCTURE_ID_MIN};
use crate::store::{millis, MarketStore};
use crate::universe_history::{UniverseHistory, UniverseHistoryStore};
use crate::walk::{walk_book, WalkSide};

/// 批量统计一次最多问多少个物品
pub const MAX_STATS_TYPES: usize = 1000;
/// 逐档吃单一次最多问多少个物品
pub const MAX_WALK_ITEMS: usize = 1000;
/// 一次最多问多少个建筑名
pub const MAX_STRUCTURE_IDS: usize = 1000;
const SNAPSHOT_CACHE_CONTROL: &str = "public, s-maxage=60, stale-while-revalidate=300";

pub struct MarketState {
    esi: Arc<EsiClient>,
    store: Arc<MarketStore>,
    regions: Vec<u32>,
    regional: Arc<RegionalStore>,
    snapshot: Arc<SnapshotStore>,
    universe_history: Arc<UniverseHistoryStore>,
    history: TtlCache<Vec<HistoryEntry>>,
    reference: TtlCache<Vec<ReferencePrice>>,
}

impl MarketState {
    pub fn new(esi: Arc<EsiClient>, regions: Vec<u32>) -> Self {
        Self {
            esi,
            store: Arc::new(MarketStore::default()),
            regional: Arc::new(RegionalStore::in_memory(regions.clone())),
            regions,
            snapshot: Arc::new(SnapshotStore::in_memory()),
            universe_history: Arc::new(UniverseHistoryStore::in_memory()),
            history: TtlCache::default(),
            reference: TtlCache::default(),
        }
    }

    /// 换成落盘的星域均价库（默认是内存库）。
    #[must_use]
    pub fn with_regional(mut self, regional: Arc<RegionalStore>) -> Self {
        self.regional = regional;
        self
    }

    /// 换成落盘的全宇宙订单快照库（默认是内存库）。
    #[must_use]
    pub fn with_snapshot(mut self, snapshot: Arc<SnapshotStore>) -> Self {
        self.snapshot = snapshot;
        self
    }

    /// 换成落盘的全宇宙历史库（默认是内存库）。
    #[must_use]
    pub fn with_universe_history(mut self, store: Arc<UniverseHistoryStore>) -> Self {
        self.universe_history = store;
        self
    }

    pub fn universe_history(&self) -> &Arc<UniverseHistoryStore> {
        &self.universe_history
    }

    pub fn snapshot(&self) -> &Arc<SnapshotStore> {
        &self.snapshot
    }

    pub fn regional(&self) -> &Arc<RegionalStore> {
        &self.regional
    }

    pub fn esi(&self) -> &Arc<EsiClient> {
        &self.esi
    }

    pub fn store(&self) -> &Arc<MarketStore> {
        &self.store
    }

    pub fn regions(&self) -> &[u32] {
        &self.regions
    }

    /// 星域均价：只读库里的数据；没有的排进后台补缺队列（不在这里发任何请求）。
    fn regional_average(&self, region: u32, type_id: u32) -> Option<RegionalAverage> {
        let average = self.regional.get(region, type_id);
        if average.is_none() {
            self.regional.want(region, type_id);
        }
        average
    }

    fn serves(&self, region: u32) -> bool {
        self.regions.contains(&region)
    }
}

type Shared = State<Arc<MarketState>>;

fn error(status: StatusCode, message: &str) -> Response {
    (status, Json(serde_json::json!({ "error": message }))).into_response()
}

fn not_ready() -> Response {
    let mut response = error(
        StatusCode::SERVICE_UNAVAILABLE,
        "market data for this region is not loaded yet",
    );
    response
        .headers_mut()
        .insert(header::RETRY_AFTER, HeaderValue::from_static("30"));
    response
}

fn upstream(error: &EsiError) -> Response {
    let status = match error {
        EsiError::Status(404) => StatusCode::NOT_FOUND,
        EsiError::Busy(_) => StatusCode::SERVICE_UNAVAILABLE,
        _ => StatusCode::BAD_GATEWAY,
    };
    let mut response = self::error(status, "upstream request failed");
    if let EsiError::Busy(seconds) = error {
        if let Ok(value) = HeaderValue::from_str(&seconds.to_string()) {
            response.headers_mut().insert(header::RETRY_AFTER, value);
        }
    }
    response
}

fn with_cache(mut response: Response, cache_control: &'static str) -> Response {
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static(cache_control),
    );
    response
}

#[derive(Debug, Deserialize, IntoParams)]
pub struct StationQuery {
    /// 只统计这个空间站的订单（交易中心模式）
    pub station: Option<i64>,
}

/// 该星域所有物品的统计，一次下载本地查。
#[utoipa::path(
    get,
    path = "/v1/market/{region}/snapshot",
    params(("region" = u32, Path, description = "星域 id"), StationQuery),
    responses(
        (status = 200, description = "快照", body = Snapshot),
        (status = 304, description = "没有变化（ETag 命中）"),
        (status = 404, description = "不镜像这个星域"),
        (status = 503, description = "数据还没有采集完成"),
    )
)]
async fn snapshot(
    State(state): Shared,
    Path(region): Path<u32>,
    Query(query): Query<StationQuery>,
    headers: HeaderMap,
) -> Response {
    if !state.serves(region) {
        return error(StatusCode::NOT_FOUND, "region is not mirrored");
    }
    let Some(book) = state.store.get(region) else {
        return not_ready();
    };
    let body = book.snapshot_body(query.station);
    let matches = headers
        .get(header::IF_NONE_MATCH)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value == body.etag);
    let mut response = if matches {
        StatusCode::NOT_MODIFIED.into_response()
    } else {
        (
            [(header::CONTENT_TYPE, "application/json")],
            body.json.clone(),
        )
            .into_response()
    };
    if let Ok(etag) = HeaderValue::from_str(&body.etag) {
        response.headers_mut().insert(header::ETAG, etag);
    }
    with_cache(response, SNAPSHOT_CACHE_CONTROL)
}

/// 批量统计：估价、计划用。
#[utoipa::path(
    post,
    path = "/v1/market/stats",
    request_body = StatsRequest,
    responses(
        (status = 200, description = "统计", body = StatsResponse),
        (status = 400, description = "一次问的物品太多"),
        (status = 404, description = "不镜像这个星域"),
        (status = 503, description = "数据还没有采集完成"),
    )
)]
async fn stats(State(state): Shared, Json(request): Json<StatsRequest>) -> Response {
    if request.type_ids.len() > MAX_STATS_TYPES {
        return error(StatusCode::BAD_REQUEST, "too many type ids");
    }
    if !state.serves(request.region_id) {
        return error(StatusCode::NOT_FOUND, "region is not mirrored");
    }
    let Some(book) = state.store.get(request.region_id) else {
        return not_ready();
    };
    let types: Vec<StatsRow> = request
        .type_ids
        .iter()
        .filter_map(|id| {
            let stats = book.stats_for(*id, request.station_id)?;
            Some(StatsRow {
                type_id: stats.type_id,
                buy: stats.buy,
                sell: stats.sell,
                regional_average: state.regional_average(request.region_id, *id),
            })
        })
        .collect();
    let response = Json(StatsResponse {
        region_id: request.region_id,
        station_id: request.station_id,
        fetched_at: millis(book.fetched_at),
        types,
    })
    .into_response();
    with_cache(response, "public, max-age=30")
}

/// 批量逐档吃单：估价页成交模式用。每个请求项各自从最优价起吃单，买卖两侧都算；
/// 只读内存里预先排好序的订单簿，不发 ESI 请求。重复的 `typeId` 按出现的每一项各自计算。
#[utoipa::path(
    post,
    path = "/v1/market/walk",
    request_body = WalkRequest,
    responses(
        (status = 200, description = "每个请求项一行，顺序与请求相同", body = WalkResponse),
        (status = 400, description = "物品为空、超过 1000 项或数量不是正整数"),
        (status = 404, description = "不镜像这个星域"),
        (status = 503, description = "数据还没有采集完成"),
    )
)]
async fn walk(State(state): Shared, request: Result<Json<WalkRequest>, JsonRejection>) -> Response {
    // 数量不是整数等格式问题也按 400 回答（默认的 422 对调用方没有额外信息）
    let Ok(Json(request)) = request else {
        return error(StatusCode::BAD_REQUEST, "invalid items");
    };
    if request.items.is_empty()
        || request.items.len() > MAX_WALK_ITEMS
        || request.items.iter().any(|item| item.quantity <= 0)
    {
        return error(StatusCode::BAD_REQUEST, "invalid items");
    }
    if !state.serves(request.region_id) {
        return error(StatusCode::NOT_FOUND, "region is not mirrored");
    }
    let Some(book) = state.store.get(request.region_id) else {
        return not_ready();
    };
    let items: Vec<WalkItem> = request
        .items
        .iter()
        .map(|item| {
            let (buy, sell): (WalkSide, WalkSide) = walk_book(
                book.walk_books.get(&item.type_id),
                request.station_id,
                item.quantity,
            );
            WalkItem {
                type_id: item.type_id,
                quantity: item.quantity,
                buy,
                sell,
                regional_average: state.regional_average(request.region_id, item.type_id),
            }
        })
        .collect();
    let response = Json(WalkResponse {
        region_id: request.region_id,
        station_id: request.station_id,
        fetched_at: millis(book.fetched_at),
        items,
    })
    .into_response();
    with_cache(response, "public, max-age=30")
}

/// 一个物品在星域内的全部原始订单（深度、逐档成交用）。
#[utoipa::path(
    get,
    path = "/v1/market/{region}/{type_id}/orders",
    params(("region" = u32, Path, description = "星域 id"), ("type_id" = u32, Path, description = "物品 id")),
    responses(
        (status = 200, description = "订单", body = Vec<EsiOrder>),
        (status = 404, description = "不镜像这个星域"),
        (status = 503, description = "数据还没有采集完成"),
    )
)]
async fn orders(State(state): Shared, Path((region, type_id)): Path<(u32, u32)>) -> Response {
    if !state.serves(region) {
        return error(StatusCode::NOT_FOUND, "region is not mirrored");
    }
    let Some(book) = state.store.get(region) else {
        return not_ready();
    };
    let list: &[EsiOrder] = book.by_type.get(&type_id).map_or(&[], Vec::as_slice);
    with_cache(Json(list).into_response(), "public, max-age=30")
}

/// 一个物品的全宇宙订单：实时镜像的星域读内存里的订单簿，其余星域读 EVE Ref 订单快照，不额外调用 ESI。
/// 覆盖范围见响应里的 `loadedRegions` / `mirroredRegions`（实时）和 `snapshotRegions`（快照）。
#[utoipa::path(
    get,
    path = "/v1/market/universe/{type_id}/orders",
    params(("type_id" = u32, Path, description = "物品 id")),
    responses(
        (status = 200, description = "订单与覆盖范围", body = UniverseOrders),
        (status = 503, description = "还没有任何星域采集完成"),
    )
)]
async fn universe_orders(State(state): Shared, Path(type_id): Path<u32>) -> Response {
    let mut loaded_regions = Vec::new();
    let mut orders: Vec<UniverseOrder> = Vec::new();
    let mut oldest = i64::MAX;
    let mut newest = 0_i64;
    for region in state.regions() {
        let Some(book) = state.store.get(*region) else {
            continue;
        };
        loaded_regions.push(*region);
        let fetched = millis(book.fetched_at);
        oldest = oldest.min(fetched);
        newest = newest.max(fetched);
        if let Some(list) = book.by_type.get(&type_id) {
            orders.extend(list.iter().map(|order| UniverseOrder {
                order: order.clone(),
                snapshot: false,
            }));
        }
    }
    if loaded_regions.is_empty() {
        return not_ready();
    }
    // 快照库读不出来时只返回实时部分
    let mut snapshot_regions = Vec::new();
    let (mut snapshot_oldest, mut snapshot_newest) = (0, 0);
    match state.snapshot.orders(type_id).await {
        Ok(list) => {
            let meta = state.snapshot.meta();
            // 导入之后镜像星域可能换过：实时镜像的星域一律不用快照
            let regions = meta
                .regions
                .iter()
                .filter(|(region, _)| !state.serves(**region));
            for (region, at) in regions {
                snapshot_regions.push(*region);
                snapshot_oldest = if snapshot_oldest == 0 {
                    *at
                } else {
                    snapshot_oldest.min(*at)
                };
                snapshot_newest = snapshot_newest.max(*at);
            }
            orders.extend(
                list.into_iter()
                    .filter(|(region, _)| !state.serves(*region))
                    .map(|(_, order)| UniverseOrder {
                        order,
                        snapshot: true,
                    }),
            );
        }
        Err(error) => tracing::warn!(%error, "cannot read the universe order snapshot"),
    }
    let mut structures: Vec<i64> = orders
        .iter()
        .map(|o| o.order.location_id)
        .filter(|id| *id >= STRUCTURE_ID_MIN)
        .collect();
    structures.sort_unstable();
    structures.dedup();
    let structure_names = state
        .snapshot
        .structure_names(&structures)
        .await
        .unwrap_or_default();
    let body = UniverseOrders {
        type_id,
        snapshot_regions,
        snapshot_oldest_at: snapshot_oldest,
        snapshot_newest_at: snapshot_newest,
        structure_names,
        mirrored_regions: state.regions().to_vec(),
        loaded_regions,
        oldest_fetched_at: oldest,
        newest_fetched_at: newest,
        orders,
    };
    with_cache(Json(body).into_response(), "public, max-age=30")
}

/// 一个物品的全宇宙历史走势：EVE Ref 每日归档里所有星域合并的日线，比实时晚一到两天，不调用 ESI。
/// 成交量和订单数相加，最高最低取极值，均价按成交量加权。首次回填没做完时 `complete` 为 false。
#[utoipa::path(
    get,
    path = "/v1/market/universe/{type_id}/history",
    params(("type_id" = u32, Path, description = "物品 id")),
    responses(
        (status = 200, description = "走势与已覆盖的日期", body = UniverseHistory),
        (status = 503, description = "历史库不可用"),
    )
)]
async fn universe_history(State(state): Shared, Path(type_id): Path<u32>) -> Response {
    match state.universe_history.history(type_id).await {
        Ok(history) => {
            let cache = if history.complete {
                "public, max-age=300"
            } else {
                "public, max-age=30"
            };
            with_cache(Json(history).into_response(), cache)
        }
        Err(failure) => {
            tracing::warn!(error = %failure, "cannot read the universe market history");
            error(
                StatusCode::SERVICE_UNAVAILABLE,
                "universe history is not usable",
            )
        }
    }
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct StructureNamesRequest {
    pub ids: Vec<i64>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct StructureNamesResponse {
    /// 只有名字公开的建筑（来源 EVE Ref）
    #[schema(value_type = std::collections::HashMap<String, String>)]
    pub names: std::collections::BTreeMap<i64, String>,
}

/// 批量查公开玩家建筑的名字。
#[utoipa::path(
    post,
    path = "/v1/market/structures/names",
    request_body = StructureNamesRequest,
    responses(
        (status = 200, description = "有名字的那些", body = StructureNamesResponse),
        (status = 400, description = "没有 id 或超过 1000 个"),
        (status = 503, description = "建筑列表不可用"),
    )
)]
async fn structure_names(
    State(state): Shared,
    Json(request): Json<StructureNamesRequest>,
) -> Response {
    if request.ids.is_empty() || request.ids.len() > MAX_STRUCTURE_IDS {
        return error(
            StatusCode::BAD_REQUEST,
            "ids must have between 1 and 1000 entries",
        );
    }
    match state.snapshot.structure_names(&request.ids).await {
        Ok(names) => with_cache(
            Json(StructureNamesResponse { names }).into_response(),
            "public, max-age=600",
        ),
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            "structure list is not usable",
        ),
    }
}

/// 历史走势（星域级日线）。按需向 ESI 取并缓存到它给的过期时间。
#[utoipa::path(
    get,
    path = "/v1/market/{region}/{type_id}/history",
    params(("region" = u32, Path, description = "星域 id"), ("type_id" = u32, Path, description = "物品 id")),
    responses(
        (status = 200, description = "按日期升序", body = Vec<HistoryEntry>),
        (status = 404, description = "不镜像这个星域，或物品没有历史"),
        (status = 502, description = "上游失败"),
    )
)]
async fn history(State(state): Shared, Path((region, type_id)): Path<(u32, u32)>) -> Response {
    if !state.serves(region) {
        return error(StatusCode::NOT_FOUND, "region is not mirrored");
    }
    let key = format!("{region}:{type_id}");
    let esi = Arc::clone(&state.esi);
    let result = state
        .history
        .get_or_fetch(&key, || async move {
            let (entries, meta) = esi
                .get_json_interactive::<Vec<HistoryEntry>>(&format!(
                    "/markets/{region}/history/?type_id={type_id}"
                ))
                .await?;
            Ok((entries, meta.expires))
        })
        .await;
    match result {
        Ok(entries) => with_cache(Json(entries).into_response(), "public, max-age=300"),
        Err(failure) => upstream(&failure),
    }
}

/// CCP 参考价（调整价、平均价）。
#[utoipa::path(
    get,
    path = "/v1/market/reference",
    responses(
        (status = 200, description = "参考价", body = Vec<ReferencePrice>),
        (status = 502, description = "上游失败"),
    )
)]
async fn reference(State(state): Shared) -> Response {
    let esi = Arc::clone(&state.esi);
    let result = state
        .reference
        .get_or_fetch("prices", || async move {
            let (prices, meta) = esi
                .get_json_interactive::<Vec<ReferencePrice>>("/markets/prices/")
                .await?;
            Ok((prices, meta.expires))
        })
        .await;
    match result {
        Ok(prices) => with_cache(Json(prices).into_response(), "public, max-age=600"),
        Err(failure) => upstream(&failure),
    }
}

pub fn routes(state: Arc<MarketState>) -> Router {
    Router::new()
        .route("/stats", post(stats))
        .route("/walk", post(walk))
        .route("/reference", get(reference))
        .route("/universe/{type_id}/orders", get(universe_orders))
        .route("/universe/{type_id}/history", get(universe_history))
        .route("/structures/names", post(structure_names))
        .route("/{region}/snapshot", get(snapshot))
        .route("/{region}/{type_id}/orders", get(orders))
        .route("/{region}/{type_id}/history", get(history))
        .with_state(state)
}

#[derive(OpenApi)]
#[openapi(
    paths(
        snapshot,
        stats,
        walk,
        orders,
        universe_orders,
        universe_history,
        structure_names,
        history,
        reference
    ),
    components(schemas(
        Snapshot,
        UniverseOrders,
        UniverseOrder,
        UniverseHistory,
        StructureNamesRequest,
        StructureNamesResponse,
        StatsRequest,
        StatsResponse,
        WalkRequest,
        WalkResponse,
        WalkItem,
        crate::model::WalkItemRequest,
        crate::walk::WalkSide,
        TypeStats,
        StatsRow,
        RegionalAverage,
        EsiOrder,
        HistoryEntry,
        ReferencePrice,
        crate::stats::SideStats,
    ))
)]
pub struct MarketApi;
