//! 星域均价：最近一个完整交易日的星域级日均价，用来在估价页标出单价比均价高还是低。
//!
//! 数据来源是 EVE Ref 的每日市场历史归档（<https://data.everef.net/market-history/>，来源：EVE Ref，
//! <https://everef.net>）：`market-history/YYYY/market-history-YYYY-MM-DD.csv.bz2`，bzip2 压缩的 CSV，
//! 表头列是按字母排列的 `average,date,highest,lowest,order_count,volume,http_last_modified,region_id,type_id`，
//! 这里按表头列名取列，不依赖列的顺序。`totals.json` 给出每天的记录数。
//!
//! 按 EVE Ref 的使用说明：
//! - 带描述性 User-Agent（沿用服务的 `USER_AGENT`）；
//! - 站点不返回 `ETag` / `Last-Modified`，只在 `totals.json` 里某天的记录数与上次导入时不同才重新下载；
//! - 归档可能在发布后又被补全（过去的日子会原地更新），所以每小时对最近 3 天核对一次记录数；
//! - 下载一个文件一次，文件之间留间隔，不并发。
//!
//! 这里只存「每个（星域，物品）最新的一天」；所有星域合并的历史走势在 `universe_history`，和这里共用
//! 下载下来的同一个文件。EVE Ref 里没有的物品（例如当天没成交）由后台队列向 ESI
//! 的历史接口补（走 `EsiGate`，该路由间隔 800 毫秒），每个物品 24 小时内最多问一次，标记来源 `esi`。
//! 接口读取只查内存里的这张表，不发任何请求。

use std::collections::{HashMap, HashSet, VecDeque};
use std::io::{BufRead, BufReader};
use std::path::Path;
use std::str::FromStr;
use std::sync::{Mutex, PoisonError, RwLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::{Row, SqlitePool};
use tokio::sync::{Notify, OnceCell};
use tracing::{debug, info, warn};
use utoipa::ToSchema;

use crate::esi::EsiClient;
use crate::model::HistoryEntry;
use crate::universe_history::{self, UniverseHistoryStore};

pub const SOURCE_EVEREF: &str = "everef";
pub const SOURCE_ESI: &str = "esi";

/// 每小时核对一次 totals.json
pub const IMPORT_INTERVAL: Duration = Duration::from_secs(3600);
/// 核对最近几个完整的日子
pub const IMPORT_DAYS: usize = 3;
/// 下载失败的重试次数和退避基数（1 秒、2 秒、4 秒…）
const IMPORT_ATTEMPTS: u32 = 4;
const IMPORT_BACKOFF: Duration = Duration::from_secs(1);
/// 两个文件之间至少隔这么久
const GAP_BETWEEN_FILES: Duration = Duration::from_secs(3);
/// 一个物品向 ESI 补均价的最小间隔
const GAP_RETRY_AFTER: i64 = 24 * 3600;
/// 补均价的队列最多排这么多个，超过的丢弃（下次估价还会再排）
const GAP_QUEUE_MAX: usize = 20_000;
/// 某一天的记录数低于前面几天最大值的这个比例，视为归档还没出完（EVE Ref 每天上午才出前一天的）
const COMPLETE_RATIO: f64 = 0.5;

/// 一个物品在一个星域里最新一个完整交易日的均价。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct RegionalAverage {
    /// 当天成交均价（ISK）
    pub average: f64,
    /// 当天成交量
    pub volume: i64,
    /// 交易日（UTC，`YYYY-MM-DD`）
    pub date: String,
}

#[derive(Debug, Clone)]
struct Stored {
    average: f64,
    volume: i64,
    date: String,
    source: &'static str,
}

/// 导入用的一行。
#[derive(Debug, Clone, PartialEq)]
pub struct DayRow {
    pub region_id: u32,
    pub type_id: u32,
    pub date: String,
    pub average: f64,
    pub volume: i64,
}

#[derive(Debug, Default)]
struct GapQueue {
    order: VecDeque<(u32, u32)>,
    queued: HashSet<(u32, u32)>,
    /// 最近问过 ESI 的时间（秒）
    attempted: HashMap<(u32, u32), i64>,
}

const SCHEMA: &[&str] = &[
    "CREATE TABLE IF NOT EXISTS market_regional_average (
        region_id INTEGER NOT NULL,
        type_id INTEGER NOT NULL,
        date TEXT NOT NULL,
        average REAL NOT NULL,
        volume INTEGER NOT NULL,
        fetched_at INTEGER NOT NULL,
        source TEXT NOT NULL,
        PRIMARY KEY (region_id, type_id)
    )",
    // 每个已导入日子在 totals.json 里的记录数；与最新的 totals.json 不同才重新下载
    "CREATE TABLE IF NOT EXISTS market_history_days (day TEXT PRIMARY KEY, total INTEGER NOT NULL, at INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS market_gap_attempt (region_id INTEGER NOT NULL, type_id INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (region_id, type_id))",
];

pub struct RegionalStore {
    pool: SqlitePool,
    schema: OnceCell<()>,
    regions: Vec<u32>,
    rows: RwLock<HashMap<(u32, u32), Stored>>,
    gap: Mutex<GapQueue>,
    wake: Notify,
    /// 最近一次成功核对 / 导入的时间（秒）和最新的日子
    last_import: RwLock<Option<(i64, String)>>,
}

pub(crate) fn now_secs() -> i64 {
    i64::try_from(
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_secs()),
    )
    .unwrap_or(0)
}

/// 秒级时间戳所在 UTC 日的 `YYYY-MM-DD`。
pub fn day_string(unix_secs: i64) -> String {
    let z = unix_secs.div_euclid(86_400) + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}")
}

impl RegionalStore {
    /// 数据目录下的 `market-history.db`；连接是惰性的，表在第一次使用时建立。
    pub fn open(data_dir: &str, regions: Vec<u32>) -> Self {
        let _ = std::fs::create_dir_all(data_dir);
        let options = SqliteConnectOptions::new()
            .filename(Path::new(data_dir).join("market-history.db"))
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Normal)
            .busy_timeout(Duration::from_secs(30));
        Self::from_options(options, 2, regions)
    }

    /// 内存库（测试用，单连接）。
    pub fn in_memory(regions: Vec<u32>) -> Self {
        let options = SqliteConnectOptions::from_str("sqlite::memory:").expect("valid sqlite url");
        Self::from_options(options, 1, regions)
    }

    fn from_options(options: SqliteConnectOptions, connections: u32, regions: Vec<u32>) -> Self {
        Self {
            pool: SqlitePoolOptions::new()
                .max_connections(connections)
                .connect_lazy_with(options),
            schema: OnceCell::new(),
            regions,
            rows: RwLock::new(HashMap::new()),
            gap: Mutex::new(GapQueue::default()),
            wake: Notify::new(),
            last_import: RwLock::new(None),
        }
    }

    /// 建表并把库里已有的均价读进内存（只做一次）。
    pub async fn ready(&self) -> Result<(), sqlx::Error> {
        self.schema
            .get_or_try_init(|| async {
                for statement in SCHEMA {
                    sqlx::query(*statement).execute(&self.pool).await?;
                }
                let rows = sqlx::query(
                    "SELECT region_id, type_id, date, average, volume, source FROM market_regional_average",
                )
                .fetch_all(&self.pool)
                .await?;
                {
                    let mut map = self.rows.write().unwrap_or_else(PoisonError::into_inner);
                    for row in rows {
                        let region: i64 = row.get("region_id");
                        let type_id: i64 = row.get("type_id");
                        let source: String = row.get("source");
                        if let (Ok(region), Ok(type_id)) =
                            (u32::try_from(region), u32::try_from(type_id))
                        {
                            map.insert(
                                (region, type_id),
                                Stored {
                                    average: row.get("average"),
                                    volume: row.get("volume"),
                                    date: row.get("date"),
                                    source: if source == SOURCE_ESI {
                                        SOURCE_ESI
                                    } else {
                                        SOURCE_EVEREF
                                    },
                                },
                            );
                        }
                    }
                }
                let attempts = sqlx::query("SELECT region_id, type_id, at FROM market_gap_attempt")
                    .fetch_all(&self.pool)
                    .await?;
                let mut known = HashMap::new();
                for row in attempts {
                    let region: i64 = row.get("region_id");
                    let type_id: i64 = row.get("type_id");
                    if let (Ok(region), Ok(type_id)) = (u32::try_from(region), u32::try_from(type_id)) {
                        known.insert((region, type_id), row.get::<i64, _>("at"));
                    }
                }
                self.gap
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner)
                    .attempted
                    .extend(known);
                let last = sqlx::query("SELECT MAX(day) AS day, MAX(at) AS at FROM market_history_days")
                    .fetch_one(&self.pool)
                    .await?;
                if let (Some(day), Some(at)) = (
                    last.get::<Option<String>, _>("day"),
                    last.get::<Option<i64>, _>("at"),
                ) {
                    *self
                        .last_import
                        .write()
                        .unwrap_or_else(PoisonError::into_inner) = Some((at, day));
                }
                Ok::<(), sqlx::Error>(())
            })
            .await?;
        Ok(())
    }

    /// 读均价：只查内存，不发请求。
    pub fn get(&self, region: u32, type_id: u32) -> Option<RegionalAverage> {
        self.rows
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .get(&(region, type_id))
            .map(|stored| RegionalAverage {
                average: stored.average,
                volume: stored.volume,
                date: stored.date.clone(),
            })
    }

    /// 写入一批行：每个（星域，物品）只保留最新的一天；同一天时 EVE Ref 的数据优先于 ESI 补的。
    /// 只收镜像的星域。返回实际改动的行数。
    pub async fn apply(&self, rows: &[DayRow], source: &'static str) -> Result<usize, sqlx::Error> {
        self.ready().await?;
        let fetched_at = now_secs();
        let mut changed = Vec::new();
        {
            let mut map = self.rows.write().unwrap_or_else(PoisonError::into_inner);
            for row in rows {
                if !self.regions.contains(&row.region_id) {
                    continue;
                }
                let key = (row.region_id, row.type_id);
                let replace = match map.get(&key) {
                    None => true,
                    Some(old) => {
                        row.date > old.date
                            || (row.date == old.date
                                && (source == SOURCE_EVEREF || old.source == SOURCE_ESI))
                    }
                };
                if replace {
                    map.insert(
                        key,
                        Stored {
                            average: row.average,
                            volume: row.volume,
                            date: row.date.clone(),
                            source,
                        },
                    );
                    changed.push(row);
                }
            }
        }
        let mut tx = self.pool.begin().await?;
        for row in &changed {
            sqlx::query(
                "INSERT INTO market_regional_average (region_id, type_id, date, average, volume, fetched_at, source)
                 VALUES (?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT (region_id, type_id) DO UPDATE SET
                    date = excluded.date, average = excluded.average, volume = excluded.volume,
                    fetched_at = excluded.fetched_at, source = excluded.source",
            )
            .bind(i64::from(row.region_id))
            .bind(i64::from(row.type_id))
            .bind(&row.date)
            .bind(row.average)
            .bind(row.volume)
            .bind(fetched_at)
            .bind(source)
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        Ok(changed.len())
    }

    /// 某一天上次导入时 totals.json 里的记录数。
    pub async fn imported_total(&self, day: &str) -> Result<Option<i64>, sqlx::Error> {
        self.ready().await?;
        Ok(
            sqlx::query("SELECT total FROM market_history_days WHERE day = ?")
                .bind(day)
                .fetch_optional(&self.pool)
                .await?
                .map(|row| row.get("total")),
        )
    }

    pub async fn record_day(&self, day: &str, total: i64) -> Result<(), sqlx::Error> {
        self.ready().await?;
        let at = now_secs();
        sqlx::query(
            "INSERT INTO market_history_days (day, total, at) VALUES (?, ?, ?)
             ON CONFLICT (day) DO UPDATE SET total = excluded.total, at = excluded.at",
        )
        .bind(day)
        .bind(total)
        .bind(at)
        .execute(&self.pool)
        .await?;
        let mut last = self
            .last_import
            .write()
            .unwrap_or_else(PoisonError::into_inner);
        if last
            .as_ref()
            .is_none_or(|(_, newest)| day >= newest.as_str())
        {
            *last = Some((at, day.to_owned()));
        }
        Ok(())
    }

    // ---------- ESI 补缺 ----------

    /// 这个物品在这个星域没有均价时排进补缺队列（去重；24 小时内问过的不再排）。
    ///
    /// 库还没读完时不排：此时内存里没有均价也没有「最近问过」的记录，会把已有的物品当成缺的、
    /// 把 24 小时内问过的再问一遍；这次返回空，下一次请求再排。
    pub fn want(&self, region: u32, type_id: u32) {
        if !self.schema.initialized()
            || !self.regions.contains(&region)
            || self.get(region, type_id).is_some()
        {
            return;
        }
        let key = (region, type_id);
        let now = now_secs();
        let mut gap = self.gap.lock().unwrap_or_else(PoisonError::into_inner);
        if gap.queued.contains(&key)
            || gap
                .attempted
                .get(&key)
                .is_some_and(|at| now - *at < GAP_RETRY_AFTER)
            || gap.queued.len() >= GAP_QUEUE_MAX
        {
            return;
        }
        gap.queued.insert(key);
        gap.order.push_back(key);
        drop(gap);
        self.wake.notify_one();
    }

    pub fn queue_len(&self) -> usize {
        self.gap
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .order
            .len()
    }

    fn pop_wanted(&self) -> Option<(u32, u32)> {
        let mut gap = self.gap.lock().unwrap_or_else(PoisonError::into_inner);
        let key = gap.order.pop_front()?;
        gap.queued.remove(&key);
        Some(key)
    }

    /// 取队列里的下一个，向 ESI 要它的历史，写入最近一个完整交易日。队列空时返回 `false`。
    /// 请求走 `EsiGate`（历史路由的间隔由闸门保证），记下这次尝试，不论成功与否 24 小时内不再问。
    pub async fn fill_next(&self, esi: &EsiClient) -> bool {
        let Some((region, type_id)) = self.pop_wanted() else {
            return false;
        };
        let now = now_secs();
        self.gap
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .attempted
            .insert((region, type_id), now);
        if self.ready().await.is_ok() {
            let _ = sqlx::query(
                "INSERT INTO market_gap_attempt (region_id, type_id, at) VALUES (?, ?, ?)
                 ON CONFLICT (region_id, type_id) DO UPDATE SET at = excluded.at",
            )
            .bind(i64::from(region))
            .bind(i64::from(type_id))
            .bind(now)
            .execute(&self.pool)
            .await;
        }
        match esi
            .get_json::<Vec<HistoryEntry>>(&format!("/markets/{region}/history/?type_id={type_id}"))
            .await
        {
            Ok((entries, _)) => {
                let today = day_string(now);
                // 当天还没结束，不算完整交易日
                if let Some(entry) = entries.iter().rfind(|entry| entry.date < today) {
                    let row = DayRow {
                        region_id: region,
                        type_id,
                        date: entry.date.clone(),
                        average: entry.average,
                        volume: entry.volume,
                    };
                    if let Err(error) = self.apply(&[row], SOURCE_ESI).await {
                        warn!(%error, "saving a gap-filled regional average failed");
                    }
                } else {
                    debug!(region, type_id, "no completed trading day in ESI history");
                }
            }
            Err(error) => warn!(%error, region, type_id, "regional average gap fill failed"),
        }
        true
    }

    /// 补缺的常驻任务：队列空就睡，来了新的就醒。
    pub async fn run_gap_fill(&self, esi: std::sync::Arc<EsiClient>) {
        loop {
            if !self.fill_next(&esi).await {
                self.wake.notified().await;
            }
        }
    }

    // ---------- 运维状态 ----------

    /// `/admin` 里的状态：每个星域有均价的物品数、最近一次导入、补缺队列长度。
    pub fn status(&self) -> serde_json::Value {
        let map = self.rows.read().unwrap_or_else(PoisonError::into_inner);
        let regions: Vec<serde_json::Value> = self
            .regions
            .iter()
            .map(|region| {
                let (total, esi) = map.iter().filter(|((r, _), _)| r == region).fold(
                    (0_usize, 0_usize),
                    |(total, esi), (_, stored)| {
                        (total + 1, esi + usize::from(stored.source == SOURCE_ESI))
                    },
                );
                serde_json::json!({ "region": region, "types": total, "fromEsi": esi })
            })
            .collect();
        drop(map);
        let last = self
            .last_import
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .clone();
        serde_json::json!({
            "regions": regions,
            "lastImportAt": last.as_ref().map(|(at, _)| *at),
            "lastImportDay": last.map(|(_, day)| day),
            "gapFillQueue": self.queue_len(),
        })
    }
}

// ---------- EVE Ref 归档 ----------

/// 解析一天的 CSV（已解压的行）：按表头取列，只留镜像星域的行。
pub fn parse_day_csv<R: BufRead>(reader: R, regions: &[u32]) -> Result<Vec<DayRow>, String> {
    let mut lines = reader.lines();
    let header = lines
        .next()
        .ok_or_else(|| "empty file".to_owned())?
        .map_err(|error| error.to_string())?;
    let columns: Vec<&str> = header.trim().split(',').collect();
    let index = |name: &str| {
        columns
            .iter()
            .position(|column| *column == name)
            .ok_or_else(|| format!("missing column {name}"))
    };
    let (average, date, volume, region_id, type_id) = (
        index("average")?,
        index("date")?,
        index("volume")?,
        index("region_id")?,
        index("type_id")?,
    );
    let needed = [average, date, volume, region_id, type_id]
        .into_iter()
        .max()
        .unwrap_or(0);
    let wanted: HashSet<u32> = regions.iter().copied().collect();
    let mut rows = Vec::new();
    for line in lines {
        let line = line.map_err(|error| error.to_string())?;
        let fields: Vec<&str> = line.trim().split(',').collect();
        if fields.len() <= needed {
            continue;
        }
        let Ok(region) = fields[region_id].parse::<u32>() else {
            continue;
        };
        if !wanted.contains(&region) {
            continue;
        }
        let (Ok(type_id), Ok(average), Ok(volume)) = (
            fields[type_id].parse::<u32>(),
            fields[average].parse::<f64>(),
            fields[volume].parse::<i64>(),
        ) else {
            continue;
        };
        rows.push(DayRow {
            region_id: region,
            type_id,
            date: fields[date].to_owned(),
            average,
            volume,
        });
    }
    Ok(rows)
}

/// 解开 `.csv.bz2`（从文件边解压边按行读，不把压缩包或解压后的全文读进内存）。
pub fn parse_day_archive(path: &Path, regions: &[u32]) -> Result<Vec<DayRow>, String> {
    let file = std::fs::File::open(path).map_err(|error| error.to_string())?;
    parse_day_csv(
        BufReader::new(bzip2::read::BzDecoder::new(BufReader::new(file))),
        regions,
    )
}

pub struct EverefClient {
    http: reqwest::Client,
    base: String,
    backoff: Duration,
}

impl EverefClient {
    /// 普通 HTTP 客户端，不走 `EsiGate`（那是给 ESI 的闸门）；带描述性 User-Agent。
    pub fn new(base: &str, user_agent: &str) -> Self {
        let http = reqwest::Client::builder()
            .user_agent(user_agent)
            .timeout(Duration::from_secs(120))
            .build()
            .expect("http client");
        Self {
            http,
            base: base.trim_end_matches('/').to_owned(),
            backoff: IMPORT_BACKOFF,
        }
    }

    /// 测试用：缩短退避。
    pub fn with_backoff(mut self, backoff: Duration) -> Self {
        self.backoff = backoff;
        self
    }

    async fn get_once(&self, path: &str) -> Result<Vec<u8>, String> {
        let response = self
            .http
            .get(format!("{}{path}", self.base))
            .send()
            .await
            .map_err(|error| error.to_string())?;
        if !response.status().is_success() {
            return Err(format!("status {}", response.status()));
        }
        response
            .bytes()
            .await
            .map(|bytes| bytes.to_vec())
            .map_err(|error| error.to_string())
    }

    /// 失败后指数退避重试；404 不重试（那一天还没出）。
    pub async fn get(&self, path: &str) -> Result<Vec<u8>, String> {
        let mut last = String::new();
        for attempt in 0..IMPORT_ATTEMPTS {
            match self.get_once(path).await {
                Ok(bytes) => return Ok(bytes),
                Err(error) if error == "status 404 Not Found" => return Err(error),
                Err(error) => {
                    warn!(path, attempt = attempt + 1, %error, "everef request failed");
                    last = error;
                    if attempt + 1 < IMPORT_ATTEMPTS {
                        tokio::time::sleep(self.backoff * 2_u32.pow(attempt)).await;
                    }
                }
            }
        }
        Err(last)
    }

    /// 每天的记录数（`YYYY-MM-DD` -> 数量）。
    pub async fn totals(&self) -> Result<HashMap<String, i64>, String> {
        let body = self.get("/market-history/totals.json").await?;
        serde_json::from_slice(&body).map_err(|error| error.to_string())
    }

    /// 一天的压缩文件分块写进临时文件（不整个读进内存），返回写入的字节数；失败按同样的退避重试。
    pub async fn download_day(&self, day: &str, target: &Path) -> Result<u64, String> {
        let path = format!("/market-history/{}/market-history-{day}.csv.bz2", &day[..4]);
        self.download_file(&path, target).await
    }

    /// 任意路径的文件分块写进临时文件，失败按同样的退避重试；404 不重试。
    pub async fn download_file(&self, path: &str, target: &Path) -> Result<u64, String> {
        let mut last = String::new();
        for attempt in 0..IMPORT_ATTEMPTS {
            match self.download_once(path, target).await {
                Ok(size) => return Ok(size),
                Err(error) if error == "status 404 Not Found" => return Err(error),
                Err(error) => {
                    warn!(path, attempt = attempt + 1, %error, "everef download failed");
                    last = error;
                    if attempt + 1 < IMPORT_ATTEMPTS {
                        tokio::time::sleep(self.backoff * 2_u32.pow(attempt)).await;
                    }
                }
            }
        }
        Err(last)
    }

    async fn download_once(&self, path: &str, target: &Path) -> Result<u64, String> {
        use tokio::io::AsyncWriteExt;
        let mut response = self
            .http
            .get(format!("{}{path}", self.base))
            .send()
            .await
            .map_err(|error| error.to_string())?;
        if !response.status().is_success() {
            return Err(format!("status {}", response.status()));
        }
        let mut file = tokio::fs::File::create(target)
            .await
            .map_err(|error| error.to_string())?;
        let mut size = 0_u64;
        while let Some(chunk) = response.chunk().await.map_err(|error| error.to_string())? {
            file.write_all(&chunk)
                .await
                .map_err(|error| error.to_string())?;
            size += chunk.len() as u64;
        }
        file.flush().await.map_err(|error| error.to_string())?;
        Ok(size)
    }
}

/// 该核对哪几天：昨天及更早的、最近 `IMPORT_DAYS` 个完整的日子（新的在前）。
/// 当天不算；记录数不到前面几天最大值一半的日子视为归档还没出完，跳过。
pub fn importable_days(totals: &HashMap<String, i64>, today: &str) -> Vec<String> {
    let mut days: Vec<&String> = totals
        .keys()
        .filter(|day| day.as_str() < today && day.len() == 10)
        .collect();
    days.sort();
    days.reverse();
    let mut out = Vec::new();
    for (position, day) in days.iter().enumerate() {
        // 比它早的 7 天里最大的记录数
        let reference = days
            .iter()
            .skip(position + 1)
            .take(7)
            .filter_map(|earlier| totals.get(*earlier))
            .copied()
            .max()
            .unwrap_or(0);
        #[allow(clippy::cast_precision_loss)]
        let complete = reference == 0 || totals[*day] as f64 >= reference as f64 * COMPLETE_RATIO;
        if complete {
            out.push((*day).clone());
            if out.len() == IMPORT_DAYS {
                break;
            }
        }
    }
    out
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct ImportReport {
    /// 下载并导入的日子
    pub imported: Vec<String>,
    /// 记录数没变、跳过的日子
    pub unchanged: Vec<String>,
    /// 导入的行数（只算镜像星域）
    pub rows: usize,
    /// 下载的字节数（压缩后）
    pub bytes: usize,
    /// 这次取到的 `totals.json`，接着补更早的日子时不用再取一次
    pub totals: HashMap<String, i64>,
}

/// 下载一天的归档到临时文件，在阻塞线程里交给 `parse`，用完删掉。返回下载的字节数和解析结果；
/// 外层的错误是下载失败。
pub(crate) async fn fetch_day<T: Send + 'static>(
    client: &EverefClient,
    day: &str,
    parse: impl FnOnce(&Path) -> Result<T, String> + Send + 'static,
) -> Result<(usize, Result<T, String>), String> {
    static DOWNLOADS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let temp = std::env::temp_dir().join(format!(
        "eve-market-history-{day}-{}-{}.csv.bz2",
        std::process::id(),
        DOWNLOADS.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
    ));
    let result = match client.download_day(day, &temp).await {
        Ok(size) => {
            let path = temp.clone();
            let parsed = tokio::task::spawn_blocking(move || parse(&path))
                .await
                .map_err(|error| error.to_string())
                .and_then(|parsed| parsed);
            Ok((usize::try_from(size).unwrap_or(usize::MAX), parsed))
        }
        Err(error) => Err(error),
    };
    let _ = tokio::fs::remove_file(&temp).await;
    result
}

/// 核对一次：对每个该导入的日子，记录数与上次不同才下载。旧的日子先导入，所以新的日子最后写、最终生效。
/// 给了 `universe` 时同一个文件顺带写入全宇宙合并的历史。
pub async fn import_round(
    store: &RegionalStore,
    universe: Option<&UniverseHistoryStore>,
    client: &EverefClient,
    now: i64,
    pause: Duration,
) -> Result<ImportReport, String> {
    let totals = client.totals().await?;
    let mut days = importable_days(&totals, &day_string(now));
    days.reverse();
    let mut report = ImportReport::default();
    let mut downloaded = false;
    if let Some(universe) = universe {
        universe.ready().await.map_err(|e| e.to_string())?;
    }
    for day in days {
        let total = totals[&day];
        if store
            .imported_total(&day)
            .await
            .map_err(|e| e.to_string())?
            == Some(total)
            && universe.is_none_or(|universe| universe.total_of(&day) == Some(total))
        {
            report.unchanged.push(day);
            continue;
        }
        if downloaded {
            tokio::time::sleep(pause).await;
        }
        downloaded = true;
        let regions = store.regions.clone();
        let merge_day = universe.map(|_| day.clone());
        let (size, parsed) = fetch_day(client, &day, move |path| {
            let rows = parse_day_archive(path, &regions)?;
            let merged = merge_day
                .map(|day| universe_history::aggregate_day_archive(path, &day))
                .transpose()?;
            Ok((rows, merged))
        })
        .await?;
        let (rows, merged) = parsed?;
        let changed = store
            .apply(&rows, SOURCE_EVEREF)
            .await
            .map_err(|e| e.to_string())?;
        if let (Some(universe), Some(merged)) = (universe, merged) {
            universe
                .replace_day(&day, total, &merged)
                .await
                .map_err(|e| e.to_string())?;
        }
        store
            .record_day(&day, total)
            .await
            .map_err(|e| e.to_string())?;
        info!(day = %day, rows = rows.len(), changed, bytes = size, "market history day imported");
        report.rows += rows.len();
        report.bytes += size;
        report.imported.push(day);
    }
    if report.imported.is_empty() {
        // 没有新数据也算一次成功的核对
        if let Some(day) = report.unchanged.first() {
            store.touch_import(day);
        }
    }
    report.totals = totals;
    Ok(report)
}

impl RegionalStore {
    fn touch_import(&self, newest_day: &str) {
        let mut last = self
            .last_import
            .write()
            .unwrap_or_else(PoisonError::into_inner);
        let day = last
            .as_ref()
            .map_or_else(|| newest_day.to_owned(), |(_, day)| day.clone());
        *last = Some((now_secs(), day));
    }
}

/// 常驻的导入任务：启动时马上核对一次，之后每小时一次；失败只记日志，下一小时再来。
/// 两次核对之间慢慢回填全宇宙历史，和核对串行，不会同时下载两个归档。
pub async fn run_importer(
    store: std::sync::Arc<RegionalStore>,
    universe: std::sync::Arc<UniverseHistoryStore>,
    client: std::sync::Arc<EverefClient>,
) {
    if let Err(error) = store.ready().await {
        warn!(%error, "market history database is not usable, importer stopped");
        return;
    }
    // 全宇宙历史的库坏了不影响星域均价
    let universe = match universe.ready().await {
        Ok(()) => Some(universe),
        Err(error) => {
            warn!(%error, "universe market history database is not usable");
            None
        }
    };
    let mut skipped = HashSet::new();
    loop {
        let next = Instant::now() + IMPORT_INTERVAL;
        let now = now_secs();
        match import_round(&store, universe.as_deref(), &client, now, GAP_BETWEEN_FILES).await {
            Ok(report) => {
                info!(
                    imported = report.imported.len(),
                    unchanged = report.unchanged.len(),
                    rows = report.rows,
                    bytes = report.bytes,
                    "market history round done"
                );
                if let Some(universe) = &universe {
                    match universe_history::backfill(
                        universe,
                        &client,
                        &report.totals,
                        now,
                        universe_history::BACKFILL_PAUSE,
                        next,
                        &mut skipped,
                    )
                    .await
                    {
                        Ok(0) => {}
                        Ok(days) => info!(days, "universe market history days written"),
                        Err(error) => warn!(%error, "universe market history backfill failed"),
                    }
                }
            }
            Err(error) => warn!(%error, "market history round failed, will retry next hour"),
        }
        tokio::time::sleep_until(next.into()).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn totals(pairs: &[(&str, i64)]) -> HashMap<String, i64> {
        pairs
            .iter()
            .map(|(day, total)| ((*day).to_owned(), *total))
            .collect()
    }

    #[tokio::test]
    async fn nothing_is_queued_before_the_database_is_loaded() {
        let dir = std::env::temp_dir().join(format!("eve-regional-{}", now_secs()));
        let path = dir.to_string_lossy().into_owned();
        // 第一次运行：问过一次 ESI，记下尝试
        let first = RegionalStore::open(&path, vec![10000002]);
        first.ready().await.unwrap();
        first.want(10000002, 34);
        assert_eq!(first.queue_len(), 1);
        first.pop_wanted();
        sqlx::query(
            "INSERT INTO market_gap_attempt (region_id, type_id, at) VALUES (10000002, 34, ?)",
        )
        .bind(now_secs())
        .execute(&first.pool)
        .await
        .unwrap();
        first.pool.close().await;
        // 重启：库读完之前不排队，读完之后 24 小时内问过的也不排
        let second = RegionalStore::open(&path, vec![10000002]);
        second.want(10000002, 34);
        assert_eq!(second.queue_len(), 0);
        second.ready().await.unwrap();
        second.want(10000002, 34);
        assert_eq!(second.queue_len(), 0);
        second.want(10000002, 35);
        assert_eq!(second.queue_len(), 1);
        second.pool.close().await;
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn formats_utc_days() {
        assert_eq!(day_string(0), "1970-01-01");
        assert_eq!(day_string(1_797_306_135), "2026-12-15");
        assert_eq!(day_string(1_797_206_399), "2026-12-13");
        assert_eq!(day_string(1_797_206_400), "2026-12-14");
    }

    #[test]
    fn imports_the_last_three_complete_days_not_today() {
        let totals = totals(&[
            ("2026-12-09", 51_000),
            ("2026-12-10", 52_000),
            ("2026-12-11", 50_000),
            ("2026-12-12", 51_500),
            ("2026-12-13", 51_800),
            // 当天：不算
            ("2026-12-14", 51_900),
        ]);
        assert_eq!(
            importable_days(&totals, "2026-12-14"),
            ["2026-12-13", "2026-12-12", "2026-12-11"]
        );
    }

    #[test]
    fn a_day_that_is_still_being_built_is_skipped() {
        // EVE Ref 每天上午才出前一天的归档，出之前昨天只有零星几行
        let totals = totals(&[
            ("2026-12-11", 50_000),
            ("2026-12-12", 51_500),
            ("2026-12-13", 51_800),
            ("2026-12-14", 102),
        ]);
        assert_eq!(
            importable_days(&totals, "2026-12-15"),
            ["2026-12-13", "2026-12-12", "2026-12-11"]
        );
    }

    #[test]
    fn columns_are_found_by_header_name_and_other_regions_are_dropped() {
        let csv = "volume,region_id,type_id,date,average\n10,10000002,34,2026-12-13,5.5\n20,10000001,34,2026-12-13,9\nbad,row\n";
        let rows = parse_day_csv(csv.as_bytes(), &[10_000_002]).unwrap();
        assert_eq!(
            rows,
            [DayRow {
                region_id: 10_000_002,
                type_id: 34,
                date: "2026-12-13".to_owned(),
                average: 5.5,
                volume: 10
            }]
        );
        assert!(parse_day_csv("a,b\n1,2\n".as_bytes(), &[1]).is_err());
    }

    fn row(date: &str, average: f64) -> DayRow {
        DayRow {
            region_id: 10_000_002,
            type_id: 34,
            date: date.to_owned(),
            average,
            volume: 1,
        }
    }

    #[tokio::test]
    async fn the_newest_day_wins_and_everef_beats_esi_on_the_same_day() {
        let store = RegionalStore::in_memory(vec![10_000_002]);
        store
            .apply(&[row("2026-12-12", 1.0)], SOURCE_ESI)
            .await
            .unwrap();
        store
            .apply(&[row("2026-12-13", 2.0)], SOURCE_EVEREF)
            .await
            .unwrap();
        // 更旧的日子不覆盖
        store
            .apply(&[row("2026-12-11", 9.0)], SOURCE_EVEREF)
            .await
            .unwrap();
        assert_eq!(store.get(10_000_002, 34).unwrap().average, 2.0);
        // 同一天：ESI 补的不覆盖 EVE Ref 的
        store
            .apply(&[row("2026-12-13", 3.0)], SOURCE_ESI)
            .await
            .unwrap();
        assert_eq!(store.get(10_000_002, 34).unwrap().average, 2.0);
        // 同一天：EVE Ref 的覆盖 ESI 补的
        let other = RegionalStore::in_memory(vec![10_000_002]);
        other
            .apply(&[row("2026-12-13", 3.0)], SOURCE_ESI)
            .await
            .unwrap();
        other
            .apply(&[row("2026-12-13", 4.0)], SOURCE_EVEREF)
            .await
            .unwrap();
        assert_eq!(other.get(10_000_002, 34).unwrap().average, 4.0);
        // 不镜像的星域不收
        let mut foreign = row("2026-12-13", 1.0);
        foreign.region_id = 10_000_001;
        assert_eq!(store.apply(&[foreign], SOURCE_EVEREF).await.unwrap(), 0);
    }
}
