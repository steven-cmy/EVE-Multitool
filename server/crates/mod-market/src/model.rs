//! ESI 市场数据的结构，也是对外接口的返回结构。

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::regional::RegionalAverage;
use crate::stats;
use crate::walk::WalkSide;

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
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct TypeStats {
    pub type_id: u32,
    pub buy: stats::SideStats,
    pub sell: stats::SideStats,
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

/// 批量统计的一行：买卖统计加星域均价。
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct StatsRow {
    pub type_id: u32,
    pub buy: stats::SideStats,
    pub sell: stats::SideStats,
    /// 最近一个完整交易日的星域均价；没有数据时为 null
    pub regional_average: Option<RegionalAverage>,
}

/// 批量统计结果；没有订单的物品不出现在里面。
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct StatsResponse {
    pub region_id: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub station_id: Option<i64>,
    pub fetched_at: i64,
    pub types: Vec<StatsRow>,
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
    /// 实时镜像之外、由 EVE Ref 订单快照补上的星域；快照还没有时为空
    pub snapshot_regions: Vec<u32>,
    /// 这些星域里最旧的快照时间（毫秒时间戳），没有快照时为 0
    pub snapshot_oldest_at: i64,
    /// 这些星域里最新的快照时间（毫秒时间戳），没有快照时为 0
    pub snapshot_newest_at: i64,
    pub orders: Vec<UniverseOrder>,
    /// 订单里出现的、名字公开的玩家建筑（id -> 名字，来源 EVE Ref）
    #[schema(value_type = std::collections::HashMap<String, String>)]
    pub structure_names: std::collections::BTreeMap<i64, String>,
}

/// 全宇宙列表里的一张订单。
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct UniverseOrder {
    #[serde(flatten)]
    pub order: EsiOrder,
    /// 来自 EVE Ref 快照（不是实时镜像）时为 true，否则不带这个字段
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub snapshot: bool,
}

/// 逐档吃单的一个物品。
#[derive(Debug, Clone, Copy, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct WalkItemRequest {
    pub type_id: u32,
    /// 要成交的数量，必须是正整数
    pub quantity: i64,
}

/// 批量逐档吃单请求。
#[derive(Debug, Clone, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct WalkRequest {
    pub region_id: u32,
    /// 省略 = 整个星域
    #[serde(default)]
    pub station_id: Option<i64>,
    /// 1～1000 项；重复的 `typeId` 按出现的每一项各自计算
    pub items: Vec<WalkItemRequest>,
}

/// 一个物品买卖两侧的成交结果。
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct WalkItem {
    pub type_id: u32,
    pub quantity: i64,
    pub buy: WalkSide,
    pub sell: WalkSide,
    /// 最近一个完整交易日的星域均价；没有数据时为 null
    pub regional_average: Option<RegionalAverage>,
}

/// 批量逐档吃单结果：每个请求项都有一行，顺序与请求相同。
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct WalkResponse {
    pub region_id: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub station_id: Option<i64>,
    pub fetched_at: i64,
    pub items: Vec<WalkItem>,
}
