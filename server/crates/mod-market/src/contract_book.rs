//! 全部公开合同的明细：每份合同的条款和物品清单（按物品查合同、看单份合同用）。
//!
//! 和 `contracts` 用同一份 EVE Ref 快照、同一个 `contracts.db`、同一个事务，但两边互不影响：
//! 挂单价统计和卖单列表仍然只看“一份合同只卖一样东西”的那些，这里收所有带物品的公开合同
//! （出售、收购、以物易物、拍卖，含代表军团发布的）。快递合同没有物品清单，不收。
//!
//! 合同发布后条款和物品不会变，所以每个新快照只增删有变化的合同，拍卖另外更新出价；
//! 不像统计表那样整体重写，磁盘写入少得多。明细只在库里，不进内存。

use std::collections::HashMap;

use serde::Serialize;
use sqlx::sqlite::SqliteRow;
use sqlx::{QueryBuilder, Row, Sqlite, SqliteConnection, SqlitePool};
use utoipa::ToSchema;

use crate::contracts::ContractOrder;

/// 每条 SQL 最多带多少行（SQLite 一条语句最多 32766 个参数）
const BATCH: usize = 1000;

pub const SCHEMA: &[&str] = &[
    "CREATE TABLE IF NOT EXISTS public_contract (contract_id INTEGER PRIMARY KEY, kind INTEGER NOT NULL, region_id INTEGER NOT NULL, location_id INTEGER NOT NULL, system_id INTEGER NOT NULL, price REAL NOT NULL, reward REAL NOT NULL, buyout REAL NOT NULL, bid REAL, bids INTEGER NOT NULL, volume REAL NOT NULL, issuer_id INTEGER NOT NULL, issuer_corporation_id INTEGER NOT NULL, for_corporation INTEGER NOT NULL, title TEXT NOT NULL, issued TEXT NOT NULL, expires TEXT NOT NULL, stacks INTEGER NOT NULL, type_count INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS public_contract_item (contract_id INTEGER NOT NULL, seq INTEGER NOT NULL, type_id INTEGER NOT NULL, included INTEGER NOT NULL, quantity INTEGER NOT NULL, is_copy INTEGER NOT NULL, runs INTEGER, me INTEGER, te INTEGER, dynamic INTEGER NOT NULL, PRIMARY KEY (contract_id, seq)) WITHOUT ROWID",
    "CREATE INDEX IF NOT EXISTS public_contract_item_type ON public_contract_item (type_id)",
];

/// 合同对接受的人来说是什么。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum ContractKind {
    /// 出售：付 ISK（可能是 0）拿物品
    Sell,
    /// 收购：交物品拿报酬
    Buy,
    /// 以物易物：双方都给物品，可能另有 ISK
    Trade,
    Auction,
}

impl ContractKind {
    fn code(self) -> i64 {
        match self {
            Self::Sell => 0,
            Self::Buy => 1,
            Self::Trade => 2,
            Self::Auction => 3,
        }
    }

    fn from_code(code: i64) -> Self {
        match code {
            1 => Self::Buy,
            2 => Self::Trade,
            3 => Self::Auction,
            _ => Self::Sell,
        }
    }
}

/// 合同里的一样物品；同一合同里属性完全相同的几堆已经合并。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ContractItem {
    pub type_id: u32,
    /// `true` 是发布方提供的，`false` 是要求接受方交出的
    pub included: bool,
    pub quantity: i64,
    pub is_copy: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub runs: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub me: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub te: Option<i64>,
    /// 突变（深渊）装备
    pub dynamic: bool,
}

/// 合同条款（不含物品）。
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ContractTerms {
    pub contract_id: i64,
    pub kind: ContractKind,
    pub region_id: u32,
    pub location_id: i64,
    /// 不知道时为 0（没有公开信息的玩家建筑）
    pub system_id: i64,
    /// 接受方付的 ISK；拍卖是起拍价
    pub price: f64,
    /// 接受方拿到的 ISK
    pub reward: f64,
    /// 拍卖的一口价，没有为 0
    pub buyout: f64,
    /// 拍卖当前最高出价
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bid: Option<f64>,
    /// 拍卖出价次数
    pub bids: i64,
    pub volume: f64,
    pub issuer_id: i64,
    pub issuer_corporation_id: i64,
    /// 代表军团发布（合同本身仍然是公开的）
    pub for_corporation: bool,
    /// 发布人写的说明
    pub title: String,
    pub issued: String,
    pub expires: String,
}

/// 解析出来的一份合同。
#[derive(Debug, Clone, PartialEq)]
pub struct BookContract {
    pub terms: ContractTerms,
    /// 合并之前的物品堆数
    pub stacks: i64,
    pub items: Vec<ContractItem>,
}

impl BookContract {
    /// 有多少种不同的物品
    fn type_count(&self) -> i64 {
        let mut ids: Vec<u32> = self.items.iter().map(|item| item.type_id).collect();
        ids.sort_unstable();
        ids.dedup();
        i64::try_from(ids.len()).unwrap_or(i64::MAX)
    }

    /// 只收一样东西、付 ISK 的收购合同，换成和卖单同样的形状（总价是报酬）。
    pub fn as_buy_order(&self) -> Option<ContractOrder> {
        let [item] = self.items.as_slice() else {
            return None;
        };
        buy_order(&self.terms, item)
    }
}

fn buy_order(terms: &ContractTerms, item: &ContractItem) -> Option<ContractOrder> {
    if terms.kind != ContractKind::Buy || terms.reward <= 0.0 || item.quantity <= 0 {
        return None;
    }
    #[allow(clippy::cast_precision_loss)]
    let unit_price = terms.reward / item.quantity as f64;
    Some(ContractOrder {
        contract_id: terms.contract_id,
        type_id: item.type_id,
        region_id: terms.region_id,
        location_id: terms.location_id,
        system_id: terms.system_id,
        price: terms.reward,
        quantity: item.quantity,
        unit_price,
        is_copy: item.is_copy,
        runs: item.runs,
        me: item.me,
        te: item.te,
        issued: terms.issued.clone(),
        expires: terms.expires.clone(),
        dynamic: item.dynamic,
    })
}

/// 属性完全相同的几堆合并成一行，保持第一次出现的顺序。
pub fn merge_stacks(stacks: impl IntoIterator<Item = ContractItem>) -> Vec<ContractItem> {
    let mut index = HashMap::new();
    let mut out: Vec<ContractItem> = Vec::new();
    for stack in stacks {
        let key = (
            stack.type_id,
            stack.included,
            stack.is_copy,
            stack.runs,
            stack.me,
            stack.te,
            stack.dynamic,
        );
        let at = *index.entry(key).or_insert(out.len());
        match out.get_mut(at) {
            Some(row) => row.quantity = row.quantity.saturating_add(stack.quantity),
            None => out.push(stack),
        }
    }
    out
}

/// 物品交换合同按双方给什么分类；没有任何物品的不收。
pub fn exchange_kind(included: usize, requested: usize) -> Option<ContractKind> {
    match (included > 0, requested > 0) {
        (true, false) => Some(ContractKind::Sell),
        (false, true) => Some(ContractKind::Buy),
        (true, true) => Some(ContractKind::Trade),
        (false, false) => None,
    }
}

// ---------- 存储 ----------

/// 把库里的明细更新成这份快照：删掉不在快照里的，加入新的，更新拍卖出价。返回（新增，删除）。
pub async fn sync(
    connection: &mut SqliteConnection,
    book: &[BookContract],
) -> Result<(usize, usize), sqlx::Error> {
    let mut known: HashMap<i64, (i64, i64)> = HashMap::new();
    for row in sqlx::query("SELECT contract_id, stacks, bids FROM public_contract")
        .fetch_all(&mut *connection)
        .await?
    {
        known.insert(row.get("contract_id"), (row.get("stacks"), row.get("bids")));
    }
    let mut fresh: Vec<&BookContract> = Vec::new();
    for contract in book {
        let terms = &contract.terms;
        match known.get(&terms.contract_id) {
            Some((stacks, bids)) if *stacks == contract.stacks => {
                if *bids != terms.bids {
                    sqlx::query(
                        "UPDATE public_contract SET bid = ?, bids = ? WHERE contract_id = ?",
                    )
                    .bind(terms.bid)
                    .bind(terms.bids)
                    .bind(terms.contract_id)
                    .execute(&mut *connection)
                    .await?;
                }
                known.remove(&terms.contract_id);
            }
            // 没见过的，或者物品堆数和上次不同（上次的清单没抓全）
            _ => fresh.push(contract),
        }
    }
    // 剩下的是已经不在快照里的，和要重新写入的
    let gone: Vec<i64> = known.into_keys().collect();
    for chunk in gone.chunks(BATCH) {
        for table in ["public_contract", "public_contract_item"] {
            let mut query =
                QueryBuilder::<Sqlite>::new(format!("DELETE FROM {table} WHERE contract_id IN ("));
            let mut list = query.separated(", ");
            for id in chunk {
                list.push_bind(*id);
            }
            list.push_unseparated(")");
            query.build().execute(&mut *connection).await?;
        }
    }
    insert(connection, &fresh).await?;
    Ok((fresh.len(), gone.len()))
}

async fn insert(
    connection: &mut SqliteConnection,
    contracts: &[&BookContract],
) -> Result<(), sqlx::Error> {
    for chunk in contracts.chunks(BATCH) {
        let mut query = QueryBuilder::<Sqlite>::new("INSERT OR REPLACE INTO public_contract (contract_id, kind, region_id, location_id, system_id, price, reward, buyout, bid, bids, volume, issuer_id, issuer_corporation_id, for_corporation, title, issued, expires, stacks, type_count) ");
        query.push_values(chunk, |mut values, contract| {
            let terms = &contract.terms;
            values
                .push_bind(terms.contract_id)
                .push_bind(terms.kind.code())
                .push_bind(i64::from(terms.region_id))
                .push_bind(terms.location_id)
                .push_bind(terms.system_id)
                .push_bind(terms.price)
                .push_bind(terms.reward)
                .push_bind(terms.buyout)
                .push_bind(terms.bid)
                .push_bind(terms.bids)
                .push_bind(terms.volume)
                .push_bind(terms.issuer_id)
                .push_bind(terms.issuer_corporation_id)
                .push_bind(i64::from(terms.for_corporation))
                .push_bind(terms.title.clone())
                .push_bind(terms.issued.clone())
                .push_bind(terms.expires.clone())
                .push_bind(contract.stacks)
                .push_bind(contract.type_count());
        });
        query.build().execute(&mut *connection).await?;
    }
    let rows: Vec<(i64, i64, &ContractItem)> = contracts
        .iter()
        .flat_map(|contract| {
            (0_i64..)
                .zip(&contract.items)
                .map(|(seq, item)| (contract.terms.contract_id, seq, item))
        })
        .collect();
    for chunk in rows.chunks(BATCH) {
        let mut query = QueryBuilder::<Sqlite>::new("INSERT OR REPLACE INTO public_contract_item (contract_id, seq, type_id, included, quantity, is_copy, runs, me, te, dynamic) ");
        query.push_values(chunk, |mut values, (contract_id, seq, item)| {
            values
                .push_bind(*contract_id)
                .push_bind(*seq)
                .push_bind(i64::from(item.type_id))
                .push_bind(i64::from(item.included))
                .push_bind(item.quantity)
                .push_bind(i64::from(item.is_copy))
                .push_bind(item.runs)
                .push_bind(item.me)
                .push_bind(item.te)
                .push_bind(i64::from(item.dynamic));
        });
        query.build().execute(&mut *connection).await?;
    }
    Ok(())
}

pub async fn count(pool: &SqlitePool) -> Result<i64, sqlx::Error> {
    sqlx::query("SELECT COUNT(*) AS n FROM public_contract")
        .fetch_one(pool)
        .await
        .map(|row| row.get("n"))
}

fn unsigned(row: &SqliteRow, column: &str) -> u32 {
    u32::try_from(row.get::<i64, _>(column)).unwrap_or(0)
}

fn terms_of(row: &SqliteRow) -> ContractTerms {
    ContractTerms {
        contract_id: row.get("contract_id"),
        kind: ContractKind::from_code(row.get("kind")),
        region_id: unsigned(row, "region_id"),
        location_id: row.get("location_id"),
        system_id: row.get("system_id"),
        price: row.get("price"),
        reward: row.get("reward"),
        buyout: row.get("buyout"),
        bid: row.get("bid"),
        bids: row.get("bids"),
        volume: row.get("volume"),
        issuer_id: row.get("issuer_id"),
        issuer_corporation_id: row.get("issuer_corporation_id"),
        for_corporation: row.get::<i64, _>("for_corporation") != 0,
        title: row.get("title"),
        issued: row.get("issued"),
        expires: row.get("expires"),
    }
}

fn item_of(row: &SqliteRow) -> ContractItem {
    ContractItem {
        type_id: unsigned(row, "type_id"),
        included: row.get::<i64, _>("included") != 0,
        quantity: row.get("quantity"),
        is_copy: row.get::<i64, _>("is_copy") != 0,
        runs: row.get("runs"),
        me: row.get("me"),
        te: row.get("te"),
        dynamic: row.get::<i64, _>("dynamic") != 0,
    }
}

/// 库里所有单品收购合同（重启后读进内存）。
pub async fn buy_orders(pool: &SqlitePool) -> Result<Vec<ContractOrder>, sqlx::Error> {
    let rows = sqlx::query("SELECT c.*, i.type_id, i.included, i.quantity, i.is_copy, i.runs, i.me, i.te, i.dynamic FROM public_contract c JOIN public_contract_item i ON i.contract_id = c.contract_id WHERE c.kind = ? AND (SELECT COUNT(*) FROM public_contract_item x WHERE x.contract_id = c.contract_id) = 1")
        .bind(ContractKind::Buy.code())
        .fetch_all(pool)
        .await?;
    Ok(rows
        .iter()
        .filter_map(|row| buy_order(&terms_of(row), &item_of(row)))
        .collect())
}

/// 含某个物品的合同：条款、合同里共有几种物品、这个物品在里面的各行。
pub async fn by_type(
    pool: &SqlitePool,
    type_id: u32,
) -> Result<Vec<(ContractTerms, i64, Vec<ContractItem>)>, sqlx::Error> {
    let rows = sqlx::query("SELECT c.*, i.type_id, i.included, i.quantity, i.is_copy, i.runs, i.me, i.te, i.dynamic FROM public_contract_item i JOIN public_contract c ON c.contract_id = i.contract_id WHERE i.type_id = ? ORDER BY i.contract_id, i.seq")
        .bind(i64::from(type_id))
        .fetch_all(pool)
        .await?;
    let mut out: Vec<(ContractTerms, i64, Vec<ContractItem>)> = Vec::new();
    for row in &rows {
        let id: i64 = row.get("contract_id");
        match out.last_mut() {
            Some((terms, _, items)) if terms.contract_id == id => items.push(item_of(row)),
            _ => out.push((terms_of(row), row.get("type_count"), vec![item_of(row)])),
        }
    }
    Ok(out)
}

pub async fn by_id(
    pool: &SqlitePool,
    contract_id: i64,
) -> Result<Option<(ContractTerms, Vec<ContractItem>)>, sqlx::Error> {
    let Some(row) = sqlx::query("SELECT * FROM public_contract WHERE contract_id = ?")
        .bind(contract_id)
        .fetch_optional(pool)
        .await?
    else {
        return Ok(None);
    };
    let items = sqlx::query("SELECT type_id, included, quantity, is_copy, runs, me, te, dynamic FROM public_contract_item WHERE contract_id = ? ORDER BY seq")
        .bind(contract_id)
        .fetch_all(pool)
        .await?
        .iter()
        .map(item_of)
        .collect();
    Ok(Some((terms_of(&row), items)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(type_id: u32, quantity: i64) -> ContractItem {
        ContractItem {
            type_id,
            included: true,
            quantity,
            is_copy: false,
            runs: None,
            me: None,
            te: None,
            dynamic: false,
        }
    }

    #[test]
    fn identical_stacks_merge_and_different_copies_stay_apart() {
        let copy = |runs| ContractItem {
            is_copy: true,
            runs: Some(runs),
            ..item(999, 1)
        };
        let merged = merge_stacks([item(34, 5), copy(10), item(34, 7), copy(20), copy(10)]);
        assert_eq!(
            merged,
            vec![
                item(34, 12),
                ContractItem {
                    quantity: 2,
                    ..copy(10)
                },
                copy(20)
            ]
        );
    }

    #[test]
    fn exchanges_are_classified_by_who_gives_items() {
        assert_eq!(exchange_kind(2, 0), Some(ContractKind::Sell));
        assert_eq!(exchange_kind(0, 1), Some(ContractKind::Buy));
        assert_eq!(exchange_kind(1, 1), Some(ContractKind::Trade));
        assert_eq!(exchange_kind(0, 0), None);
    }
}
