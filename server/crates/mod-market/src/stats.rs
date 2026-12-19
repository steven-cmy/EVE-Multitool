//! 市场统计。口径与前端 `src/core/capabilities/prices/stats.ts` 完全一致，
//! 两边共用 `contracts/testdata/market-stats/*.json` 夹具；改口径时两边一起改并重新生成夹具。

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

/// 统计用到的订单字段。数量用 f64，和前端的 number 运算保持一致。
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Order {
    pub is_buy_order: bool,
    pub price: f64,
    pub volume_remain: f64,
    pub location_id: i64,
    pub type_id: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SideStats {
    /// 买单 = 最高价，卖单 = 最低价
    pub best: f64,
    /// 按剩余数量加权的平均价
    pub weighted_average: f64,
    pub median: f64,
    /// 5% 价：剔除垃圾单后，最优的 5% 挂单数量的加权平均价
    pub percentile: f64,
    pub volume: f64,
    pub order_count: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize, ToSchema)]
pub struct Stats {
    pub buy: SideStats,
    pub sell: SideStats,
}

/// 5%
const PERCENTILE: f64 = 0.05;
/// 偏离最优价超过这个倍数的订单视为垃圾单，不计入 5% 价
const OUTLIER_FACTOR: f64 = 10.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Side {
    Buy,
    Sell,
}

fn median_of_sorted(values: &[f64]) -> f64 {
    let count = values.len();
    if count == 0 {
        return 0.0;
    }
    let middle = count / 2;
    if count % 2 == 1 {
        values[middle]
    } else {
        (values[middle - 1] + values[middle]) / 2.0
    }
}

fn best_volume_average(by_best_price: &[&Order]) -> f64 {
    let best = by_best_price.first().map_or(0.0, |order| order.price);
    let kept: Vec<&&Order> = by_best_price
        .iter()
        .filter(|order| {
            order.price * OUTLIER_FACTOR >= best && order.price <= best * OUTLIER_FACTOR
        })
        .collect();
    let target = kept
        .iter()
        .fold(0.0, |sum, order| sum + order.volume_remain)
        * PERCENTILE;
    if target <= 0.0 {
        return 0.0;
    }
    let mut remaining = target;
    let mut total = 0.0;
    for order in kept {
        let taken = order.volume_remain.min(remaining);
        total += order.price * taken;
        remaining -= taken;
        if remaining <= 0.0 {
            break;
        }
    }
    total / target
}

/// 一侧（买或卖）的统计。传进来的顺序无所谓，内部按「最优价在前」重排。
pub fn compute_side(orders: &[&Order], side: Side) -> SideStats {
    if orders.is_empty() {
        return SideStats::default();
    }
    let mut by_best_price: Vec<&Order> = orders.to_vec();
    by_best_price.sort_by(|a, b| {
        let ordering = a.price.total_cmp(&b.price);
        if side == Side::Buy {
            ordering.reverse()
        } else {
            ordering
        }
    });
    let mut ascending: Vec<f64> = by_best_price.iter().map(|order| order.price).collect();
    ascending.sort_by(f64::total_cmp);

    let volume = orders
        .iter()
        .fold(0.0, |sum, order| sum + order.volume_remain);
    let weighted_average = if volume == 0.0 {
        0.0
    } else {
        orders
            .iter()
            .fold(0.0, |sum, order| sum + order.price * order.volume_remain)
            / volume
    };

    SideStats {
        best: by_best_price[0].price,
        weighted_average,
        median: median_of_sorted(&ascending),
        percentile: best_volume_average(&by_best_price),
        volume,
        order_count: u32::try_from(orders.len()).unwrap_or(u32::MAX),
    }
}

/// 汇总一个物品的买卖统计。`station_id` 有值时只统计该空间站的订单。
pub fn compute_stats(orders: &[Order], station_id: Option<i64>) -> Stats {
    let scoped: Vec<&Order> = orders
        .iter()
        .filter(|order| station_id.is_none_or(|id| order.location_id == id))
        .collect();
    let buys: Vec<&Order> = scoped
        .iter()
        .copied()
        .filter(|order| order.is_buy_order)
        .collect();
    let sells: Vec<&Order> = scoped
        .iter()
        .copied()
        .filter(|order| !order.is_buy_order)
        .collect();
    Stats {
        buy: compute_side(&buys, Side::Buy),
        sell: compute_side(&sells, Side::Sell),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    #[derive(Deserialize)]
    struct Fixture {
        name: String,
        #[serde(rename = "stationId")]
        station_id: Option<i64>,
        orders: Vec<Order>,
        expected: Stats,
    }

    fn close(a: f64, b: f64) -> bool {
        (a - b).abs() <= 1e-9 * a.abs().max(b.abs()).max(1.0)
    }

    fn same_side(a: &SideStats, b: &SideStats) -> bool {
        close(a.best, b.best)
            && close(a.weighted_average, b.weighted_average)
            && close(a.median, b.median)
            && close(a.percentile, b.percentile)
            && close(a.volume, b.volume)
            && a.order_count == b.order_count
    }

    /// 和前端共用的夹具：两边算出来的结果必须一致（浮点误差 1e-9 以内）。
    #[test]
    fn matches_the_shared_fixtures() {
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../../contracts/testdata/market-stats");
        let mut checked = 0;
        for entry in fs::read_dir(&dir).expect("contracts/testdata/market-stats exists") {
            let path = entry.unwrap().path();
            if path.extension().is_none_or(|ext| ext != "json") {
                continue;
            }
            let fixture: Fixture =
                serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
            let actual = compute_stats(&fixture.orders, fixture.station_id);
            assert!(
                same_side(&actual.buy, &fixture.expected.buy),
                "{}: buy side differs\n{actual:?}\n{:?}",
                fixture.name,
                fixture.expected
            );
            assert!(
                same_side(&actual.sell, &fixture.expected.sell),
                "{}: sell side differs\n{actual:?}\n{:?}",
                fixture.name,
                fixture.expected
            );
            checked += 1;
        }
        assert!(
            checked >= 8,
            "expected the shared fixtures, found {checked}"
        );
    }
}
