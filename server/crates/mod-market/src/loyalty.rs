//! LP 兑换：NPC 军团忠诚点商店里能换到什么（挂在 `/v1/market/lp/`）。
//!
//! 唯一来源是 ESI 的公开接口（SDE 里没有这份数据）：
//! - `GET /corporations/npccorps/`：NPC 军团列表；
//! - `GET /loyalty/stores/{corporation_id}/offers/`：一个军团的兑换清单，没有商店的返回空数组。
//!
//! 上游缓存每天 11:05 UTC 刷新，这里每天 11:20 UTC 拉一次；启动时库里的数据超过 24 小时也拉。
//! 一个军团一个军团按顺序请求（不并发，走共用的 ESI 闸门，请求之间再隔一小段）。
//! 全部成功才整体替换，任何一个失败就保留旧数据，下一天再来。

use std::collections::HashMap;
use std::path::Path;
use std::str::FromStr;
use std::sync::{Arc, PoisonError, RwLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::{
    extract::{Query, State},
    http::{header, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use eve_core::daily::seconds_until;
use serde::{Deserialize, Serialize};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::{Row, SqlitePool};
use tokio::sync::OnceCell;
use tracing::{info, warn};
use utoipa::{IntoParams, OpenApi, ToSchema};

use crate::esi::EsiClient;

/// 每天几点拉（UTC，当天的第几分钟）：11:20，在上游 11:05 刷新之后。
const PULL_MINUTE: u32 = 11 * 60 + 20;
/// 启动时库里的数据比这个旧就马上拉
const STALE_AFTER_S: u64 = 24 * 3600;
/// 两个军团之间的间隔：总共不到三百个请求，没必要一口气打完
const REQUEST_PAUSE: Duration = Duration::from_millis(100);
const CACHE: &str = "public, max-age=3600";

// ---------- 数据结构 ----------

/// 兑换时除 LP 和 ISK 外还要交出的物品。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all(serialize = "camelCase"))]
#[schema(rename_all = "camelCase")]
pub struct RequiredItem {
    pub type_id: u32,
    pub quantity: i64,
}

/// ESI 返回的一条兑换。
#[derive(Debug, Clone, Deserialize)]
struct EsiOffer {
    offer_id: i64,
    type_id: u32,
    quantity: i64,
    lp_cost: i64,
    isk_cost: i64,
    #[serde(default)]
    ak_cost: i64,
    #[serde(default)]
    required_items: Vec<RequiredItem>,
}

/// 某个军团的一条兑换。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct LpOffer {
    pub offer_id: i64,
    pub corporation_id: u32,
    /// 一次换到多少个
    pub quantity: i64,
    pub lp_cost: i64,
    pub isk_cost: i64,
    pub ak_cost: i64,
    pub required_items: Vec<RequiredItem>,
}

/// 一次完整拉取的结果。
#[derive(Debug, Default)]
pub struct Pulled {
    /// 有商店的军团数
    pub corporations: usize,
    /// （产出物品, 兑换）
    pub offers: Vec<(u32, LpOffer)>,
}

// ---------- 存储 ----------

const SCHEMA: &[&str] = &[
    "CREATE TABLE IF NOT EXISTS lp_snapshot (id INTEGER PRIMARY KEY CHECK (id = 1), pulled_at INTEGER NOT NULL, corporations INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS lp_offer (corporation_id INTEGER NOT NULL, offer_id INTEGER NOT NULL, type_id INTEGER NOT NULL, quantity INTEGER NOT NULL, lp_cost INTEGER NOT NULL, isk_cost INTEGER NOT NULL, ak_cost INTEGER NOT NULL, required_items TEXT NOT NULL)",
];

#[derive(Default)]
struct Data {
    /// 毫秒时间戳；还没有数据为 0
    pulled_at: i64,
    corporations: usize,
    by_type: HashMap<u32, Vec<LpOffer>>,
}

pub struct LoyaltyStore {
    pool: SqlitePool,
    schema: OnceCell<()>,
    data: RwLock<Data>,
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
}

fn group(offers: Vec<(u32, LpOffer)>) -> HashMap<u32, Vec<LpOffer>> {
    let mut by_type: HashMap<u32, Vec<LpOffer>> = HashMap::new();
    for (type_id, offer) in offers {
        by_type.entry(type_id).or_default().push(offer);
    }
    for list in by_type.values_mut() {
        list.sort_by_key(|o| (o.lp_cost, o.isk_cost, o.corporation_id, o.offer_id));
    }
    by_type
}

impl LoyaltyStore {
    pub fn open(data_dir: &str) -> Self {
        let _ = std::fs::create_dir_all(data_dir);
        let options = SqliteConnectOptions::new()
            .filename(Path::new(data_dir).join("loyalty.db"))
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Normal)
            .busy_timeout(Duration::from_secs(30));
        Self::from_pool(
            SqlitePoolOptions::new()
                .max_connections(2)
                .connect_lazy_with(options),
        )
    }

    pub fn in_memory() -> Self {
        let options = SqliteConnectOptions::from_str("sqlite::memory:").expect("valid sqlite url");
        // 内存库跟着连接走：连接不能被回收
        Self::from_pool(
            SqlitePoolOptions::new()
                .max_connections(1)
                .min_connections(1)
                .idle_timeout(None)
                .max_lifetime(None)
                .connect_lazy_with(options),
        )
    }

    fn from_pool(pool: SqlitePool) -> Self {
        Self {
            pool,
            schema: OnceCell::new(),
            data: RwLock::new(Data::default()),
        }
    }

    /// 建表并把库里的数据读进内存（只做一次）。
    pub async fn ready(&self) -> Result<(), sqlx::Error> {
        self.schema
            .get_or_try_init(|| async {
                for statement in SCHEMA {
                    sqlx::query(*statement).execute(&self.pool).await?;
                }
                let Some(meta) =
                    sqlx::query("SELECT pulled_at, corporations FROM lp_snapshot WHERE id = 1")
                        .fetch_optional(&self.pool)
                        .await?
                else {
                    return Ok(());
                };
                let rows = sqlx::query("SELECT corporation_id, offer_id, type_id, quantity, lp_cost, isk_cost, ak_cost, required_items FROM lp_offer")
                    .fetch_all(&self.pool)
                    .await?;
                let offers = rows
                    .iter()
                    .filter_map(|row| {
                        let required: &str = row.get("required_items");
                        Some((
                            u32::try_from(row.get::<i64, _>("type_id")).ok()?,
                            LpOffer {
                                offer_id: row.get("offer_id"),
                                corporation_id: u32::try_from(row.get::<i64, _>("corporation_id"))
                                    .ok()?,
                                quantity: row.get("quantity"),
                                lp_cost: row.get("lp_cost"),
                                isk_cost: row.get("isk_cost"),
                                ak_cost: row.get("ak_cost"),
                                required_items: serde_json::from_str::<Vec<StoredItem>>(required)
                                    .ok()?
                                    .into_iter()
                                    .map(|item| RequiredItem {
                                        type_id: item.type_id,
                                        quantity: item.quantity,
                                    })
                                    .collect(),
                            },
                        ))
                    })
                    .collect();
                *self.data.write().unwrap_or_else(PoisonError::into_inner) = Data {
                    pulled_at: meta.get("pulled_at"),
                    corporations: usize::try_from(meta.get::<i64, _>("corporations")).unwrap_or(0),
                    by_type: group(offers),
                };
                Ok::<(), sqlx::Error>(())
            })
            .await?;
        Ok(())
    }

    fn read(&self) -> std::sync::RwLockReadGuard<'_, Data> {
        self.data.read().unwrap_or_else(PoisonError::into_inner)
    }

    /// 上次完整拉取的时间（毫秒）；没有为 0。
    pub fn pulled_at(&self) -> i64 {
        self.read().pulled_at
    }

    /// 整体替换：先在一个事务里写库，成功后再换内存里的那份。
    pub async fn replace(&self, pulled: Pulled) -> Result<(), sqlx::Error> {
        self.ready().await?;
        let pulled_at = now_ms();
        let mut tx = self.pool.begin().await?;
        sqlx::query("DELETE FROM lp_offer")
            .execute(&mut *tx)
            .await?;
        for (type_id, offer) in &pulled.offers {
            let required: Vec<StoredItem> = offer
                .required_items
                .iter()
                .map(|item| StoredItem {
                    type_id: item.type_id,
                    quantity: item.quantity,
                })
                .collect();
            sqlx::query("INSERT INTO lp_offer (corporation_id, offer_id, type_id, quantity, lp_cost, isk_cost, ak_cost, required_items) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
                .bind(i64::from(offer.corporation_id))
                .bind(offer.offer_id)
                .bind(i64::from(*type_id))
                .bind(offer.quantity)
                .bind(offer.lp_cost)
                .bind(offer.isk_cost)
                .bind(offer.ak_cost)
                .bind(serde_json::to_string(&required).unwrap_or_else(|_| "[]".to_owned()))
                .execute(&mut *tx)
                .await?;
        }
        sqlx::query("INSERT INTO lp_snapshot (id, pulled_at, corporations) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET pulled_at = excluded.pulled_at, corporations = excluded.corporations")
            .bind(pulled_at)
            .bind(i64::try_from(pulled.corporations).unwrap_or(i64::MAX))
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        *self.data.write().unwrap_or_else(PoisonError::into_inner) = Data {
            pulled_at,
            corporations: pulled.corporations,
            by_type: group(pulled.offers),
        };
        Ok(())
    }

    pub fn status(&self) -> serde_json::Value {
        let data = self.read();
        serde_json::json!({
            "pulledAt": data.pulled_at,
            "corporations": data.corporations,
            "offers": data.by_type.values().map(Vec::len).sum::<usize>(),
            "types": data.by_type.len(),
        })
    }
}

/// 库里 `required_items` 的写法（字段名固定，和接口的命名无关）。
#[derive(Serialize, Deserialize)]
struct StoredItem {
    type_id: u32,
    quantity: i64,
}

// ---------- 拉取 ----------

/// 把所有 NPC 军团的兑换清单拉一遍；任何一个请求失败就整个失败。
async fn fetch_all(esi: &EsiClient, pause: Duration) -> Result<Pulled, String> {
    let (corporations, _) = esi
        .get_json::<Vec<u32>>("/corporations/npccorps/")
        .await
        .map_err(|error| format!("npc corporation list: {error}"))?;
    let mut pulled = Pulled::default();
    for corporation_id in corporations {
        tokio::time::sleep(pause).await;
        let (offers, _) = esi
            .get_json::<Vec<EsiOffer>>(&format!("/loyalty/stores/{corporation_id}/offers/"))
            .await
            .map_err(|error| format!("offers of corporation {corporation_id}: {error}"))?;
        if offers.is_empty() {
            continue;
        }
        pulled.corporations += 1;
        pulled.offers.extend(offers.into_iter().map(|offer| {
            (
                offer.type_id,
                LpOffer {
                    offer_id: offer.offer_id,
                    corporation_id,
                    quantity: offer.quantity,
                    lp_cost: offer.lp_cost,
                    isk_cost: offer.isk_cost,
                    ak_cost: offer.ak_cost,
                    required_items: offer.required_items,
                },
            )
        }));
    }
    // 一条兑换都没有一定是上游出了问题，不拿它覆盖旧数据
    if pulled.offers.is_empty() {
        return Err("no offers at all".to_owned());
    }
    Ok(pulled)
}

/// 拉一次并整体替换，返回（有商店的军团数, 兑换条数）；失败时旧数据原样保留。
pub async fn pull_once(
    store: &LoyaltyStore,
    esi: &EsiClient,
    pause: Duration,
) -> Result<(usize, usize), String> {
    let pulled = fetch_all(esi, pause).await?;
    let counts = (pulled.corporations, pulled.offers.len());
    store.replace(pulled).await.map_err(|e| e.to_string())?;
    Ok(counts)
}

async fn run_round(store: &LoyaltyStore, esi: &EsiClient) {
    let started = std::time::Instant::now();
    match pull_once(store, esi, REQUEST_PAUSE).await {
        Ok((corporations, offers)) => info!(
            corporations,
            offers,
            seconds = started.elapsed().as_secs(),
            "loyalty store offers imported"
        ),
        Err(error) => warn!(%error, "loyalty store round failed, keeping the old data"),
    }
}

/// 常驻任务：启动时数据旧了就拉，之后每天 11:20 UTC 拉。
pub async fn run_puller(store: Arc<LoyaltyStore>, esi: Arc<EsiClient>) {
    if let Err(error) = store.ready().await {
        warn!(%error, "loyalty database is not usable, puller stopped");
        return;
    }
    let age_s = u64::try_from((now_ms() - store.pulled_at()) / 1000).unwrap_or(0);
    if age_s > STALE_AFTER_S {
        run_round(&store, &esi).await;
    }
    loop {
        let now = u64::try_from(now_ms() / 1000).unwrap_or(0);
        tokio::time::sleep(Duration::from_secs(seconds_until(now, PULL_MINUTE))).await;
        run_round(&store, &esi).await;
    }
}

// ---------- 接口 ----------

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct LpTypesResponse {
    /// 拉取时间（毫秒时间戳）
    pub pulled_at: i64,
    /// 能用 LP 换到的物品
    pub type_ids: Vec<u32>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct LpOffersResponse {
    /// 拉取时间（毫秒时间戳）
    pub pulled_at: i64,
    pub offers: Vec<LpOffer>,
}

#[derive(Debug, Deserialize, IntoParams)]
pub struct LpOffersQuery {
    pub type_id: u32,
}

type Shared = State<Arc<LoyaltyStore>>;

fn unavailable() -> Response {
    let mut response = (
        StatusCode::SERVICE_UNAVAILABLE,
        Json(serde_json::json!({ "error": "no loyalty store data yet" })),
    )
        .into_response();
    response
        .headers_mut()
        .insert(header::RETRY_AFTER, HeaderValue::from_static("60"));
    response
}

fn cached<T: Serialize>(body: T) -> Response {
    let mut response = Json(body).into_response();
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static(CACHE));
    response
}

async fn loaded(store: &LoyaltyStore) -> bool {
    store.ready().await.is_ok() && store.pulled_at() > 0
}

/// 能在 NPC 军团忠诚点商店换到的物品列表。
#[utoipa::path(
    get,
    path = "/v1/market/lp/types",
    responses(
        (status = 200, description = "物品 id 列表", body = LpTypesResponse),
        (status = 503, description = "还没有拉到数据"),
    )
)]
async fn types(State(store): Shared) -> Response {
    if !loaded(&store).await {
        return unavailable();
    }
    let data = store.read();
    let mut type_ids: Vec<u32> = data.by_type.keys().copied().collect();
    type_ids.sort_unstable();
    cached(LpTypesResponse {
        pulled_at: data.pulled_at,
        type_ids,
    })
}

/// 一个物品的全部兑换方式；没有就是空数组。
#[utoipa::path(
    get,
    path = "/v1/market/lp/offers",
    params(LpOffersQuery),
    responses(
        (status = 200, description = "兑换方式", body = LpOffersResponse),
        (status = 503, description = "还没有拉到数据"),
    )
)]
async fn offers(State(store): Shared, Query(query): Query<LpOffersQuery>) -> Response {
    if !loaded(&store).await {
        return unavailable();
    }
    let data = store.read();
    cached(LpOffersResponse {
        pulled_at: data.pulled_at,
        offers: data
            .by_type
            .get(&query.type_id)
            .cloned()
            .unwrap_or_default(),
    })
}

pub fn routes(store: Arc<LoyaltyStore>) -> Router {
    Router::new()
        .route("/lp/types", get(types))
        .route("/lp/offers", get(offers))
        .with_state(store)
}

#[derive(OpenApi)]
#[openapi(
    paths(types, offers),
    components(schemas(LpTypesResponse, LpOffersResponse, LpOffer, RequiredItem))
)]
pub struct LoyaltyApi;
