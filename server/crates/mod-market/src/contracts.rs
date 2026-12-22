//! 公开合同：单品合同的挂单价统计和挂单列表（挂在 `/v1/contracts/`）。
//!
//! 数据来源是 EVE Ref 的公开合同快照（<https://data.everef.net/public-contracts/>，来源：EVE Ref，
//! <https://everef.net>，说明见 <https://docs.everef.net/datasets/public-contracts.html>）：
//! `public-contracts-latest.v2.tar.bz2`，里面是 `meta.json`、`contracts.csv`、`contract_items.csv`、
//! `contract_dynamic_items.csv` 等 CSV，这里一律按表头列名取列。
//!
//! 按 EVE Ref 的使用说明：
//! - 快照每小时的 :00 和 :30 更新，这里在 :05 和 :35 各拉一次最新快照；
//! - 带描述性 User-Agent（沿用服务的 `USER_AGENT`），一次只下载一个文件，失败按退避重试，不并发；
//! - `meta.json` 的 `scrape_end` 和上次相同就不再解析（没有新快照）。
//!
//! 统计和卖单列表只看“一份合同只卖一样东西”的公开合同：拍卖、快递不收，
//! 价格为 0 的不收，已过期的不收，恰好一条“包含”的物品且没有“要求”的物品。
//! 代表军团发布的公开合同和个人的一视同仁（军团、联盟内部的合同本来就不在快照里）。
//! 收购合同另外成一份买单列表，不进统计；所有带物品的合同的明细在 `contract_book`。
//! 不保存原始 CSV；每个新快照在一个事务里更新。

use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::Read;
use std::path::Path;
use std::str::FromStr;
use std::sync::{Arc, PoisonError, RwLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::{
    extract::{Path as UrlPath, Query, State},
    http::{header, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use eve_core::{BackgroundTask, Config, Ctx, Module, StatusFn};
use serde::{Deserialize, Serialize};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::{Row, SqlitePool};
use tokio::sync::OnceCell;
use tracing::{info, warn};
use utoipa::{IntoParams, OpenApi, ToSchema};

use crate::contract_book::{self, BookContract, ContractItem, ContractKind, ContractTerms};
use crate::regional::EverefClient;
use crate::snapshot_orders::{SnapshotStore, STRUCTURE_ID_MIN};

/// 一次最多问多少个键
pub const MAX_PRICE_ITEMS: usize = 1000;
/// 少于这么多个样本就当没有数据
pub const MIN_SAMPLES: usize = 3;
/// 快照路径（EVE Ref 的“最新”别名）
const LATEST_PATH: &str = "/public-contracts/public-contracts-latest.v2.tar.bz2";
/// 每小时的这两分钟拉一次（EVE Ref 在 :00 和 :30 出快照，留几分钟给它写完）
const PULL_MINUTES: [i64; 2] = [5, 35];
/// 启动时库里的快照比这个新就不马上拉
const FRESH_ENOUGH: i64 = 35 * 60;

// ---------- 数据结构 ----------

/// 一份通过过滤的单品合同。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ContractOrder {
    pub contract_id: i64,
    pub type_id: u32,
    pub region_id: u32,
    /// 空间站；没有空间站时是合同的起点（可能是玩家建筑）
    pub location_id: i64,
    pub system_id: i64,
    /// 合同总价
    pub price: f64,
    pub quantity: i64,
    /// 总价 ÷ 数量
    pub unit_price: f64,
    pub is_copy: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub runs: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub me: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub te: Option<i64>,
    pub issued: String,
    pub expires: String,
    /// 突变（深渊）装备
    pub dynamic: bool,
}

/// 一次解析的结果。
#[derive(Debug, Default)]
pub struct Parsed {
    /// 快照结束时间（RFC 3339，`meta.json` 的 `scrape_end`）
    pub scrape_end: String,
    pub contracts_total: usize,
    pub listings: Vec<ContractOrder>,
    /// 所有带物品的公开合同
    pub book: Vec<BookContract>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Kind {
    Other,
    Copy,
    Original,
}

impl Kind {
    fn code(self) -> i64 {
        match self {
            Self::Other => 0,
            Self::Copy => 1,
            Self::Original => 2,
        }
    }
    fn from_code(code: i64) -> Option<Self> {
        match code {
            0 => Some(Self::Other),
            1 => Some(Self::Copy),
            2 => Some(Self::Original),
            _ => None,
        }
    }
}

/// 统计的键；`me` / `te` 为 -1 表示不区分。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Key {
    pub type_id: u32,
    pub kind: Kind,
    pub me: i16,
    pub te: i16,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Stat {
    pub n: u32,
    pub min: f64,
    pub p25: f64,
    pub median: f64,
}

/// 价格里用的是哪一级的样本。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Basis {
    /// 蓝图的 ME/TE 都对得上
    Exact,
    /// 蓝图不区分 ME/TE
    AnyMe,
    /// 普通物品按类型
    Type,
}

// ---------- 解析 ----------

struct Columns<'a> {
    headers: &'a csv::StringRecord,
}

impl Columns<'_> {
    fn index(&self, name: &str) -> Result<usize, String> {
        self.headers
            .iter()
            .position(|column| column == name)
            .ok_or_else(|| format!("missing column {name}"))
    }
}

fn truthy(value: &str) -> bool {
    value.eq_ignore_ascii_case("true")
}

fn number<T: FromStr>(record: &csv::StringRecord, index: usize) -> Option<T> {
    record
        .get(index)
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .and_then(|text| text.parse().ok())
}

struct ContractRow {
    id: i64,
    expires: String,
    issued: String,
    price: f64,
    region_id: u32,
    location_id: i64,
    system_id: i64,
}

#[derive(Default, Clone)]
struct ItemAgg {
    included: u32,
    excluded: u32,
    first: Option<ItemRow>,
    /// 每一堆物品（明细用），带物品实例 id，用来认出突变装备
    stacks: Vec<(i64, ContractItem)>,
}

/// 一次读完合同表的结果。
struct ContractRows {
    total: usize,
    /// 可能进统计和卖单列表的
    rows: Vec<ContractRow>,
    /// 所有未过期的物品交换和拍卖；这时还没读物品，物品交换先都记成出售
    terms: Vec<ContractTerms>,
}

/// 拍卖的最高出价和出价次数。
type Bids = HashMap<i64, (f64, i64)>;

#[derive(Clone)]
struct ItemRow {
    item_id: i64,
    type_id: u32,
    quantity: i64,
    is_copy: bool,
    runs: Option<i64>,
    me: Option<i64>,
    te: Option<i64>,
}

fn read_contracts<R: Read>(reader: R, scrape_end: &str) -> Result<ContractRows, String> {
    let mut csv = csv::ReaderBuilder::new().flexible(true).from_reader(reader);
    let headers = csv.headers().map_err(|e| e.to_string())?.clone();
    let columns = Columns { headers: &headers };
    let (id, expired, issued, price, kind, corporation, region, station, start, system) = (
        columns.index("contract_id")?,
        columns.index("date_expired")?,
        columns.index("date_issued")?,
        columns.index("price")?,
        columns.index("type")?,
        columns.index("for_corporation")?,
        columns.index("region_id")?,
        columns.index("station_id")?,
        columns.index("start_location_id")?,
        columns.index("system_id")?,
    );
    let (reward, buyout, volume, issuer, issuer_corporation, title) = (
        columns.index("reward")?,
        columns.index("buyout")?,
        columns.index("volume")?,
        columns.index("issuer_id")?,
        columns.index("issuer_corporation_id")?,
        columns.index("title")?,
    );
    let mut total = 0;
    let mut rows = Vec::new();
    let mut terms = Vec::new();
    for record in csv.records() {
        let record = record.map_err(|e| e.to_string())?;
        total += 1;
        let contract_kind = match record.get(kind) {
            Some("item_exchange") => ContractKind::Sell,
            Some("auction") => ContractKind::Auction,
            _ => continue,
        };
        let (Some(contract_id), Some(price)) =
            (number::<i64>(&record, id), number::<f64>(&record, price))
        else {
            continue;
        };
        let expires = record.get(expired).unwrap_or_default();
        // 过期时间不晚于快照结束的已经没得买
        if expires <= scrape_end {
            continue;
        }
        let Some(location_id) =
            number::<i64>(&record, station).or_else(|| number::<i64>(&record, start))
        else {
            continue;
        };
        let for_corporation = record.get(corporation).is_some_and(truthy);
        terms.push(ContractTerms {
            contract_id,
            kind: contract_kind,
            region_id: number(&record, region).unwrap_or(0),
            location_id,
            system_id: number(&record, system).unwrap_or(0),
            price,
            reward: number(&record, reward).unwrap_or(0.0),
            buyout: number(&record, buyout).unwrap_or(0.0),
            bid: None,
            bids: 0,
            volume: number(&record, volume).unwrap_or(0.0),
            issuer_id: number(&record, issuer).unwrap_or(0),
            issuer_corporation_id: number(&record, issuer_corporation).unwrap_or(0),
            for_corporation,
            title: record.get(title).unwrap_or_default().to_owned(),
            issued: record.get(issued).unwrap_or_default().to_owned(),
            expires: expires.to_owned(),
        });
        // 价格为 0 的是送人的、收购的或没填价，不进统计
        if contract_kind == ContractKind::Auction || price <= 0.0 {
            continue;
        }
        rows.push(ContractRow {
            id: contract_id,
            expires: expires.to_owned(),
            issued: record.get(issued).unwrap_or_default().to_owned(),
            price,
            region_id: number(&record, region).unwrap_or(0),
            location_id,
            system_id: number(&record, system).unwrap_or(0),
        });
    }
    Ok(ContractRows { total, rows, terms })
}

fn read_bids<R: Read>(reader: R) -> Result<Bids, String> {
    let mut csv = csv::ReaderBuilder::new().flexible(true).from_reader(reader);
    let headers = csv.headers().map_err(|e| e.to_string())?.clone();
    let columns = Columns { headers: &headers };
    let (contract, amount) = (columns.index("contract_id")?, columns.index("amount")?);
    let mut map = Bids::new();
    for record in csv.records() {
        let record = record.map_err(|e| e.to_string())?;
        let (Some(id), Some(amount)) = (
            number::<i64>(&record, contract),
            number::<f64>(&record, amount),
        ) else {
            continue;
        };
        let bid = map.entry(id).or_insert((amount, 0));
        bid.0 = bid.0.max(amount);
        bid.1 += 1;
    }
    Ok(map)
}

fn read_items<R: Read>(reader: R, wanted: &HashSet<i64>) -> Result<HashMap<i64, ItemAgg>, String> {
    let mut csv = csv::ReaderBuilder::new().flexible(true).from_reader(reader);
    let headers = csv.headers().map_err(|e| e.to_string())?.clone();
    let columns = Columns { headers: &headers };
    let (contract, included, item, quantity, type_id, copy, runs, me, te) = (
        columns.index("contract_id")?,
        columns.index("is_included")?,
        columns.index("item_id")?,
        columns.index("quantity")?,
        columns.index("type_id")?,
        columns.index("is_blueprint_copy")?,
        columns.index("runs")?,
        columns.index("material_efficiency")?,
        columns.index("time_efficiency")?,
    );
    let mut map: HashMap<i64, ItemAgg> = HashMap::new();
    for record in csv.records() {
        let record = record.map_err(|e| e.to_string())?;
        let Some(contract_id) = number::<i64>(&record, contract) else {
            continue;
        };
        if !wanted.contains(&contract_id) {
            continue;
        }
        let agg = map.entry(contract_id).or_default();
        let is_included = record.get(included).is_some_and(truthy);
        if let (Some(type_id), Some(quantity)) = (
            number::<u32>(&record, type_id),
            number::<i64>(&record, quantity),
        ) {
            let is_copy = record.get(copy).is_some_and(truthy);
            agg.stacks.push((
                number(&record, item).unwrap_or(0),
                ContractItem {
                    type_id,
                    included: is_included,
                    quantity,
                    is_copy,
                    runs: number(&record, runs).filter(|_| is_copy),
                    me: number(&record, me),
                    te: number(&record, te),
                    dynamic: false,
                },
            ));
        }
        if !is_included {
            agg.excluded += 1;
            continue;
        }
        agg.included += 1;
        if agg.first.is_none() {
            let (Some(type_id), Some(quantity)) = (
                number::<u32>(&record, type_id),
                number::<i64>(&record, quantity),
            ) else {
                // 读不出物品，当作多了一件，这份合同就不收
                agg.included += 1;
                continue;
            };
            agg.first = Some(ItemRow {
                item_id: number(&record, item).unwrap_or(0),
                type_id,
                quantity,
                is_copy: record.get(copy).is_some_and(truthy),
                runs: number(&record, runs),
                me: number(&record, me),
                te: number(&record, te),
            });
        }
    }
    Ok(map)
}

fn read_dynamic<R: Read>(reader: R) -> Result<HashSet<i64>, String> {
    let mut csv = csv::ReaderBuilder::new().flexible(true).from_reader(reader);
    let headers = csv.headers().map_err(|e| e.to_string())?.clone();
    let item = Columns { headers: &headers }.index("item_id")?;
    let mut set = HashSet::new();
    for record in csv.records() {
        let record = record.map_err(|e| e.to_string())?;
        if let Some(id) = number::<i64>(&record, item) {
            set.insert(id);
        }
    }
    Ok(set)
}

/// 合同、物品、突变物品、拍卖出价四张表合成挂单清单和合同明细。
pub fn parse_tables<C: Read, I: Read, D: Read, B: Read>(
    scrape_end: &str,
    contracts: C,
    items: I,
    dynamic: Option<D>,
    bids: Option<B>,
) -> Result<Parsed, String> {
    let contracts = read_contracts(contracts, scrape_end)?;
    let items = read_items(items, &wanted_ids(&contracts))?;
    let dynamic = match dynamic {
        Some(reader) => read_dynamic(reader)?,
        None => HashSet::new(),
    };
    let bids = match bids {
        Some(reader) => read_bids(reader)?,
        None => Bids::new(),
    };
    Ok(assemble(
        scrape_end.to_owned(),
        contracts,
        items,
        &dynamic,
        &bids,
    ))
}

fn assemble(
    scrape_end: String,
    contracts: ContractRows,
    mut items: HashMap<i64, ItemAgg>,
    dynamic: &HashSet<i64>,
    bids: &Bids,
) -> Parsed {
    let listings = combine(contracts.rows, &items, dynamic);
    let book = contracts
        .terms
        .into_iter()
        .filter_map(|mut terms| {
            // 没有物品的（多半是快照还没抓到清单）这次不收，下个快照再看
            let stacks = items.remove(&terms.contract_id)?.stacks;
            let included = stacks.iter().filter(|(_, item)| item.included).count();
            let kind = contract_book::exchange_kind(included, stacks.len() - included)?;
            if terms.kind != ContractKind::Auction {
                terms.kind = kind;
            }
            if let Some((amount, count)) = bids.get(&terms.contract_id) {
                terms.bid = Some(*amount);
                terms.bids = *count;
            }
            Some(BookContract {
                terms,
                stacks: i64::try_from(stacks.len()).unwrap_or(i64::MAX),
                items: contract_book::merge_stacks(stacks.into_iter().map(|(id, item)| {
                    ContractItem {
                        dynamic: dynamic.contains(&id),
                        ..item
                    }
                })),
            })
        })
        .collect();
    Parsed {
        scrape_end,
        contracts_total: contracts.total,
        listings,
        book,
    }
}

fn combine(
    rows: Vec<ContractRow>,
    items: &HashMap<i64, ItemAgg>,
    dynamic: &HashSet<i64>,
) -> Vec<ContractOrder> {
    let mut out = Vec::new();
    for row in rows {
        let Some(agg) = items.get(&row.id) else {
            continue;
        };
        // 只卖一样东西：恰好一条包含的物品，没有要求对方给的物品
        if agg.included != 1 || agg.excluded != 0 {
            continue;
        }
        let Some(item) = &agg.first else {
            continue;
        };
        if item.quantity <= 0 {
            continue;
        }
        if item.is_copy && item.runs.is_none_or(|runs| runs <= 0) {
            continue;
        }
        #[allow(clippy::cast_precision_loss)]
        let unit_price = row.price / item.quantity as f64;
        out.push(ContractOrder {
            contract_id: row.id,
            type_id: item.type_id,
            region_id: row.region_id,
            location_id: row.location_id,
            system_id: row.system_id,
            price: row.price,
            quantity: item.quantity,
            unit_price,
            is_copy: item.is_copy,
            runs: item.runs.filter(|_| item.is_copy),
            me: item.me,
            te: item.te,
            issued: row.issued,
            expires: row.expires,
            dynamic: dynamic.contains(&item.item_id),
        });
    }
    out
}

/// 解析 `.tar.bz2`：边解压边读，不把压缩包整个读进内存。
/// `known_scrape_end` 与 `meta.json` 相同就不再往下解析，返回 `Ok(None)`。
pub fn parse_archive(
    path: &Path,
    known_scrape_end: Option<&str>,
) -> Result<Option<Parsed>, String> {
    let file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mut archive = tar::Archive::new(bzip2::read::BzDecoder::new(std::io::BufReader::new(file)));
    let mut scrape_end: Option<String> = None;
    let mut contracts: Option<ContractRows> = None;
    let mut bids = Bids::new();
    let mut items: Option<HashMap<i64, ItemAgg>> = None;
    let mut dynamic: Option<HashSet<i64>> = None;
    let mut pending_items: Option<Vec<u8>> = None;
    for entry in archive.entries().map_err(|e| e.to_string())? {
        let mut entry = entry.map_err(|e| e.to_string())?;
        let name = entry
            .path()
            .map_err(|e| e.to_string())?
            .to_string_lossy()
            .into_owned();
        let name = name.trim_start_matches("./");
        match name {
            "meta.json" => {
                let mut text = String::new();
                entry.read_to_string(&mut text).map_err(|e| e.to_string())?;
                let meta: serde_json::Value =
                    serde_json::from_str(&text).map_err(|e| e.to_string())?;
                let end = meta
                    .get("scrape_end")
                    .and_then(serde_json::Value::as_str)
                    .ok_or("meta.json has no scrape_end")?
                    .to_owned();
                if known_scrape_end == Some(end.as_str()) {
                    return Ok(None);
                }
                scrape_end = Some(end);
            }
            "contracts.csv" => {
                let end = scrape_end.as_deref().ok_or("meta.json must come first")?;
                let rows = read_contracts(&mut entry, end)?;
                if let Some(bytes) = pending_items.take() {
                    items = Some(read_items(bytes.as_slice(), &wanted_ids(&rows))?);
                }
                contracts = Some(rows);
            }
            "contract_items.csv" => match contracts.as_ref() {
                Some(rows) => items = Some(read_items(&mut entry, &wanted_ids(rows))?),
                None => {
                    let mut bytes = Vec::new();
                    entry.read_to_end(&mut bytes).map_err(|e| e.to_string())?;
                    pending_items = Some(bytes);
                }
            },
            "contract_dynamic_items.csv" => dynamic = Some(read_dynamic(&mut entry)?),
            "contract_bids.csv" => bids = read_bids(&mut entry)?,
            _ => {}
        }
    }
    let scrape_end = scrape_end.ok_or("archive has no meta.json")?;
    let contracts = contracts.ok_or("archive has no contracts.csv")?;
    let items = items.ok_or("archive has no contract_items.csv")?;
    Ok(Some(assemble(
        scrape_end,
        contracts,
        items,
        &dynamic.unwrap_or_default(),
        &bids,
    )))
}

/// 物品表里要读的合同；统计用的那些是它的子集。
fn wanted_ids(contracts: &ContractRows) -> HashSet<i64> {
    contracts.terms.iter().map(|t| t.contract_id).collect()
}

// ---------- 统计 ----------

/// 线性插值的分位数；`sorted` 已升序且非空。
fn quantile(sorted: &[f64], q: f64) -> f64 {
    #[allow(clippy::cast_precision_loss)]
    let position = (sorted.len() - 1) as f64 * q;
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let lower = position.floor() as usize;
    let upper = (lower + 1).min(sorted.len() - 1);
    #[allow(clippy::cast_precision_loss)]
    let fraction = position - lower as f64;
    sorted[lower] + (sorted[upper] - sorted[lower]) * fraction
}

/// 这份挂单落进哪些键：蓝图落在（ME,TE）、（ME）和不区分三层，其他物品只有类型一层。
fn keys_of(order: &ContractOrder) -> Vec<Key> {
    let kind = if order.is_copy {
        Kind::Copy
    } else {
        Kind::Original
    };
    let any = Key {
        type_id: order.type_id,
        kind,
        me: -1,
        te: -1,
    };
    if !order.is_copy && !is_blueprint_listing(order) {
        return vec![Key {
            kind: Kind::Other,
            ..any
        }];
    }
    let mut keys = vec![any];
    if let Some(me) = order.me.and_then(|v| i16::try_from(v).ok()) {
        keys.push(Key { me, ..any });
        if let Some(te) = order.te.and_then(|v| i16::try_from(v).ok()) {
            keys.push(Key { me, te, ..any });
        }
    }
    keys
}

/// 原版蓝图的合同在物品表里带着 ME/TE，普通物品没有。
fn is_blueprint_listing(order: &ContractOrder) -> bool {
    order.me.is_some() && order.te.is_some()
}

/// 每个键的单价：蓝图副本按每流程，其他按每件。
fn sample_price(order: &ContractOrder) -> f64 {
    match (order.is_copy, order.runs) {
        #[allow(clippy::cast_precision_loss)]
        (true, Some(runs)) if runs > 0 => order.price / runs as f64,
        _ => order.unit_price,
    }
}

pub fn compute_stats(listings: &[ContractOrder]) -> HashMap<Key, Stat> {
    let mut samples: HashMap<Key, Vec<f64>> = HashMap::new();
    for order in listings {
        let price = sample_price(order);
        for key in keys_of(order) {
            samples.entry(key).or_default().push(price);
        }
    }
    samples
        .into_iter()
        .map(|(key, mut prices)| {
            prices.sort_by(f64::total_cmp);
            let stat = Stat {
                n: u32::try_from(prices.len()).unwrap_or(u32::MAX),
                min: prices[0],
                p25: quantile(&prices, 0.25),
                median: quantile(&prices, 0.5),
            };
            (key, stat)
        })
        .collect()
}

// ---------- 存储 ----------

const SCHEMA: &[&str] = &[
    "CREATE TABLE IF NOT EXISTS contract_snapshot (id INTEGER PRIMARY KEY CHECK (id = 1), scrape_end TEXT NOT NULL, scrape_end_ms INTEGER NOT NULL, pulled_at INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS contract_stat (type_id INTEGER NOT NULL, kind INTEGER NOT NULL, me INTEGER NOT NULL, te INTEGER NOT NULL, n INTEGER NOT NULL, min REAL NOT NULL, p25 REAL NOT NULL, median REAL NOT NULL, PRIMARY KEY (type_id, kind, me, te))",
    "CREATE TABLE IF NOT EXISTS contract_listing (contract_id INTEGER PRIMARY KEY, type_id INTEGER NOT NULL, region_id INTEGER NOT NULL, location_id INTEGER NOT NULL, system_id INTEGER NOT NULL, price REAL NOT NULL, quantity INTEGER NOT NULL, unit_price REAL NOT NULL, is_copy INTEGER NOT NULL, runs INTEGER, me INTEGER, te INTEGER, issued TEXT NOT NULL, expires TEXT NOT NULL, dynamic INTEGER NOT NULL)",
    "CREATE INDEX IF NOT EXISTS contract_listing_type ON contract_listing (type_id)",
];

#[derive(Default)]
struct Data {
    scrape_end: Option<String>,
    scrape_end_ms: i64,
    pulled_at: i64,
    stats: HashMap<Key, Stat>,
    by_type: HashMap<u32, Vec<ContractOrder>>,
    /// 单品收购合同
    buy_by_type: HashMap<u32, Vec<ContractOrder>>,
    /// 库里有多少份合同明细
    contracts: i64,
}

fn group_by_type(
    orders: impl IntoIterator<Item = ContractOrder>,
) -> HashMap<u32, Vec<ContractOrder>> {
    let mut map: HashMap<u32, Vec<ContractOrder>> = HashMap::new();
    for order in orders {
        map.entry(order.type_id).or_default().push(order);
    }
    map
}

pub struct ContractStore {
    pool: SqlitePool,
    schema: OnceCell<()>,
    data: RwLock<Data>,
}

fn now_secs() -> i64 {
    i64::try_from(
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_secs()),
    )
    .unwrap_or(0)
}

/// `2026-12-18T14:31:19Z` 的毫秒时间戳；认不出返回 0。
pub fn parse_time_ms(text: &str) -> i64 {
    let text = text.trim().trim_end_matches('Z');
    let Some((date, time)) = text.split_once('T') else {
        return 0;
    };
    let mut d = date.split('-').filter_map(|p| p.parse::<i64>().ok());
    let (Some(year), Some(month), Some(day)) = (d.next(), d.next(), d.next()) else {
        return 0;
    };
    let mut t = time
        .split(':')
        .filter_map(|p| p.split('.').next()?.parse::<i64>().ok());
    let (Some(hour), Some(minute), Some(second)) = (t.next(), t.next(), t.next()) else {
        return 0;
    };
    let y = if month <= 2 { year - 1 } else { year };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (month + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    (days * 86_400 + hour * 3600 + minute * 60 + second) * 1000
}

impl ContractStore {
    pub fn open(data_dir: &str) -> Self {
        let _ = std::fs::create_dir_all(data_dir);
        let options = SqliteConnectOptions::new()
            .filename(Path::new(data_dir).join("contracts.db"))
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Normal)
            .busy_timeout(Duration::from_secs(30));
        Self::from_options(options, 4)
    }

    pub fn in_memory() -> Self {
        let options = SqliteConnectOptions::from_str("sqlite::memory:").expect("valid sqlite url");
        Self::from_options(options, 1)
    }

    fn from_options(options: SqliteConnectOptions, connections: u32) -> Self {
        Self {
            pool: SqlitePoolOptions::new()
                .max_connections(connections)
                .connect_lazy_with(options),
            schema: OnceCell::new(),
            data: RwLock::new(Data::default()),
        }
    }

    /// 建表并把库里的统计和挂单读进内存（只做一次），重启后不用等下一次下载。
    pub async fn ready(&self) -> Result<(), sqlx::Error> {
        self.schema
            .get_or_try_init(|| async {
                for statement in SCHEMA.iter().chain(contract_book::SCHEMA) {
                    sqlx::query(*statement).execute(&self.pool).await?;
                }
                let Some(meta) = sqlx::query("SELECT scrape_end, scrape_end_ms, pulled_at FROM contract_snapshot WHERE id = 1")
                    .fetch_optional(&self.pool)
                    .await?
                else {
                    return Ok(());
                };
                let mut data = Data {
                    scrape_end: Some(meta.get("scrape_end")),
                    scrape_end_ms: meta.get("scrape_end_ms"),
                    pulled_at: meta.get("pulled_at"),
                    contracts: contract_book::count(&self.pool).await?,
                    buy_by_type: group_by_type(contract_book::buy_orders(&self.pool).await?),
                    ..Data::default()
                };
                for row in sqlx::query("SELECT type_id, kind, me, te, n, min, p25, median FROM contract_stat")
                    .fetch_all(&self.pool)
                    .await?
                {
                    let (Ok(type_id), Some(kind), Ok(me), Ok(te)) = (
                        u32::try_from(row.get::<i64, _>("type_id")),
                        Kind::from_code(row.get("kind")),
                        i16::try_from(row.get::<i64, _>("me")),
                        i16::try_from(row.get::<i64, _>("te")),
                    ) else {
                        continue;
                    };
                    data.stats.insert(
                        Key { type_id, kind, me, te },
                        Stat {
                            n: u32::try_from(row.get::<i64, _>("n")).unwrap_or(0),
                            min: row.get("min"),
                            p25: row.get("p25"),
                            median: row.get("median"),
                        },
                    );
                }
                for row in sqlx::query("SELECT contract_id, type_id, region_id, location_id, system_id, price, quantity, unit_price, is_copy, runs, me, te, issued, expires, dynamic FROM contract_listing")
                    .fetch_all(&self.pool)
                    .await?
                {
                    let (Ok(type_id), Ok(region_id)) = (
                        u32::try_from(row.get::<i64, _>("type_id")),
                        u32::try_from(row.get::<i64, _>("region_id")),
                    ) else {
                        continue;
                    };
                    data.by_type.entry(type_id).or_default().push(ContractOrder {
                        contract_id: row.get("contract_id"),
                        type_id,
                        region_id,
                        location_id: row.get("location_id"),
                        system_id: row.get("system_id"),
                        price: row.get("price"),
                        quantity: row.get("quantity"),
                        unit_price: row.get("unit_price"),
                        is_copy: row.get::<i64, _>("is_copy") != 0,
                        runs: row.get("runs"),
                        me: row.get("me"),
                        te: row.get("te"),
                        issued: row.get("issued"),
                        expires: row.get("expires"),
                        dynamic: row.get::<i64, _>("dynamic") != 0,
                    });
                }
                *self.data.write().unwrap_or_else(PoisonError::into_inner) = data;
                Ok::<(), sqlx::Error>(())
            })
            .await?;
        Ok(())
    }

    pub fn scrape_end(&self) -> Option<String> {
        self.read().scrape_end.clone()
    }

    /// 连同合同明细一起导入过的快照。旧版本留下的库只有统计、没有明细，当作还没导入，
    /// 这样升级后同一份快照也会再解析一次，不用手动处理。
    fn imported_scrape_end(&self) -> Option<String> {
        let data = self.read();
        data.scrape_end.clone().filter(|_| data.contracts > 0)
    }

    /// 上一次成功拉取的时间（秒）；没有为 0。
    pub fn pulled_at(&self) -> i64 {
        self.read().pulled_at
    }

    fn read(&self) -> std::sync::RwLockReadGuard<'_, Data> {
        self.data.read().unwrap_or_else(PoisonError::into_inner)
    }

    /// 用新快照整体替换：先在一个事务里写库，成功后再换内存里的那份。
    pub async fn replace(&self, parsed: &Parsed) -> Result<usize, sqlx::Error> {
        self.ready().await?;
        let stats = compute_stats(&parsed.listings);
        let scrape_end_ms = parse_time_ms(&parsed.scrape_end);
        let pulled_at = now_secs();
        let mut tx = self.pool.begin().await?;
        sqlx::query("DELETE FROM contract_stat")
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM contract_listing")
            .execute(&mut *tx)
            .await?;
        for (key, stat) in &stats {
            sqlx::query("INSERT INTO contract_stat (type_id, kind, me, te, n, min, p25, median) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
                .bind(i64::from(key.type_id))
                .bind(key.kind.code())
                .bind(i64::from(key.me))
                .bind(i64::from(key.te))
                .bind(i64::from(stat.n))
                .bind(stat.min)
                .bind(stat.p25)
                .bind(stat.median)
                .execute(&mut *tx)
                .await?;
        }
        for order in &parsed.listings {
            sqlx::query("INSERT OR REPLACE INTO contract_listing (contract_id, type_id, region_id, location_id, system_id, price, quantity, unit_price, is_copy, runs, me, te, issued, expires, dynamic) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
                .bind(order.contract_id)
                .bind(i64::from(order.type_id))
                .bind(i64::from(order.region_id))
                .bind(order.location_id)
                .bind(order.system_id)
                .bind(order.price)
                .bind(order.quantity)
                .bind(order.unit_price)
                .bind(i64::from(order.is_copy))
                .bind(order.runs)
                .bind(order.me)
                .bind(order.te)
                .bind(&order.issued)
                .bind(&order.expires)
                .bind(i64::from(order.dynamic))
                .execute(&mut *tx)
                .await?;
        }
        let (added, removed) = contract_book::sync(&mut tx, &parsed.book).await?;
        sqlx::query("INSERT INTO contract_snapshot (id, scrape_end, scrape_end_ms, pulled_at) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET scrape_end = excluded.scrape_end, scrape_end_ms = excluded.scrape_end_ms, pulled_at = excluded.pulled_at")
            .bind(&parsed.scrape_end)
            .bind(scrape_end_ms)
            .bind(pulled_at)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        info!(added, removed, "public contract details updated");
        let by_type = group_by_type(parsed.listings.iter().cloned());
        let buy_by_type = group_by_type(parsed.book.iter().filter_map(BookContract::as_buy_order));
        let keys = stats.len();
        *self.data.write().unwrap_or_else(PoisonError::into_inner) = Data {
            scrape_end: Some(parsed.scrape_end.clone()),
            scrape_end_ms,
            pulled_at,
            stats,
            by_type,
            buy_by_type,
            contracts: i64::try_from(parsed.book.len()).unwrap_or(i64::MAX),
        };
        Ok(keys)
    }

    /// 只记一次成功的核对（快照没变）。
    pub fn touch(&self) {
        self.data
            .write()
            .unwrap_or_else(PoisonError::into_inner)
            .pulled_at = now_secs();
    }

    fn lookup(&self, request: &PriceRequestItem) -> Option<PriceRow> {
        let data = self.read();
        let stat_of = |key: Key| {
            data.stats
                .get(&key)
                .copied()
                .filter(|s| s.n as usize >= MIN_SAMPLES)
        };
        let type_id = request.type_id;
        let (found, factor) = match request.copy {
            None => (
                stat_of(Key {
                    type_id,
                    kind: Kind::Other,
                    me: -1,
                    te: -1,
                })
                .map(|s| (s, Basis::Type)),
                1.0,
            ),
            Some(copy) => {
                let kind = if copy { Kind::Copy } else { Kind::Original };
                let exact = request.me.and_then(|me| {
                    let key = Key {
                        type_id,
                        kind,
                        me: i16::from(me),
                        te: request.te.map_or(-1, i16::from),
                    };
                    stat_of(key).map(|s| (s, Basis::Exact))
                });
                let found = exact.or_else(|| {
                    stat_of(Key {
                        type_id,
                        kind,
                        me: -1,
                        te: -1,
                    })
                    .map(|s| (s, Basis::AnyMe))
                });
                let factor = if copy {
                    f64::from(request.runs.unwrap_or(1).max(1))
                } else {
                    1.0
                };
                (found, factor)
            }
        };
        let (stat, basis) = found?;
        Some(PriceRow {
            index: 0,
            type_id,
            n: stat.n,
            min: stat.min * factor,
            low: stat.p25 * factor,
            median: stat.median * factor,
            basis,
            snapshot_at: data.scrape_end_ms,
        })
    }

    /// 快照时间、卖单、买单。
    fn orders(
        &self,
        type_id: u32,
        region_id: Option<u32>,
    ) -> (i64, Vec<ContractOrder>, Vec<ContractOrder>) {
        let data = self.read();
        let pick = |map: &HashMap<u32, Vec<ContractOrder>>| {
            map.get(&type_id)
                .map(|list| {
                    list.iter()
                        .filter(|order| region_id.is_none_or(|region| order.region_id == region))
                        .cloned()
                        .collect()
                })
                .unwrap_or_default()
        };
        (
            data.scrape_end_ms,
            pick(&data.by_type),
            pick(&data.buy_by_type),
        )
    }

    pub fn status(&self) -> serde_json::Value {
        let data = self.read();
        serde_json::json!({
            "scrapeEnd": data.scrape_end,
            "pulledAt": data.pulled_at,
            "keys": data.stats.len(),
            "listings": data.by_type.values().map(Vec::len).sum::<usize>(),
            "buyListings": data.buy_by_type.values().map(Vec::len).sum::<usize>(),
            "contracts": data.contracts,
        })
    }
}

// ---------- 接口 ----------

#[derive(Debug, Clone, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PriceRequestItem {
    pub type_id: u32,
    /// 蓝图：`true` 副本，`false` 原版；不给就是普通物品
    #[serde(default)]
    pub copy: Option<bool>,
    /// 副本的流程数，返回的价格已乘上它（不给按 1）
    #[serde(default)]
    pub runs: Option<u32>,
    #[serde(default)]
    pub me: Option<u8>,
    #[serde(default)]
    pub te: Option<u8>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct PricesRequest {
    pub items: Vec<PriceRequestItem>,
}

#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PriceRow {
    /// 请求里第几项（从 0 起）；没有数据的项不返回
    pub index: usize,
    pub type_id: u32,
    /// 样本数
    pub n: u32,
    /// 最低价
    pub min: f64,
    /// 第 25 百分位
    pub low: f64,
    pub median: f64,
    pub basis: Basis,
    /// 快照结束时间（毫秒时间戳）
    pub snapshot_at: i64,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PricesResponse {
    pub snapshot_at: i64,
    pub rows: Vec<PriceRow>,
}

#[derive(Debug, Deserialize, IntoParams)]
pub struct OrdersQuery {
    pub type_id: u32,
    /// 不给就是所有星域
    pub region_id: Option<u32>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ContractOrdersResponse {
    pub type_id: u32,
    /// 快照结束时间（毫秒时间戳），还没有快照时为 0
    pub snapshot_at: i64,
    /// 出售这个物品的单品合同
    pub orders: Vec<ContractOrder>,
    /// 收购这个物品的单品合同；`price` 是报酬
    pub buy_orders: Vec<ContractOrder>,
}

/// 含某个物品的一份合同。
#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ContractMatch {
    #[serde(flatten)]
    pub terms: ContractTerms,
    /// 合同里一共有几种物品
    pub type_count: i64,
    /// 这个物品在合同里的各行
    pub items: Vec<ContractItem>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ContractsByTypeResponse {
    pub type_id: u32,
    /// 快照结束时间（毫秒时间戳）
    pub snapshot_at: i64,
    pub contracts: Vec<ContractMatch>,
    /// 涉及的公开玩家建筑的名字
    pub structure_names: BTreeMap<i64, String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ContractDetailResponse {
    /// 快照结束时间（毫秒时间戳）
    pub snapshot_at: i64,
    #[serde(flatten)]
    pub terms: ContractTerms,
    pub items: Vec<ContractItem>,
    pub structure_names: BTreeMap<i64, String>,
}

pub struct ContractsState {
    store: Arc<ContractStore>,
    /// 公开建筑的名字和所在星系（和全宇宙订单共用一张表，由市场模块更新）
    structures: Arc<SnapshotStore>,
}

impl ContractsState {
    /// 快照里玩家建筑的合同没有星系：能从公开建筑列表查到的补上，并返回有名字的建筑。
    /// 列表读不了就不补。
    async fn locate<'a>(
        &self,
        places: impl Iterator<Item = (i64, &'a mut i64)>,
    ) -> BTreeMap<i64, String> {
        let places: Vec<_> = places.filter(|(id, _)| *id >= STRUCTURE_ID_MIN).collect();
        let mut ids: Vec<i64> = places.iter().map(|(id, _)| *id).collect();
        ids.sort_unstable();
        ids.dedup();
        let known = self
            .structures
            .structure_places(&ids)
            .await
            .unwrap_or_default();
        for (id, system_id) in places {
            if *system_id == 0 {
                *system_id = known
                    .get(&id)
                    .and_then(|place| place.system_id)
                    .unwrap_or(0);
            }
        }
        known
            .into_iter()
            .filter_map(|(id, place)| Some((id, place.name?)))
            .collect()
    }
}

type Shared = State<Arc<ContractsState>>;

fn error(status: StatusCode, message: &str) -> Response {
    (status, Json(serde_json::json!({ "error": message }))).into_response()
}

fn with_cache(mut response: Response, value: &'static str) -> Response {
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static(value));
    response
}

/// 批量问挂单价：每项一个键，没有数据（样本不足）的项不返回。
#[utoipa::path(
    post,
    path = "/v1/contracts/prices",
    request_body = PricesRequest,
    responses(
        (status = 200, description = "有数据的项，index 对应请求里的位置", body = PricesResponse),
        (status = 400, description = "没有项或超过 1000 项"),
        (status = 503, description = "还没有任何快照"),
    )
)]
async fn prices(State(state): Shared, Json(request): Json<PricesRequest>) -> Response {
    if request.items.is_empty() || request.items.len() > MAX_PRICE_ITEMS {
        return error(
            StatusCode::BAD_REQUEST,
            "items must have between 1 and 1000 entries",
        );
    }
    if state.store.ready().await.is_err() {
        return error(
            StatusCode::SERVICE_UNAVAILABLE,
            "contract database is not usable",
        );
    }
    let Some(snapshot_at) = state.store.scrape_end().map(|end| parse_time_ms(&end)) else {
        return no_snapshot();
    };
    let rows = request
        .items
        .iter()
        .enumerate()
        .filter_map(|(index, item)| {
            state.store.lookup(item).map(|mut row| {
                row.index = index;
                row
            })
        })
        .collect();
    with_cache(
        Json(PricesResponse { snapshot_at, rows }).into_response(),
        "public, max-age=300",
    )
}

fn no_snapshot() -> Response {
    let mut response = error(StatusCode::SERVICE_UNAVAILABLE, "no contract snapshot yet");
    response
        .headers_mut()
        .insert(header::RETRY_AFTER, HeaderValue::from_static("60"));
    response
}

/// 一个物品当前的单品合同挂单，出售和收购分开（可按星域过滤）。
/// 数据最多晚约半小时，合同可能已经被接受。
#[utoipa::path(
    get,
    path = "/v1/contracts/orders",
    params(OrdersQuery),
    responses(
        (status = 200, description = "该物品的合同挂单", body = ContractOrdersResponse),
        (status = 503, description = "还没有任何快照"),
    )
)]
async fn orders(State(state): Shared, Query(query): Query<OrdersQuery>) -> Response {
    if state.store.ready().await.is_err() || state.store.scrape_end().is_none() {
        return no_snapshot();
    }
    let (snapshot_at, mut list, mut buy) = state.store.orders(query.type_id, query.region_id);
    list.sort_by(|a, b| a.unit_price.total_cmp(&b.unit_price));
    buy.sort_by(|a, b| b.unit_price.total_cmp(&a.unit_price));
    state
        .locate(
            list.iter_mut()
                .chain(buy.iter_mut())
                .map(|o| (o.location_id, &mut o.system_id)),
        )
        .await;
    with_cache(
        Json(ContractOrdersResponse {
            type_id: query.type_id,
            snapshot_at,
            orders: list,
            buy_orders: buy,
        })
        .into_response(),
        "public, max-age=60",
    )
}

/// 含某个物品的所有公开合同（出售、收购、以物易物、拍卖），不分星域。
/// 快递合同没有物品清单，不在其中。
#[utoipa::path(
    get,
    path = "/v1/contracts/by-type/{type_id}",
    params(("type_id" = u32, Path, description = "物品 id")),
    responses(
        (status = 200, description = "含这个物品的合同，没有就是空", body = ContractsByTypeResponse),
        (status = 503, description = "还没有合同明细"),
    )
)]
async fn by_type(State(state): Shared, UrlPath(type_id): UrlPath<u32>) -> Response {
    if state.store.ready().await.is_err() {
        return no_snapshot();
    }
    let Some(end) = state.store.imported_scrape_end() else {
        return no_snapshot();
    };
    let Ok(rows) = contract_book::by_type(&state.store.pool, type_id).await else {
        return error(
            StatusCode::SERVICE_UNAVAILABLE,
            "contract database is not usable",
        );
    };
    let now = now_secs() * 1000;
    let mut contracts: Vec<ContractMatch> = rows
        .into_iter()
        .filter(|(terms, _, _)| parse_time_ms(&terms.expires) > now)
        .map(|(terms, type_count, items)| ContractMatch {
            terms,
            type_count,
            items,
        })
        .collect();
    let structure_names = state
        .locate(
            contracts
                .iter_mut()
                .map(|c| (c.terms.location_id, &mut c.terms.system_id)),
        )
        .await;
    with_cache(
        Json(ContractsByTypeResponse {
            type_id,
            snapshot_at: parse_time_ms(&end),
            contracts,
            structure_names,
        })
        .into_response(),
        "public, max-age=60",
    )
}

/// 一份公开合同的条款和物品清单。
#[utoipa::path(
    get,
    path = "/v1/contracts/public/{contract_id}",
    params(("contract_id" = i64, Path, description = "合同 id")),
    responses(
        (status = 200, description = "合同明细", body = ContractDetailResponse),
        (status = 404, description = "最新快照里没有这份合同（已被接受、删除或过期）"),
        (status = 503, description = "还没有合同明细"),
    )
)]
async fn detail(State(state): Shared, UrlPath(contract_id): UrlPath<i64>) -> Response {
    if state.store.ready().await.is_err() {
        return no_snapshot();
    }
    let Some(end) = state.store.imported_scrape_end() else {
        return no_snapshot();
    };
    match contract_book::by_id(&state.store.pool, contract_id).await {
        Ok(Some((mut terms, items))) => {
            let structure_names = state
                .locate(std::iter::once((terms.location_id, &mut terms.system_id)))
                .await;
            with_cache(
                Json(ContractDetailResponse {
                    snapshot_at: parse_time_ms(&end),
                    terms,
                    items,
                    structure_names,
                })
                .into_response(),
                "public, max-age=60",
            )
        }
        Ok(None) => error(StatusCode::NOT_FOUND, "contract is not in the snapshot"),
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            "contract database is not usable",
        ),
    }
}

pub fn routes(store: Arc<ContractStore>, structures: Arc<SnapshotStore>) -> Router {
    Router::new()
        .route("/prices", post(prices))
        .route("/orders", get(orders))
        .route("/by-type/{type_id}", get(by_type))
        .route("/public/{contract_id}", get(detail))
        .with_state(Arc::new(ContractsState { store, structures }))
}

#[derive(OpenApi)]
#[openapi(
    paths(prices, orders, by_type, detail),
    components(schemas(
        PricesRequest,
        PriceRequestItem,
        PricesResponse,
        PriceRow,
        Basis,
        ContractOrdersResponse,
        ContractOrder,
        ContractsByTypeResponse,
        ContractMatch,
        ContractDetailResponse,
        ContractTerms,
        ContractItem,
        ContractKind,
    ))
)]
pub struct ContractsApi;

// ---------- 拉取 ----------

/// 距下一次拉取（每小时的 :05 和 :35）还有多少秒。
pub fn seconds_until_pull(now: i64) -> i64 {
    let into_hour = now.rem_euclid(3600);
    PULL_MINUTES
        .iter()
        .map(|minute| {
            let at = minute * 60;
            if at > into_hour {
                at - into_hour
            } else {
                at + 3600 - into_hour
            }
        })
        .min()
        .unwrap_or(1800)
}

/// 拉一次最新快照；返回解析出的挂单数，快照没有变时返回 `None`。
pub async fn pull_once(
    store: &ContractStore,
    client: &EverefClient,
) -> Result<Option<(usize, usize, usize)>, String> {
    store.ready().await.map_err(|e| e.to_string())?;
    static DOWNLOADS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let temp = std::env::temp_dir().join(format!(
        "eve-public-contracts-{}-{}.tar.bz2",
        std::process::id(),
        DOWNLOADS.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
    ));
    let downloaded = client.download_file(LATEST_PATH, &temp).await;
    let known = store.imported_scrape_end();
    let parse_path = temp.clone();
    let parsed = match downloaded {
        Ok(_) => tokio::task::spawn_blocking(move || parse_archive(&parse_path, known.as_deref()))
            .await
            .map_err(|e| e.to_string())
            .and_then(|result| result),
        Err(error) => Err(error),
    };
    let _ = tokio::fs::remove_file(&temp).await;
    let Some(parsed) = parsed? else {
        store.touch();
        return Ok(None);
    };
    let listings = parsed.listings.len();
    let total = parsed.contracts_total;
    let keys = store.replace(&parsed).await.map_err(|e| e.to_string())?;
    Ok(Some((total, listings, keys)))
}

/// 常驻任务：库里的快照够新就不马上拉，之后每小时的 :05 和 :35 拉；失败只记日志，下一档再来。
pub async fn run_puller(store: Arc<ContractStore>, client: Arc<EverefClient>) {
    if let Err(error) = store.ready().await {
        warn!(%error, "contract database is not usable, puller stopped");
        return;
    }
    if store.imported_scrape_end().is_none() || now_secs() - store.pulled_at() > FRESH_ENOUGH {
        run_round(&store, &client).await;
    }
    loop {
        let wait = seconds_until_pull(now_secs());
        tokio::time::sleep(Duration::from_secs(u64::try_from(wait).unwrap_or(60))).await;
        run_round(&store, &client).await;
    }
}

async fn run_round(store: &ContractStore, client: &EverefClient) {
    match pull_once(store, client).await {
        Ok(Some((contracts, listings, keys))) => {
            info!(
                contracts,
                listings, keys, "public contracts snapshot imported"
            );
        }
        Ok(None) => info!("public contracts snapshot unchanged"),
        Err(error) => warn!(%error, "public contracts round failed, will retry at the next slot"),
    }
}

pub struct ContractsModule {
    store: Arc<ContractStore>,
    structures: Arc<SnapshotStore>,
    client: Arc<EverefClient>,
}

impl ContractsModule {
    pub const ID: &'static str = "contracts";

    pub fn new(config: &Config) -> Self {
        Self {
            store: Arc::new(ContractStore::open(&config.data_dir)),
            structures: Arc::new(SnapshotStore::open(&config.data_dir)),
            client: Arc::new(EverefClient::new(&config.everef_base, &config.user_agent)),
        }
    }
}

impl Module for ContractsModule {
    fn id(&self) -> &'static str {
        Self::ID
    }

    fn routes(&self, _ctx: &Ctx) -> Router {
        routes(Arc::clone(&self.store), Arc::clone(&self.structures))
    }

    fn status(&self) -> Option<StatusFn> {
        let store = Arc::clone(&self.store);
        Some(Arc::new(move || {
            let store = Arc::clone(&store);
            Box::pin(async move { store.status() })
        }))
    }

    fn tasks(&self, _ctx: &Ctx) -> Vec<BackgroundTask> {
        let store = Arc::clone(&self.store);
        let client = Arc::clone(&self.client);
        vec![BackgroundTask {
            name: "contracts-puller",
            future: Box::pin(run_puller(store, client)),
        }]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const END: &str = "2026-12-18T14:31:19Z";

    const CONTRACTS: &str = "\
contract_id,date_expired,date_issued,price,type,for_corporation,region_id,station_id,start_location_id,system_id,title,reward,buyout,volume,issuer_id,issuer_corporation_id
1,2026-12-30T00:00:00Z,2026-12-01T00:00:00Z,1000.0,item_exchange,false,10000002,60003760,60003760,30000142,\"a, b\",0.0,,1.5,77,88
2,2026-12-30T00:00:00Z,2026-12-01T00:00:00Z,2000.0,item_exchange,false,10000002,60003760,60003760,30000142,multi,0.0,,1.5,77,88
3,2026-12-30T00:00:00Z,2026-12-01T00:00:00Z,3000.0,item_exchange,false,10000002,60003760,60003760,30000142,wants,0.0,,1.5,77,88
4,2026-12-18T14:00:00Z,2026-12-01T00:00:00Z,4000.0,item_exchange,false,10000002,60003760,60003760,30000142,expired,0.0,,1.5,77,88
5,2026-12-30T00:00:00Z,2026-12-01T00:00:00Z,5000.0,auction,false,10000002,60003760,60003760,30000142,auction,0.0,9000.0,1.5,77,88
6,2026-12-30T00:00:00Z,2026-12-01T00:00:00Z,6000.0,item_exchange,true,10000002,60003760,60003760,30000142,corp,0.0,,1.5,77,88
7,2026-12-30T00:00:00Z,2026-12-01T00:00:00Z,0.0,item_exchange,false,10000002,60003760,60003760,30000142,free,0.0,,1.5,77,88
8,2026-12-30T00:00:00Z,2026-12-01T00:00:00Z,8000.0,item_exchange,false,10000002,,1040000000001,30000142,structure,0.0,,1.5,77,88
9,2026-12-30T00:00:00Z,2026-12-01T00:00:00Z,900.0,item_exchange,false,10000002,60003760,60003760,30000142,bpc,0.0,,1.5,77,88
10,2026-12-30T00:00:00Z,2026-12-01T00:00:00Z,0.0,item_exchange,true,10000002,,1040000000001,,buying,600.0,,0.0,77,88
11,2026-12-30T00:00:00Z,2026-12-01T00:00:00Z,0.0,courier,false,10000002,60003760,60003760,30000142,haul,600.0,,5.0,77,88
";

    const ITEMS: &str = "\
is_included,item_id,quantity,record_id,type_id,contract_id,is_blueprint_copy,material_efficiency,runs,time_efficiency
true,11,10,1,34,1,,,,
true,21,1,2,34,2,,,,
true,22,1,3,35,2,,,,
true,31,1,4,34,3,,,,
false,32,1,5,35,3,,,,
true,41,1,6,34,4,,,,
true,51,1,7,34,5,,,,
true,61,1,8,34,6,,,,
true,71,1,9,34,7,,,,
true,81,5,10,34,8,,,,
true,91,1,11,999,9,true,8,20,16
true,23,4,12,34,2,,,,
false,,3,13,34,10,,,,
";

    fn parse() -> Parsed {
        parse_tables(
            END,
            CONTRACTS.as_bytes(),
            ITEMS.as_bytes(),
            Some(
                "created_by,mutator_type_id,source_type_id,item_id,contract_id\n1,2,3,81,8\n"
                    .as_bytes(),
            ),
            Some("amount,bid_id,contract_id\n5000,1,5\n7000,2,5\n6000,3,5\n".as_bytes()),
        )
        .expect("parse")
    }

    #[test]
    fn only_single_item_public_contracts_are_kept() {
        let parsed = parse();
        let ids: Vec<i64> = parsed.listings.iter().map(|o| o.contract_id).collect();
        // 多物品(2)、要求对方给物品(3)、过期(4)、拍卖(5)、价格为 0(7) 都被排除；
        // 代表军团发布的(6)和个人的一样收
        assert_eq!(ids, vec![1, 6, 8, 9]);
        assert_eq!(parsed.contracts_total, 11);
    }

    #[test]
    fn quoted_commas_do_not_shift_columns_and_the_location_falls_back_to_the_start() {
        let parsed = parse();
        let first = &parsed.listings[0];
        assert_eq!(first.location_id, 60_003_760);
        assert!((first.unit_price - 100.0).abs() < 1e-9);
        let structure = &parsed.listings[2];
        assert_eq!(structure.location_id, 1_040_000_000_001);
        assert!(structure.dynamic);
        assert!((structure.unit_price - 1600.0).abs() < 1e-9);
    }

    #[test]
    fn a_blueprint_copy_is_priced_per_run_and_keyed_by_efficiency() {
        let parsed = parse();
        let bpc = &parsed.listings[3];
        assert!(bpc.is_copy);
        assert_eq!(bpc.runs, Some(20));
        assert!((sample_price(bpc) - 45.0).abs() < 1e-9);
        let keys = keys_of(bpc);
        assert_eq!(keys.len(), 3);
        assert!(keys
            .iter()
            .any(|k| k.me == 8 && k.te == 16 && k.kind == Kind::Copy));
        assert!(keys.iter().any(|k| k.me == 8 && k.te == -1));
        assert!(keys.iter().any(|k| k.me == -1 && k.te == -1));
    }

    #[test]
    fn quantiles_interpolate() {
        let values = [10.0, 20.0, 30.0, 40.0];
        assert!((quantile(&values, 0.5) - 25.0).abs() < 1e-9);
        assert!((quantile(&values, 0.25) - 17.5).abs() < 1e-9);
        assert!((quantile(&[5.0], 0.25) - 5.0).abs() < 1e-9);
    }

    fn copy_order(id: i64, price: f64, runs: i64, me: i64, te: i64) -> ContractOrder {
        ContractOrder {
            contract_id: id,
            type_id: 999,
            region_id: 10_000_002,
            location_id: 60_003_760,
            system_id: 30_000_142,
            price,
            quantity: 1,
            unit_price: price,
            is_copy: true,
            runs: Some(runs),
            me: Some(me),
            te: Some(te),
            issued: String::new(),
            expires: String::new(),
            dynamic: false,
        }
    }

    fn plain_order(id: i64, type_id: u32, price: f64, quantity: i64) -> ContractOrder {
        #[allow(clippy::cast_precision_loss)]
        let unit_price = price / quantity as f64;
        ContractOrder {
            contract_id: id,
            type_id,
            region_id: 10_000_002,
            location_id: 60_003_760,
            system_id: 30_000_142,
            price,
            quantity,
            unit_price,
            is_copy: false,
            runs: None,
            me: None,
            te: None,
            issued: String::new(),
            expires: String::new(),
            dynamic: false,
        }
    }

    async fn store_with(listings: Vec<ContractOrder>) -> ContractStore {
        let store = ContractStore::in_memory();
        store
            .replace(&Parsed {
                scrape_end: END.to_owned(),
                contracts_total: listings.len(),
                listings,
                book: Vec::new(),
            })
            .await
            .expect("replace");
        store
    }

    fn request(copy: Option<bool>, runs: Option<u32>, me: Option<u8>) -> PriceRequestItem {
        PriceRequestItem {
            type_id: 999,
            copy,
            runs,
            me,
            te: None,
        }
    }

    #[tokio::test]
    async fn blueprint_copies_use_exact_then_fall_back_to_any_me_and_scale_by_runs() {
        let store = store_with(vec![
            copy_order(1, 1000.0, 10, 10, 20),
            copy_order(2, 2000.0, 10, 10, 20),
            copy_order(3, 3000.0, 10, 10, 20),
            copy_order(4, 5000.0, 10, 4, 8),
        ])
        .await;
        // ME 10 有 3 个样本：按每流程 100/200/300，p25 = 150，中位数 = 200，乘 5 流程
        let exact = store
            .lookup(&request(Some(true), Some(5), Some(10)))
            .expect("exact");
        assert_eq!(exact.basis, Basis::Exact);
        assert_eq!(exact.n, 3);
        assert!((exact.low - 750.0).abs() < 1e-9);
        assert!((exact.median - 1000.0).abs() < 1e-9);
        // ME 4 只有一个样本，退回不区分 ME，4 个样本
        let any = store
            .lookup(&request(Some(true), Some(5), Some(4)))
            .expect("any");
        assert_eq!(any.basis, Basis::AnyMe);
        assert_eq!(any.n, 4);
        // 没给 ME：直接不区分；没给流程数按 1
        let none = store
            .lookup(&request(Some(true), None, None))
            .expect("none");
        assert_eq!(none.basis, Basis::AnyMe);
        assert!((none.median - 250.0).abs() < 1e-9);
    }

    #[tokio::test]
    async fn fewer_than_three_samples_means_no_data() {
        let store = store_with(vec![
            plain_order(1, 34, 100.0, 1),
            plain_order(2, 34, 120.0, 1),
        ])
        .await;
        let item = PriceRequestItem {
            type_id: 34,
            copy: None,
            runs: None,
            me: None,
            te: None,
        };
        assert!(store.lookup(&item).is_none());
    }

    #[tokio::test]
    async fn plain_items_are_priced_per_unit_and_kept_apart_from_blueprints() {
        let store = store_with(vec![
            plain_order(1, 34, 1000.0, 10),
            plain_order(2, 34, 220.0, 2),
            plain_order(3, 34, 120.0, 1),
            plain_order(4, 34, 500.0, 1),
        ])
        .await;
        let item = PriceRequestItem {
            type_id: 34,
            copy: None,
            runs: None,
            me: None,
            te: None,
        };
        let row = store.lookup(&item).expect("row");
        assert_eq!(row.basis, Basis::Type);
        assert_eq!(row.n, 4);
        assert!((row.min - 100.0).abs() < 1e-9);
        assert!((row.median - 115.0).abs() < 1e-9);
        let original = PriceRequestItem {
            copy: Some(false),
            ..item
        };
        assert!(store.lookup(&original).is_none());
    }

    #[tokio::test]
    async fn a_new_snapshot_replaces_everything_and_survives_a_reload() {
        let store = store_with(vec![plain_order(1, 34, 100.0, 1)]).await;
        let (_, list, _) = store.orders(34, None);
        assert_eq!(list.len(), 1);
        let again = Parsed {
            scrape_end: "2026-12-18T15:01:00Z".to_owned(),
            contracts_total: 1,
            listings: vec![plain_order(2, 35, 50.0, 1)],
            book: Vec::new(),
        };
        store.replace(&again).await.expect("replace");
        assert!(store.orders(34, None).1.is_empty());
        assert_eq!(store.orders(35, Some(10_000_002)).1.len(), 1);
        assert!(store.orders(35, Some(10_000_043)).1.is_empty());
        assert_eq!(store.scrape_end().as_deref(), Some("2026-12-18T15:01:00Z"));
    }

    #[tokio::test]
    async fn the_price_endpoint_returns_only_rows_with_data_and_rejects_bad_batches() {
        use axum::body::Body;
        use axum::http::Request;
        use tower::ServiceExt;
        let store = Arc::new(
            store_with(vec![
                plain_order(1, 34, 100.0, 1),
                plain_order(2, 34, 110.0, 1),
                plain_order(3, 34, 120.0, 1),
            ])
            .await,
        );
        let post = |body: serde_json::Value| {
            Request::post("/prices")
                .header("content-type", "application/json")
                .body(Body::from(body.to_string()))
                .expect("request")
        };
        let response = routes(Arc::clone(&store), no_structures())
            .oneshot(post(
                serde_json::json!({ "items": [{ "typeId": 35 }, { "typeId": 34 }] }),
            ))
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::OK);
        let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .expect("body");
        let body: serde_json::Value = serde_json::from_slice(&bytes).expect("json");
        assert_eq!(body["rows"].as_array().map(Vec::len), Some(1));
        assert_eq!(body["rows"][0]["index"], 1);
        assert_eq!(body["rows"][0]["basis"], "type");
        let too_many: Vec<serde_json::Value> = (0..=MAX_PRICE_ITEMS)
            .map(|id| serde_json::json!({ "typeId": id }))
            .collect();
        let response = routes(store, no_structures())
            .oneshot(post(serde_json::json!({ "items": too_many })))
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    }

    fn no_structures() -> Arc<SnapshotStore> {
        Arc::new(SnapshotStore::in_memory())
    }

    async fn get_json(router: Router, path: &str) -> (StatusCode, serde_json::Value) {
        use tower::ServiceExt;
        let request = axum::http::Request::get(path)
            .body(axum::body::Body::empty())
            .expect("request");
        let response = router.oneshot(request).await.expect("response");
        let status = response.status();
        let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .expect("body");
        (status, serde_json::from_slice(&bytes).expect("json"))
    }

    #[test]
    fn the_book_keeps_every_contract_with_items_and_classifies_it() {
        let parsed = parse();
        let kinds: Vec<(i64, ContractKind)> = parsed
            .book
            .iter()
            .map(|c| (c.terms.contract_id, c.terms.kind))
            .collect();
        // 只少了过期的(4)和快递(11)
        assert_eq!(
            kinds,
            vec![
                (1, ContractKind::Sell),
                (2, ContractKind::Sell),
                (3, ContractKind::Trade),
                (5, ContractKind::Auction),
                (6, ContractKind::Sell),
                (7, ContractKind::Sell),
                (8, ContractKind::Sell),
                (9, ContractKind::Sell),
                (10, ContractKind::Buy),
            ]
        );
        // 同样的两堆合成一行
        let multi = &parsed.book[1];
        assert_eq!((multi.stacks, multi.items.len()), (3, 2));
        assert_eq!(multi.items[0].quantity, 5);
        let auction = &parsed.book[3].terms;
        assert_eq!((auction.bid, auction.bids), (Some(7000.0), 3));
        assert!((auction.buyout - 9000.0).abs() < 1e-9);
        assert!(parsed.book[4].terms.for_corporation);
        assert!(parsed.book[6].items[0].dynamic);
    }

    #[test]
    fn a_buy_contract_is_priced_by_its_reward_and_stays_out_of_the_sell_side() {
        let parsed = parse();
        let buys: Vec<ContractOrder> = parsed
            .book
            .iter()
            .filter_map(BookContract::as_buy_order)
            .collect();
        assert_eq!(buys.len(), 1);
        assert_eq!((buys[0].contract_id, buys[0].quantity), (10, 3));
        assert!((buys[0].price - 600.0).abs() < 1e-9);
        assert!((buys[0].unit_price - 200.0).abs() < 1e-9);
        assert!(parsed.listings.iter().all(|o| o.contract_id != 10));
    }

    #[tokio::test]
    async fn details_follow_each_snapshot_and_buy_orders_survive_a_restart() {
        // 接口按当前时间滤掉过期的，这里换成很久以后才过期
        let mut parsed = parse();
        for contract in &mut parsed.book {
            contract.terms.expires = "2999-01-01T00:00:00Z".to_owned();
        }
        let dir = std::env::temp_dir().join(format!("eve-contract-book-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let path = dir.to_string_lossy().into_owned();
        let store = Arc::new(ContractStore::open(&path));
        store.replace(&parsed).await.expect("replace");

        let structures = no_structures();
        structures
            .replace_structures(
                &[crate::snapshot_orders::Structure {
                    structure_id: 1_040_000_000_001,
                    name: Some("Market Hall".to_owned()),
                    solar_system_id: Some(30_000_144),
                    type_id: None,
                    is_market_structure: false,
                }],
                "etag",
            )
            .await
            .expect("structures");
        let router =
            |store: &Arc<ContractStore>| routes(Arc::clone(store), Arc::clone(&structures));

        let (status, body) = get_json(router(&store), "/by-type/34").await;
        assert_eq!(status, StatusCode::OK);
        let list = body["contracts"].as_array().expect("contracts");
        assert_eq!(list.len(), 8);
        let multi = list.iter().find(|c| c["contractId"] == 2).expect("multi");
        assert_eq!(multi["typeCount"], 2);
        assert_eq!(multi["items"][0]["quantity"], 5);
        let buy = list.iter().find(|c| c["contractId"] == 10).expect("buy");
        assert_eq!(buy["kind"], "buy");
        assert_eq!(buy["systemId"], 30_000_144);
        assert_eq!(body["structureNames"]["1040000000001"], "Market Hall");

        let (status, body) = get_json(router(&store), "/public/3").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["kind"], "trade");
        assert_eq!(body["items"].as_array().map(Vec::len), Some(2));
        assert_eq!(body["items"][1]["included"], false);
        let (status, _) = get_json(router(&store), "/public/4").await;
        assert_eq!(status, StatusCode::NOT_FOUND);

        // 下一份快照：1 被接受了，拍卖多了一次出价，其余不变
        parsed.book.retain(|c| c.terms.contract_id != 1);
        for contract in &mut parsed.book {
            if contract.terms.contract_id == 5 {
                contract.terms.bid = Some(8000.0);
                contract.terms.bids = 4;
            }
        }
        store.replace(&parsed).await.expect("replace again");
        let (status, _) = get_json(router(&store), "/public/1").await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        let (_, body) = get_json(router(&store), "/public/5").await;
        assert_eq!(body["bid"], 8000.0);
        assert_eq!(body["bids"], 4);

        // 重启：从库里读回收购合同
        let reopened = Arc::new(ContractStore::open(&path));
        let (status, body) = get_json(router(&reopened), "/orders?type_id=34").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["buyOrders"][0]["contractId"], 10);
        assert_eq!(body["buyOrders"][0]["systemId"], 30_000_144);
        assert_eq!(body["orders"].as_array().map(Vec::len), Some(3));
        store.pool.close().await;
        reopened.pool.close().await;
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn a_database_from_before_the_details_is_imported_again() {
        // 只有统计和挂单、没有明细的库：价格照常可用，但同一份快照要再解析一次
        let store = Arc::new(store_with(vec![plain_order(1, 34, 100.0, 1)]).await);
        assert_eq!(store.scrape_end().as_deref(), Some(END));
        assert_eq!(store.imported_scrape_end(), None);
        let (status, _) = get_json(routes(store, no_structures()), "/by-type/34").await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    }

    #[test]
    fn pulls_are_at_five_and_thirty_five_past() {
        // 14:00:00 -> 14:05
        assert_eq!(seconds_until_pull(14 * 3600), 300);
        // 14:05:00 -> 14:35
        assert_eq!(seconds_until_pull(14 * 3600 + 300), 1800);
        // 14:36:00 -> 15:05
        assert_eq!(seconds_until_pull(14 * 3600 + 36 * 60), 29 * 60);
    }

    #[test]
    fn times_parse_to_milliseconds() {
        assert_eq!(parse_time_ms("1970-01-02T00:00:01Z"), 86_401_000);
        assert_eq!(parse_time_ms("nonsense"), 0);
        assert!(parse_time_ms(END) > 1_700_000_000_000);
    }
}
