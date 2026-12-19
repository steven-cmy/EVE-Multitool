//! 逐档吃单：按最优价从前往后成交，口径与前端 `src/modules/appraisal/domain/pricing.ts` 的
//! `walkOrders` 完全一致，两边共用 `contracts/testdata/appraisal-walk/*.json` 夹具。
//!
//! 每次刷新（`store.put`）时为每个物品预先拆好买卖两侧并排好序，请求时只按空间站过滤后线性吃单。

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::model::EsiOrder;

/// 吃单只用到的订单字段（比整张订单小得多）。
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WalkOrder {
    pub price: f64,
    pub volume_remain: i64,
    pub min_volume: i32,
    pub location_id: i64,
}

/// 一个物品预先排好序的两侧订单簿。
#[derive(Debug, Clone, Default)]
pub struct TypeBook {
    /// 卖单，价格升序（最优在前）
    pub sell: Vec<WalkOrder>,
    /// 买单，价格降序（最优在前）
    pub buy: Vec<WalkOrder>,
}

impl TypeBook {
    /// 按同价保持输入顺序（稳定排序）拆分并排序。
    pub fn from_orders(orders: &[EsiOrder]) -> Self {
        let convert = |order: &EsiOrder| WalkOrder {
            price: order.price,
            volume_remain: order.volume_remain,
            min_volume: order.min_volume,
            location_id: order.location_id,
        };
        let mut sell: Vec<WalkOrder> = orders
            .iter()
            .filter(|order| !order.is_buy_order)
            .map(convert)
            .collect();
        let mut buy: Vec<WalkOrder> = orders
            .iter()
            .filter(|order| order.is_buy_order)
            .map(convert)
            .collect();
        sell.sort_by(|a, b| a.price.total_cmp(&b.price));
        buy.sort_by(|a, b| b.price.total_cmp(&a.price));
        Self { sell, buy }
    }
}

/// 一侧的成交结果。
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct WalkSide {
    /// 能成交的数量，不超过要估的数量
    pub filled: i64,
    /// 能成交部分的总金额
    pub total: f64,
    /// 能成交部分的均价；一个都成交不了时为 0
    pub average: f64,
    /// 挂单量不够
    pub short: bool,
}

impl WalkSide {
    pub const EMPTY: Self = Self {
        filled: 0,
        total: 0.0,
        average: 0.0,
        short: true,
    };
}

/// 从最优价起吃单。`side` 必须最优价在前；`station` 有值时只用该空间站的订单。
/// 订单要求的最小成交量大于还没成交的数量时跳过这张单（订单余量小于最小成交量时按余量算）。
pub fn walk_side(side: &[WalkOrder], station: Option<i64>, quantity: i64) -> WalkSide {
    let mut filled: i64 = 0;
    let mut total = 0.0_f64;
    for order in side {
        if station.is_some_and(|id| order.location_id != id) {
            continue;
        }
        let remaining = quantity - filled;
        if remaining <= 0 {
            break;
        }
        if remaining < i64::from(order.min_volume).min(order.volume_remain) {
            continue;
        }
        let taken = order.volume_remain.min(remaining);
        filled += taken;
        #[allow(clippy::cast_precision_loss)]
        {
            total += taken as f64 * order.price;
        }
    }
    #[allow(clippy::cast_precision_loss)]
    let average = if filled > 0 {
        total / filled as f64
    } else {
        0.0
    };
    WalkSide {
        filled,
        total,
        average,
        short: filled < quantity,
    }
}

/// 一个物品买卖两侧的成交。
pub fn walk_book(
    book: Option<&TypeBook>,
    station: Option<i64>,
    quantity: i64,
) -> (WalkSide, WalkSide) {
    match book {
        Some(book) => (
            walk_side(&book.buy, station, quantity),
            walk_side(&book.sell, station, quantity),
        ),
        None => (WalkSide::EMPTY, WalkSide::EMPTY),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    #[derive(Deserialize)]
    struct FixtureOrder {
        is_buy_order: bool,
        price: f64,
        volume_remain: i64,
        #[serde(default = "one")]
        min_volume: i32,
        #[serde(default)]
        location_id: i64,
    }

    fn one() -> i32 {
        1
    }

    #[derive(Deserialize)]
    struct Expected {
        filled: i64,
        total: f64,
        average: f64,
        short: bool,
    }

    #[derive(Deserialize)]
    struct Fixture {
        name: String,
        #[serde(rename = "stationId")]
        station_id: Option<i64>,
        quantity: i64,
        orders: Vec<FixtureOrder>,
        buy: Expected,
        sell: Expected,
    }

    fn close(a: f64, b: f64) -> bool {
        (a - b).abs() <= 1e-9 * a.abs().max(b.abs()).max(1.0)
    }

    fn matches(actual: &WalkSide, expected: &Expected) -> bool {
        actual.filled == expected.filled
            && actual.short == expected.short
            && close(actual.total, expected.total)
            && close(actual.average, expected.average)
    }

    fn esi(order: &FixtureOrder) -> EsiOrder {
        EsiOrder {
            order_id: 0,
            type_id: 34,
            location_id: order.location_id,
            price: order.price,
            volume_remain: order.volume_remain,
            volume_total: order.volume_remain,
            is_buy_order: order.is_buy_order,
            duration: 90,
            issued: String::new(),
            min_volume: order.min_volume,
            range: "region".into(),
            system_id: 0,
        }
    }

    /// 和前端共用的夹具：`filled`、`short` 完全相等，`total`、`average` 相对误差 1e-9 以内。
    #[test]
    fn matches_the_shared_fixtures() {
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../../contracts/testdata/appraisal-walk");
        let mut checked = 0;
        for entry in fs::read_dir(&dir).expect("contracts/testdata/appraisal-walk exists") {
            let path = entry.unwrap().path();
            if path.extension().is_none_or(|ext| ext != "json") {
                continue;
            }
            let fixture: Fixture =
                serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
            let orders: Vec<EsiOrder> = fixture.orders.iter().map(esi).collect();
            let book = TypeBook::from_orders(&orders);
            let (buy, sell) = walk_book(
                if orders.is_empty() { None } else { Some(&book) },
                fixture.station_id,
                fixture.quantity,
            );
            assert!(matches(&buy, &fixture.buy), "{}: buy {buy:?}", fixture.name);
            assert!(
                matches(&sell, &fixture.sell),
                "{}: sell {sell:?}",
                fixture.name
            );
            checked += 1;
        }
        assert!(
            checked >= 7,
            "expected the shared fixtures, found {checked}"
        );
    }
}
