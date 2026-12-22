//! 全宇宙历史走势：把 EVE Ref 每日市场历史归档里所有星域的成交按天、按物品合并成一行。
//!
//! ESI 的历史只按星域提供，没有全宇宙汇总。归档本来就包含所有星域（来源和下载规则见 `regional`），
//! 所以这里不增加 ESI 请求。合并口径：成交量和订单数相加，最高取最大、最低取最小，均价按成交量加权。
//!
//! 最近几天由每小时的核对顺带写入（同一个文件只下载一次）；更早的日子由 `backfill` 从新到旧一天一天补，
//! 串行、文件之间留间隔。一天的数据和它的记录数在同一个事务里写入，所以中断后从没写完的那天接着来；
//! 归档被原地补全时按天整体替换，不会重复累加。
//!
//! 单独放在 `market-universe-history.db`：全部可以从归档重建，不需要备份。

use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::{BufReader, Read};
use std::path::Path;
use std::str::FromStr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{PoisonError, RwLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::{Row, SqlitePool};
use tokio::sync::OnceCell;
use tracing::{info, warn};
use utoipa::ToSchema;

use crate::model::HistoryEntry;
use crate::regional::{day_string, fetch_day, importable_days, now_secs, EverefClient};

/// 保留最近这么多天
pub const WINDOW_DAYS: i64 = 366;
/// 回填时两个文件之间的间隔
pub const BACKFILL_PAUSE: Duration = Duration::from_secs(10);
/// 连续这么多天下载失败就停下，等下一次整点核对再继续
const MAX_FAILURES: u32 = 3;
/// 最新一天的记录数低于前 7 天最大值的这个比例时先不显示：归档还在补，合并出来的成交量会偏低
const SETTLED_RATIO: f64 = 0.8;

const SCHEMA: &[&str] = &[
    // 主键以月份开头：写入一天只碰当月的页，读一个物品一年只要十几次定位
    "CREATE TABLE IF NOT EXISTS market_universe_history (
        month INTEGER NOT NULL,
        type_id INTEGER NOT NULL,
        day INTEGER NOT NULL,
        average REAL NOT NULL,
        highest REAL NOT NULL,
        lowest REAL NOT NULL,
        volume INTEGER NOT NULL,
        order_count INTEGER NOT NULL,
        PRIMARY KEY (month, type_id, day)
    ) WITHOUT ROWID",
    // 已写入的日子和当时 totals.json 里的记录数；不同就整天重来
    "CREATE TABLE IF NOT EXISTS market_universe_days (
        month INTEGER NOT NULL,
        day INTEGER NOT NULL,
        total INTEGER NOT NULL,
        at INTEGER NOT NULL,
        PRIMARY KEY (month, day)
    ) WITHOUT ROWID",
    // 有一行表示首次回填已经做完
    "CREATE TABLE IF NOT EXISTS market_universe_complete (id INTEGER PRIMARY KEY CHECK (id = 1), at INTEGER NOT NULL)",
];

/// 一个物品一天的全宇宙合并结果。
#[derive(Debug, Clone, PartialEq)]
pub struct UniverseDay {
    pub type_id: u32,
    pub average: f64,
    pub highest: f64,
    pub lowest: f64,
    pub volume: i64,
    pub order_count: i64,
}

/// 一个物品的全宇宙历史走势和已覆盖的日期。
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UniverseHistory {
    pub type_id: u32,
    /// 首次回填是否完成；没完成时只覆盖最近的一段
    pub complete: bool,
    /// 已覆盖的最早 / 最新一天（UTC，`YYYY-MM-DD`）；一天都没有时为 null
    pub from: Option<String>,
    pub to: Option<String>,
    /// 已覆盖的天数
    pub days: usize,
    /// 按日期升序；没有成交的日子没有记录
    pub entries: Vec<HistoryEntry>,
}

/// `YYYY-MM-DD` 拆成（年月，日）。
fn day_key(day: &str) -> Option<(i64, i64)> {
    let mut parts = day.split('-').map(str::parse::<i64>);
    match (parts.next(), parts.next(), parts.next(), parts.next()) {
        (Some(Ok(year)), Some(Ok(month)), Some(Ok(date)), None) => Some((year * 100 + month, date)),
        _ => None,
    }
}

fn day_from_key(month: i64, day: i64) -> String {
    format!("{:04}-{:02}-{day:02}", month / 100, month % 100)
}

#[derive(Debug, Deserialize)]
struct ArchiveRow {
    date: String,
    average: f64,
    highest: f64,
    lowest: f64,
    volume: i64,
    order_count: i64,
    type_id: u32,
}

const COLUMNS: [&str; 7] = [
    "date",
    "average",
    "highest",
    "lowest",
    "volume",
    "order_count",
    "type_id",
];

/// 把一天的 CSV（已解压）按物品合并所有星域；按表头取列，格式不对的行和别的日子的行跳过。
pub fn aggregate_day_csv<R: Read>(reader: R, day: &str) -> Result<Vec<UniverseDay>, String> {
    let mut reader = csv::Reader::from_reader(reader);
    let headers = reader.headers().map_err(|error| error.to_string())?.clone();
    for name in COLUMNS {
        if !headers.iter().any(|header| header == name) {
            return Err(format!("missing column {name}"));
        }
    }
    let mut types: BTreeMap<u32, UniverseDay> = BTreeMap::new();
    let mut record = csv::StringRecord::new();
    loop {
        match reader.read_record(&mut record) {
            Ok(true) => {}
            Ok(false) => break,
            // 压缩包损坏或读到一半断了：整天作废；只是某一行列数不对就跳过那一行
            Err(error) if error.is_io_error() => return Err(error.to_string()),
            Err(_) => continue,
        }
        let Ok(row) = record.deserialize::<ArchiveRow>(Some(&headers)) else {
            continue;
        };
        if row.date != day || row.volume <= 0 || !row.average.is_finite() {
            continue;
        }
        #[allow(clippy::cast_precision_loss)]
        let turnover = row.average * row.volume as f64;
        // 合并过程中 average 暂存成交额，最后再除以总量
        types
            .entry(row.type_id)
            .and_modify(|sum| {
                sum.average += turnover;
                sum.highest = sum.highest.max(row.highest);
                sum.lowest = sum.lowest.min(row.lowest);
                sum.volume = sum.volume.saturating_add(row.volume);
                sum.order_count = sum.order_count.saturating_add(row.order_count);
            })
            .or_insert(UniverseDay {
                type_id: row.type_id,
                average: turnover,
                highest: row.highest,
                lowest: row.lowest,
                volume: row.volume,
                order_count: row.order_count,
            });
    }
    if types.is_empty() {
        return Err("no usable rows".to_owned());
    }
    Ok(types
        .into_values()
        .map(|mut sum| {
            #[allow(clippy::cast_precision_loss)]
            let average = sum.average / sum.volume as f64;
            // ISK 只有两位小数
            sum.average = (average * 100.0).round() / 100.0;
            sum
        })
        .collect())
}

/// 解开 `.csv.bz2` 并合并。
pub fn aggregate_day_archive(path: &Path, day: &str) -> Result<Vec<UniverseDay>, String> {
    let file = std::fs::File::open(path).map_err(|error| error.to_string())?;
    aggregate_day_csv(bzip2::read::BzDecoder::new(BufReader::new(file)), day)
}

pub struct UniverseHistoryStore {
    pool: SqlitePool,
    schema: OnceCell<()>,
    /// 已写入的日子 -> 当时的记录数
    covered: RwLock<BTreeMap<String, i64>>,
    complete: AtomicBool,
}

impl UniverseHistoryStore {
    /// 数据目录下的 `market-universe-history.db`；连接是惰性的，表在第一次使用时建立。
    pub fn open(data_dir: &str) -> Self {
        let _ = std::fs::create_dir_all(data_dir);
        let options = SqliteConnectOptions::new()
            .filename(Path::new(data_dir).join("market-universe-history.db"))
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Normal)
            .busy_timeout(Duration::from_secs(30));
        Self::from_options(options, 2)
    }

    /// 内存库（测试用，单连接）。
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
            covered: RwLock::new(BTreeMap::new()),
            complete: AtomicBool::new(false),
        }
    }

    /// 建表并读出已覆盖的日子（只做一次）。
    pub async fn ready(&self) -> Result<(), sqlx::Error> {
        self.schema
            .get_or_try_init(|| async {
                for statement in SCHEMA {
                    sqlx::query(*statement).execute(&self.pool).await?;
                }
                let days: BTreeMap<String, i64> =
                    sqlx::query("SELECT month, day, total FROM market_universe_days")
                        .fetch_all(&self.pool)
                        .await?
                        .into_iter()
                        .map(|row| {
                            (
                                day_from_key(row.get("month"), row.get("day")),
                                row.get("total"),
                            )
                        })
                        .collect();
                *self.covered.write().unwrap_or_else(PoisonError::into_inner) = days;
                let complete = sqlx::query("SELECT at FROM market_universe_complete")
                    .fetch_optional(&self.pool)
                    .await?
                    .is_some();
                self.complete.store(complete, Ordering::Relaxed);
                Ok::<(), sqlx::Error>(())
            })
            .await?;
        Ok(())
    }

    /// 某一天写入时的记录数；没写过时为 `None`。
    pub fn total_of(&self, day: &str) -> Option<i64> {
        self.covered
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .get(day)
            .copied()
    }

    pub fn is_complete(&self) -> bool {
        self.complete.load(Ordering::Relaxed)
    }

    /// 写入一天，整天替换。
    pub async fn replace_day(
        &self,
        day: &str,
        total: i64,
        rows: &[UniverseDay],
    ) -> Result<(), sqlx::Error> {
        self.ready().await?;
        let Some((month, date)) = day_key(day) else {
            return Ok(());
        };
        let mut tx = self.pool.begin().await?;
        // 没写过的日子一定没有行（同一个事务写入），不用扫一遍当月去删
        if self.total_of(day).is_some() {
            sqlx::query("DELETE FROM market_universe_history WHERE month = ? AND day = ?")
                .bind(month)
                .bind(date)
                .execute(&mut *tx)
                .await?;
        }
        for row in rows {
            sqlx::query(
                "INSERT INTO market_universe_history (month, type_id, day, average, highest, lowest, volume, order_count)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(month)
            .bind(i64::from(row.type_id))
            .bind(date)
            .bind(row.average)
            .bind(row.highest)
            .bind(row.lowest)
            .bind(row.volume)
            .bind(row.order_count)
            .execute(&mut *tx)
            .await?;
        }
        sqlx::query(
            "INSERT INTO market_universe_days (month, day, total, at) VALUES (?, ?, ?, ?)
             ON CONFLICT (month, day) DO UPDATE SET total = excluded.total, at = excluded.at",
        )
        .bind(month)
        .bind(date)
        .bind(total)
        .bind(now_secs())
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        self.covered
            .write()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(day.to_owned(), total);
        Ok(())
    }

    async fn mark_complete(&self) -> Result<(), sqlx::Error> {
        sqlx::query("INSERT OR IGNORE INTO market_universe_complete (id, at) VALUES (1, ?)")
            .bind(now_secs())
            .execute(&self.pool)
            .await?;
        self.complete.store(true, Ordering::Relaxed);
        Ok(())
    }

    /// 删掉比 `oldest` 更早的日子。
    async fn prune(&self, oldest: &str) -> Result<(), sqlx::Error> {
        let expired: Vec<String> = self
            .covered
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .range(..oldest.to_owned())
            .map(|(day, _)| day.clone())
            .collect();
        let Some((month, date)) = day_key(oldest).filter(|_| !expired.is_empty()) else {
            return Ok(());
        };
        let mut tx = self.pool.begin().await?;
        for statement in [
            "DELETE FROM market_universe_history WHERE month < ?1 OR (month = ?1 AND day < ?2)",
            "DELETE FROM market_universe_days WHERE month < ?1 OR (month = ?1 AND day < ?2)",
        ] {
            sqlx::query(statement)
                .bind(month)
                .bind(date)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        let mut covered = self.covered.write().unwrap_or_else(PoisonError::into_inner);
        for day in expired {
            covered.remove(&day);
        }
        Ok(())
    }

    /// 能显示的日子：最早、最新、天数。最新一天的归档还没补全时不算。
    fn coverage(&self) -> Option<(String, String, usize)> {
        let covered = self.covered.read().unwrap_or_else(PoisonError::into_inner);
        let (_, newest) = covered.last_key_value()?;
        let reference = covered
            .values()
            .rev()
            .skip(1)
            .take(7)
            .max()
            .copied()
            .unwrap_or(0);
        #[allow(clippy::cast_precision_loss)]
        let settled = *newest as f64 >= reference as f64 * SETTLED_RATIO;
        let hidden = usize::from(!settled);
        let first = covered.keys().next()?.clone();
        let last = covered.keys().rev().nth(hidden)?.clone();
        Some((first, last, covered.len() - hidden))
    }

    /// 一个物品的全宇宙历史，只读库，不发请求。
    pub async fn history(&self, type_id: u32) -> Result<UniverseHistory, sqlx::Error> {
        self.ready().await?;
        let complete = self.is_complete();
        let Some((from, to, days)) = self.coverage() else {
            return Ok(UniverseHistory {
                type_id,
                complete,
                from: None,
                to: None,
                days: 0,
                entries: Vec::new(),
            });
        };
        let entries = sqlx::query(
            "SELECT month, day, average, highest, lowest, volume, order_count
             FROM market_universe_history
             WHERE type_id = ? AND month IN (SELECT DISTINCT month FROM market_universe_days)
             ORDER BY month, day",
        )
        .bind(i64::from(type_id))
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        .map(|row| HistoryEntry {
            date: day_from_key(row.get("month"), row.get("day")),
            average: row.get("average"),
            highest: row.get("highest"),
            lowest: row.get("lowest"),
            volume: row.get("volume"),
            order_count: row.get("order_count"),
        })
        .filter(|entry| entry.date <= to)
        .collect();
        Ok(UniverseHistory {
            type_id,
            complete,
            from: Some(from),
            to: Some(to),
            days,
            entries,
        })
    }

    /// `/admin` 里的状态。
    pub fn status(&self) -> serde_json::Value {
        let coverage = self.coverage();
        serde_json::json!({
            "complete": self.is_complete(),
            "days": coverage.as_ref().map_or(0, |(_, _, days)| *days),
            "from": coverage.as_ref().map(|(from, _, _)| from),
            "to": coverage.as_ref().map(|(_, to, _)| to),
        })
    }
}

/// 还要补的日子：窗口内、比每小时核对的那几天更早、没写过或记录数变了的。
/// 没写过的在前，各自从新到旧。
fn pending_days(
    store: &UniverseHistoryStore,
    totals: &HashMap<String, i64>,
    now: i64,
    skipped: &HashSet<String>,
) -> Vec<String> {
    let oldest = day_string(now - WINDOW_DAYS * 86_400);
    // 最近几天（包括还没出完的）归每小时的核对管
    let Some(recent) = importable_days(totals, &day_string(now)).pop() else {
        return Vec::new();
    };
    let mut days: Vec<(bool, &String)> = totals
        .iter()
        .filter(|(day, total)| {
            day.len() == 10
                && **total > 0
                && **day >= oldest
                && **day < recent
                && !skipped.contains(*day)
        })
        .filter_map(|(day, total)| match store.total_of(day) {
            None => Some((true, day)),
            Some(old) if old != *total => Some((false, day)),
            Some(_) => None,
        })
        .collect();
    days.sort_unstable();
    days.into_iter().rev().map(|(_, day)| day.clone()).collect()
}

/// 补更早的日子，做到没有可补的、连续失败或到了 `until`（该做下一次整点核对）为止。返回写入的天数。
/// `skipped` 记下本次运行里拿不到或解不开的日子，不再反复下载，也不挡住“回填完成”。
pub async fn backfill(
    store: &UniverseHistoryStore,
    client: &EverefClient,
    totals: &HashMap<String, i64>,
    now: i64,
    pause: Duration,
    until: Instant,
    skipped: &mut HashSet<String>,
) -> Result<usize, String> {
    store.ready().await.map_err(|error| error.to_string())?;
    store
        .prune(&day_string(now - WINDOW_DAYS * 86_400))
        .await
        .map_err(|error| error.to_string())?;
    let mut written = 0;
    let mut failures = 0;
    for day in pending_days(store, totals, now, skipped) {
        tokio::time::sleep(pause).await;
        if Instant::now() >= until {
            break;
        }
        let parse_day = day.clone();
        let fetched = fetch_day(client, &day, move |path| {
            aggregate_day_archive(path, &parse_day)
        })
        .await;
        match fetched {
            Ok((_, Ok(rows))) => {
                store
                    .replace_day(&day, totals[&day], &rows)
                    .await
                    .map_err(|error| error.to_string())?;
                written += 1;
                failures = 0;
            }
            Ok((_, Err(error))) => {
                warn!(%day, %error, "market history archive is not readable, skipping the day");
                skipped.insert(day);
            }
            Err(error) if error == "status 404 Not Found" => {
                warn!(%day, "market history archive is missing, skipping the day");
                skipped.insert(day);
            }
            Err(error) => {
                failures += 1;
                warn!(%day, %error, "market history backfill download failed");
                if failures >= MAX_FAILURES {
                    break;
                }
            }
        }
    }
    let nothing_missing = store.coverage().is_some()
        && pending_days(store, totals, now, skipped)
            .iter()
            .all(|day| store.total_of(day).is_some());
    if nothing_missing && !store.is_complete() {
        store
            .mark_complete()
            .await
            .map_err(|error| error.to_string())?;
        info!("universe market history backfill finished");
    }
    Ok(written)
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEADER: &str =
        "average,date,highest,lowest,order_count,volume,http_last_modified,region_id,type_id\n";

    fn day(type_id: u32, average: f64) -> UniverseDay {
        UniverseDay {
            type_id,
            average,
            highest: average,
            lowest: average,
            volume: 1,
            order_count: 1,
        }
    }

    #[test]
    fn all_regions_are_merged_with_a_volume_weighted_average() {
        let csv = format!(
            "{HEADER}4.0,2026-12-20,5.0,3.5,10,300,x,10000002,34\n\
             8.0,2026-12-20,900.0,0.01,2,100,x,10000001,34\n\
             7.0,2026-12-20,7.0,7.0,1,0,x,10000003,34\n\
             1.0,2026-12-19,1.0,1.0,1,1000,x,10000002,34\n\
             bad,row\n\
             2.0,2026-12-20,2.0,2.0,1,5,x,10000001,35\n"
        );
        let rows = aggregate_day_csv(csv.as_bytes(), "2026-12-20").unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(
            rows[0],
            UniverseDay {
                type_id: 34,
                average: 5.0,
                highest: 900.0,
                lowest: 0.01,
                volume: 400,
                order_count: 12,
            }
        );
        assert_eq!(rows[1].average, 2.0);
        assert!(aggregate_day_csv("a,b\n1,2\n".as_bytes(), "2026-12-20").is_err());
        assert!(aggregate_day_csv(HEADER.as_bytes(), "2026-12-20").is_err());
    }

    #[tokio::test]
    async fn writing_a_day_again_replaces_it_and_the_window_is_pruned() {
        let store = UniverseHistoryStore::in_memory();
        for (date, total, rows) in [
            ("2025-11-30", 100, vec![day(34, 1.0)]),
            ("2026-12-01", 100, vec![day(34, 2.0), day(35, 2.0)]),
            ("2026-12-02", 100, vec![day(34, 3.0)]),
            // 归档补全后重来：物品 35 不在新数据里，也不能留下
            ("2026-12-01", 110, vec![day(34, 4.0)]),
        ] {
            store.replace_day(date, total, &rows).await.unwrap();
        }
        assert_eq!(store.total_of("2026-12-01"), Some(110));
        assert!(store.history(35).await.unwrap().entries.is_empty());
        store.prune("2026-12-01").await.unwrap();
        let history = store.history(34).await.unwrap();
        let points: Vec<(&str, f64)> = history
            .entries
            .iter()
            .map(|entry| (entry.date.as_str(), entry.average))
            .collect();
        assert_eq!(points, [("2026-12-01", 4.0), ("2026-12-02", 3.0)]);
        assert_eq!(history.from.as_deref(), Some("2026-12-01"));
        assert_eq!(history.to.as_deref(), Some("2026-12-02"));
        assert_eq!(history.days, 2);
    }

    #[tokio::test]
    async fn the_newest_day_is_hidden_until_its_archive_fills_up() {
        let store = UniverseHistoryStore::in_memory();
        for (date, total, average) in [("2026-12-20", 53_000, 1.0), ("2026-12-21", 37_000, 2.0)] {
            store
                .replace_day(date, total, &[day(34, average)])
                .await
                .unwrap();
        }
        let partial = store.history(34).await.unwrap();
        assert_eq!(partial.to.as_deref(), Some("2026-12-20"));
        assert_eq!((partial.days, partial.entries.len()), (1, 1));
        store
            .replace_day("2026-12-21", 48_000, &[day(34, 3.0)])
            .await
            .unwrap();
        let full = store.history(34).await.unwrap();
        assert_eq!(full.to.as_deref(), Some("2026-12-21"));
        assert_eq!(full.entries[1].average, 3.0);
    }
}
