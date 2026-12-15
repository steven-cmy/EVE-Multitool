//! `/v1/market/*` 接口。

use std::sync::Arc;

use axum::{
    extract::{rejection::JsonRejection, Path, Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use utoipa::{IntoParams, OpenApi};

use crate::backfill::EsiBackfillQueue;
use crate::cache::TtlCache;
use crate::esi::{EsiClient, EsiError};
use crate::history::{today_utc, MarketHistoryStore};
use crate::model::{
    EsiOrder, HistoryEntry, ReferencePrice, RegionalAverage, Snapshot, StatsRequest, StatsResponse,
    TypeStats, UniverseOrders, WalkItemResult, WalkRequest, WalkResponse,
};
use crate::store::{millis, MarketStore};

/// 批量统计一次最多问多少个物品
pub const MAX_STATS_TYPES: usize = 1000;
const SNAPSHOT_CACHE_CONTROL: &str = "public, s-maxage=60, stale-while-revalidate=300";

pub struct MarketState {
    esi: Arc<EsiClient>,
    store: Arc<MarketStore>,
    regions: Vec<u32>,
    history: Arc<MarketHistoryStore>,
    backfill: Arc<EsiBackfillQueue>,
    history_cache: TtlCache<Vec<HistoryEntry>>,
    reference: TtlCache<Vec<ReferencePrice>>,
}

impl MarketState {
    pub fn new(esi: Arc<EsiClient>, regions: Vec<u32>) -> Self {
        Self::with_history(
            esi,
            regions,
            Arc::new(MarketHistoryStore::in_memory()),
            Arc::new(EsiBackfillQueue::new()),
        )
    }

    pub fn with_history(
        esi: Arc<EsiClient>,
        regions: Vec<u32>,
        history: Arc<MarketHistoryStore>,
        backfill: Arc<EsiBackfillQueue>,
    ) -> Self {
        Self {
            esi,
            store: Arc::new(MarketStore::default()),
            regions,
            history,
            backfill,
            history_cache: TtlCache::default(),
            reference: TtlCache::default(),
        }
    }

    pub fn esi(&self) -> &Arc<EsiClient> {
        &self.esi
    }

    pub fn store(&self) -> &Arc<MarketStore> {
        &self.store
    }

    pub fn history_store(&self) -> &Arc<MarketHistoryStore> {
        &self.history
    }

    pub fn backfill(&self) -> &Arc<EsiBackfillQueue> {
        &self.backfill
    }

    pub fn regions(&self) -> &[u32] {
        &self.regions
    }

    /// 从本地 SQLite 读星域均价；没有的放进 ESI 补缺队列（本次响应仍为 null，不等待外部请求）。
    async fn regional_averages(
        &self,
        region: u32,
        type_ids: &[u32],
    ) -> std::collections::HashMap<u32, RegionalAverage> {
        let today = today_utc();
        let found = self
            .history
            .lookup_many(region, type_ids, &today)
            .await
            .unwrap_or_default();
        let missing: Vec<(u32, u32)> = type_ids
            .iter()
            .copied()
            .filter(|id| !found.contains_key(id))
            .map(|id| (region, id))
            .collect();
        if !missing.is_empty() {
            self.backfill.enqueue(missing).await;
        }
        found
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
    let averages = state
        .regional_averages(request.region_id, &request.type_ids)
        .await;
    let types: Vec<TypeStats> = request
        .type_ids
        .iter()
        .filter_map(|id| {
            book.stats_for(*id, request.station_id).map(|mut stats| {
                stats.regional_average = averages.get(id).cloned();
                stats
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

/// 成交模式批量吃单：按请求顺序返回每个物品的买卖两侧成交结果。
/// 重复的 typeId 按出现的每一项各自计算（前端已合并，正常不会出现）。
#[utoipa::path(
    post,
    path = "/v1/market/walk",
    request_body = WalkRequest,
    responses(
        (status = 200, description = "逐档吃单结果，items 与请求顺序相同", body = WalkResponse),
        (status = 400, description = "items 为空、超过 1000 项或数量不是正整数"),
        (status = 404, description = "不镜像这个星域"),
        (status = 503, description = "数据还没有采集完成"),
    )
)]
async fn walk(State(state): Shared, request: Result<Json<WalkRequest>, JsonRejection>) -> Response {
    let Json(request) = match request {
        Ok(value) => value,
        Err(_) => return error(StatusCode::BAD_REQUEST, "invalid request body"),
    };
    if request.items.is_empty() || request.items.len() > MAX_STATS_TYPES {
        return error(
            StatusCode::BAD_REQUEST,
            "items must contain 1 to 1000 entries",
        );
    }
    if request.items.iter().any(|item| item.quantity <= 0) {
        return error(
            StatusCode::BAD_REQUEST,
            "quantity must be a positive integer",
        );
    }
    if !state.serves(request.region_id) {
        return error(StatusCode::NOT_FOUND, "region is not mirrored");
    }
    let Some(book) = state.store.get(request.region_id) else {
        return not_ready();
    };
    let type_ids: Vec<u32> = request.items.iter().map(|item| item.type_id).collect();
    let averages = state.regional_averages(request.region_id, &type_ids).await;
    let items = request
        .items
        .iter()
        .map(|item| {
            let (buy, sell) = book.walk_for(item.type_id, request.station_id, item.quantity);
            WalkItemResult {
                type_id: item.type_id,
                quantity: item.quantity,
                buy,
                sell,
                regional_average: averages.get(&item.type_id).cloned(),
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

/// 一个物品在所有已镜像星域里的订单（全宇宙市场）。只读内存里的订单簿，不额外调用 ESI；
/// 还没采集到的星域不计入，响应里的 `loadedRegions` / `mirroredRegions` 告诉前端覆盖了多少。
#[utoipa::path(
    get,
    path = "/v1/market/universe/{type_id}/orders",
    params(("type_id" = u32, Path, description = "物品 id")),
    responses(
        (status = 200, description = "已镜像星域里的订单与覆盖范围", body = UniverseOrders),
        (status = 503, description = "还没有任何星域采集完成"),
    )
)]
async fn universe_orders(State(state): Shared, Path(type_id): Path<u32>) -> Response {
    let mut loaded_regions = Vec::new();
    let mut orders: Vec<EsiOrder> = Vec::new();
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
            orders.extend(list.iter().cloned());
        }
    }
    if loaded_regions.is_empty() {
        return not_ready();
    }
    let body = UniverseOrders {
        type_id,
        mirrored_regions: state.regions().to_vec(),
        loaded_regions,
        oldest_fetched_at: oldest,
        newest_fetched_at: newest,
        orders,
    };
    with_cache(Json(body).into_response(), "public, max-age=30")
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
        .history_cache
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
        .route("/{region}/snapshot", get(snapshot))
        .route("/{region}/{type_id}/orders", get(orders))
        .route("/{region}/{type_id}/history", get(history))
        .with_state(state)
}

#[derive(OpenApi)]
#[openapi(
    paths(snapshot, stats, walk, orders, universe_orders, history, reference),
    components(schemas(
        Snapshot,
        UniverseOrders,
        StatsRequest,
        StatsResponse,
        TypeStats,
        crate::model::RegionalAverage,
        WalkRequest,
        crate::model::WalkItemRequest,
        WalkResponse,
        WalkItemResult,
        crate::walk::WalkFill,
        EsiOrder,
        HistoryEntry,
        ReferencePrice,
        crate::stats::SideStats,
    ))
)]
pub struct MarketApi;
