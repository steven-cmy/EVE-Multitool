//! 逐档吃单（成交模式）。规则与前端 `src/modules/appraisal/domain/pricing.ts` 的
//! `walkOrders` 完全一致，两边共用 `fixtures/appraisal-walk/*.json` 夹具。

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::model::EsiOrder;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct WalkFill {
    pub filled: i64,
    pub total: f64,
    pub average: f64,
    pub short: bool,
}

impl Default for WalkFill {
    fn default() -> Self {
        Self {
            filled: 0,
            total: 0.0,
            average: 0.0,
            short: true,
        }
    }
}

/// 吃单只需要这些字段；在 `MarketStore::put` 时按买卖两侧拆好并排序存下来。
#[derive(Debug, Clone, PartialEq)]
pub struct WalkOrder {
    pub price: f64,
    pub volume_remain: i64,
    pub min_volume: i32,
    pub location_id: i64,
}

impl From<&EsiOrder> for WalkOrder {
    fn from(order: &EsiOrder) -> Self {
        Self {
            price: order.price,
            volume_remain: order.volume_remain,
            min_volume: order.min_volume,
            location_id: order.location_id,
        }
    }
}

/// 一个物品的订单簿：买单价格降序、卖单价格升序（最优在前）。
#[derive(Debug, Clone, Default)]
pub struct SortedOrders {
    pub buy: Vec<WalkOrder>,
    pub sell: Vec<WalkOrder>,
}

impl SortedOrders {
    pub fn from_orders(orders: &[EsiOrder]) -> Self {
        let mut buy: Vec<WalkOrder> = orders
            .iter()
            .filter(|order| order.is_buy_order)
            .map(WalkOrder::from)
            .collect();
        let mut sell: Vec<WalkOrder> = orders
            .iter()
            .filter(|order| !order.is_buy_order)
            .map(WalkOrder::from)
            .collect();
        // 稳定排序，和前端的 Array.prototype.sort 一致
        buy.sort_by(|a, b| b.price.total_cmp(&a.price));
        sell.sort_by(|a, b| a.price.total_cmp(&b.price));
        Self { buy, sell }
    }
}

/// 对一侧已排好序的订单逐档吃单。`station_id` 有值时只吃该空间站的订单。
pub fn walk_side(side: &[WalkOrder], station_id: Option<i64>, quantity: i64) -> WalkFill {
    if quantity <= 0 {
        return WalkFill::default();
    }
    let mut filled = 0_i64;
    let mut total = 0.0_f64;
    for order in side {
        if station_id.is_some_and(|id| order.location_id != id) {
            continue;
        }
        let remaining = quantity - filled;
        if remaining <= 0 {
            break;
        }
        let min_volume = i64::from(order.min_volume);
        if remaining < min_volume.min(order.volume_remain) {
            continue;
        }
        let taken = order.volume_remain.min(remaining).max(0);
        filled += taken;
        total += taken as f64 * order.price;
    }
    WalkFill {
        filled,
        total,
        average: if filled > 0 {
            total / filled as f64
        } else {
            0.0
        },
        short: filled < quantity,
    }
}

/// 某一物品的买卖两侧成交结果。
pub fn walk_orders(
    orders: &SortedOrders,
    station_id: Option<i64>,
    quantity: i64,
) -> (WalkFill, WalkFill) {
    (
        walk_side(&orders.buy, station_id, quantity),
        walk_side(&orders.sell, station_id, quantity),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;
    use std::fs;
    use std::path::PathBuf;

    #[derive(Debug, Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct ExpectedFill {
        filled: i64,
        total: f64,
        average: f64,
        short: bool,
    }

    #[derive(Debug, Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct ExpectedItem {
        type_id: u32,
        quantity: i64,
        buy: ExpectedFill,
        sell: ExpectedFill,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Fixture {
        name: String,
        #[serde(default)]
        station_id: Option<i64>,
        orders: Vec<EsiOrder>,
        items: Vec<ExpectedItem>,
    }

    fn close(actual: f64, expected: f64) -> bool {
        (actual - expected).abs() <= 1e-9 * actual.abs().max(expected.abs()).max(1.0)
    }

    fn same_fill(actual: &WalkFill, expected: &ExpectedFill) -> bool {
        actual.filled == expected.filled
            && actual.short == expected.short
            && close(actual.total, expected.total)
            && close(actual.average, expected.average)
    }

    /// 和前端共用的夹具：两边算出来的结果必须一致。
    #[test]
    fn matches_shared_fixtures() {
        let dir =
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../fixtures/appraisal-walk");
        let mut checked = 0;
        for entry in fs::read_dir(&dir).expect("fixtures/appraisal-walk exists") {
            let path = entry.unwrap().path();
            if path.extension().is_none_or(|ext| ext != "json") {
                continue;
            }
            let fixture: Fixture =
                serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
            for item in &fixture.items {
                let orders: Vec<EsiOrder> = fixture
                    .orders
                    .iter()
                    .filter(|order| order.type_id == item.type_id)
                    .cloned()
                    .collect();
                let sorted = SortedOrders::from_orders(&orders);
                let (buy, sell) = walk_orders(&sorted, fixture.station_id, item.quantity);
                assert!(
                    same_fill(&buy, &item.buy),
                    "{} type {}: buy differs\n{actual:?}\n{expected:?}",
                    fixture.name,
                    item.type_id,
                    actual = buy,
                    expected = item.buy
                );
                assert!(
                    same_fill(&sell, &item.sell),
                    "{} type {}: sell differs\n{actual:?}\n{expected:?}",
                    fixture.name,
                    item.type_id,
                    actual = sell,
                    expected = item.sell
                );
                checked += 1;
            }
        }
        assert!(checked >= 6, "expected shared fixtures, found {checked}");
    }

    #[test]
    fn empty_side_is_short() {
        let fill = walk_side(&[], None, 10);
        assert_eq!(fill.filled, 0);
        assert!(fill.short);
        assert_eq!(fill.average, 0.0);
    }
}
