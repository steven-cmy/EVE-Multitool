//! ESI 市场数据的结构，也是对外接口的返回结构。

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::stats;
use crate::walk::WalkFill;

/// 一个挂单（字段与 ESI `/markets/{region}/orders` 一致）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct EsiOrder {
    pub order_id: i64,
    pub type_id: u32,
    pub location_id: i64,
    pub price: f64,
    pub volume_remain: i64,
    pub volume_total: i64,
    pub is_buy_order: bool,
    pub duration: i32,
    pub issued: String,
    pub min_volume: i32,
    pub range: String,
    pub system_id: i64,
}

impl EsiOrder {
    pub fn to_stat_order(&self) -> stats::Order {
        stats::Order {
            is_buy_order: self.is_buy_order,
            price: self.price,
            #[allow(clippy::cast_precision_loss)]
            volume_remain: self.volume_remain as f64,
            location_id: self.location_id,
            type_id: i64::from(self.type_id),
        }
    }
}

/// 历史走势的一天（星域级日线）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct HistoryEntry {
    pub date: String,
    pub average: f64,
    pub highest: f64,
    pub lowest: f64,
    pub volume: i64,
    pub order_count: i64,
}

/// CCP 参考价。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct ReferencePrice {
    pub type_id: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub adjusted_price: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub average_price: Option<f64>,
}

/// 一个物品的买卖统计。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct TypeStats {
    pub type_id: u32,
    pub buy: stats::SideStats,
    pub sell: stats::SideStats,
    /// 星域最近一个完整交易日的成交均价；没有数据时为 null（M5）
    #[serde(default)]
    pub regional_average: Option<RegionalAverage>,
}

/// 星域均价（最近一个完整交易日）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct RegionalAverage {
    pub average: f64,
    pub volume: i64,
    pub date: String,
}

/// 星域快照：该星域（或其中一个空间站）所有物品的统计。
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub region_id: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub station_id: Option<i64>,
    /// 采集完成的时间（毫秒时间戳）
    pub fetched_at: i64,
    /// ESI 说的下次更新时间（毫秒时间戳），未知时为 0
    pub expires_at: i64,
    pub types: Vec<TypeStats>,
}

/// 批量统计请求。
#[derive(Debug, Clone, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct StatsRequest {
    pub region_id: u32,
    #[serde(default)]
    pub station_id: Option<i64>,
    pub type_ids: Vec<u32>,
}

/// 批量统计结果；没有订单的物品不出现在里面。
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct StatsResponse {
    pub region_id: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub station_id: Option<i64>,
    pub fetched_at: i64,
    pub types: Vec<TypeStats>,
}

/// 成交模式批量请求中的一项。
#[derive(Debug, Clone, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct WalkItemRequest {
    pub type_id: u32,
    pub quantity: i64,
}

/// 成交模式批量请求。
#[derive(Debug, Clone, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct WalkRequest {
    pub region_id: u32,
    #[serde(default)]
    pub station_id: Option<i64>,
    pub items: Vec<WalkItemRequest>,
}

/// 成交模式单个物品的结果。
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct WalkItemResult {
    pub type_id: u32,
    pub quantity: i64,
    pub buy: WalkFill,
    pub sell: WalkFill,
    /// 星域均价；没有数据时为 null
    #[serde(default)]
    pub regional_average: Option<RegionalAverage>,
}

/// 成交模式批量响应；items 与请求顺序相同，每个请求项都有一行。
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct WalkResponse {
    pub region_id: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub station_id: Option<i64>,
    pub fetched_at: i64,
    pub items: Vec<WalkItemResult>,
}

/// 全宇宙聚合：某个物品在所有已镜像星域里的订单，连同覆盖范围。
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UniverseOrders {
    pub type_id: u32,
    /// 后端配置要镜像的星域
    pub mirrored_regions: Vec<u32>,
    /// 其中已经采集到数据、计入 `orders` 的星域
    pub loaded_regions: Vec<u32>,
    /// 计入的各星域里最旧的采集时间（毫秒时间戳）
    pub oldest_fetched_at: i64,
    /// 计入的各星域里最新的采集时间（毫秒时间戳）
    pub newest_fetched_at: i64,
    pub orders: Vec<EsiOrder>,
}
