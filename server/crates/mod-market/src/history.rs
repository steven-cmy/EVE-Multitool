//! 星域均价存储（SQLite）与 EVE Ref 每日成交历史 CSV 解析。
//!
//! 数据来源：EVE Ref 的 Market History 每日数据集（<https://data.everef.net/market-history/>，
//! 文档 <https://docs.everef.net/datasets/market-history.html>）。每个「星域 + 物品」只保留
//! 最近一个有数据的完整交易日（严格早于 UTC 当天），重启后不丢。

use std::collections::{HashMap, HashSet};
use std::io::BufRead;
use std::path::Path;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::{QueryBuilder, Row, Sqlite, SqlitePool};
use tokio::sync::OnceCell;

use crate::model::RegionalAverage;
use crate::store::millis;

const SCHEMA: &[&str] = &[
    "CREATE TABLE IF NOT EXISTS regional_average (
        region INTEGER NOT NULL,
        type_id INTEGER NOT NULL,
        date TEXT NOT NULL,
        average REAL NOT NULL,
        volume INTEGER NOT NULL,
        source TEXT NOT NULL,
        fetched_at INTEGER NOT NULL,
        PRIMARY KEY (region, type_id)
    )",
    "CREATE TABLE IF NOT EXISTS history_import_days (
        day TEXT PRIMARY KEY,
        records INTEGER NOT NULL,
        imported_at INTEGER NOT NULL
    )",
    "CREATE TABLE IF NOT EXISTS esi_backfill_attempts (
        region INTEGER NOT NULL,
        type_id INTEGER NOT NULL,
        attempted_at INTEGER NOT NULL,
        PRIMARY KEY (region, type_id)
    )",
];

#[derive(Debug, Clone, PartialEq)]
pub struct RegionalAverageRow {
    pub region_id: u32,
    pub type_id: u32,
    pub date: String,
    pub average: f64,
    pub volume: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegionCoverage {
    pub region: u32,
    pub types: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportStatus {
    pub last_day: Option<String>,
    pub last_imported_at: Option<i64>,
}

pub struct MarketHistoryStore {
    pool: SqlitePool,
    schema: OnceCell<()>,
}

impl MarketHistoryStore {
    pub fn open(data_dir: &str) -> Self {
        let _ = std::fs::create_dir_all(data_dir);
        let options = SqliteConnectOptions::new()
            .filename(Path::new(data_dir).join("market-history.db"))
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Normal)
            .busy_timeout(Duration::from_secs(30));
        Self::from_options(options, 4)
    }

    pub fn in_memory() -> Self {
        let options = "sqlite::memory:".parse().expect("valid sqlite url");
        let options: SqliteConnectOptions = options;
        Self::from_options(options, 1)
    }

    fn from_options(options: SqliteConnectOptions, connections: u32) -> Self {
        let pool = SqlitePoolOptions::new()
            .max_connections(connections)
            .connect_lazy_with(options);
        Self {
            pool,
            schema: OnceCell::new(),
        }
    }

    async fn ready(&self) -> Result<(), sqlx::Error> {
        self.schema
            .get_or_try_init(|| async {
                for statement in SCHEMA {
                    sqlx::query(*statement).execute(&self.pool).await?;
                }
                Ok(())
            })
            .await
            .map(|_| ())
    }

    pub async fn upsert_rows(
        &self,
        rows: &[RegionalAverageRow],
        source: &str,
        fetched_at: i64,
    ) -> Result<(), sqlx::Error> {
        if rows.is_empty() {
            return Ok(());
        }
        self.ready().await?;
        let mut tx = self.pool.begin().await?;
        for row in rows {
            // 只更新更新日期的行；同一天 EVE Ref 可以覆盖 ESI 的补缺值，ESI 不覆盖 EVE Ref
            sqlx::query(
                "INSERT INTO regional_average (region, type_id, date, average, volume, source, fetched_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT(region, type_id) DO UPDATE SET
                   date = excluded.date,
                   average = excluded.average,
                   volume = excluded.volume,
                   source = excluded.source,
                   fetched_at = excluded.fetched_at
                 WHERE excluded.date > regional_average.date
                    OR (excluded.date = regional_average.date
                        AND (excluded.source = 'everef' OR regional_average.source = 'esi'))",
            )
            .bind(i64::from(row.region_id))
            .bind(i64::from(row.type_id))
            .bind(&row.date)
            .bind(row.average)
            .bind(row.volume)
            .bind(source)
            .bind(fetched_at)
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await
    }

    pub async fn record_day(&self, day: &str, records: i64) -> Result<(), sqlx::Error> {
        self.ready().await?;
        sqlx::query(
            "INSERT INTO history_import_days (day, records, imported_at) VALUES (?, ?, ?)
             ON CONFLICT(day) DO UPDATE SET records = excluded.records, imported_at = excluded.imported_at",
        )
        .bind(day)
        .bind(records)
        .bind(millis(SystemTime::now()))
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn day_records(&self) -> Result<HashMap<String, i64>, sqlx::Error> {
        self.ready().await?;
        let rows = sqlx::query("SELECT day, records FROM history_import_days")
            .fetch_all(&self.pool)
            .await?;
        Ok(rows
            .into_iter()
            .map(|row| (row.get::<String, _>(0), row.get::<i64, _>(1)))
            .collect())
    }

    /// 批量查询星域均价；只取完整交易日（严格早于 `today`）。
    pub async fn lookup_many(
        &self,
        region: u32,
        type_ids: &[u32],
        today: &str,
    ) -> Result<HashMap<u32, RegionalAverage>, sqlx::Error> {
        self.ready().await?;
        let mut result = HashMap::new();
        let unique: HashSet<u32> = type_ids.iter().copied().collect();
        let ids: Vec<u32> = unique.into_iter().collect();
        for chunk in ids.chunks(800) {
            let mut builder: QueryBuilder<Sqlite> = QueryBuilder::new(
                "SELECT type_id, average, volume, date FROM regional_average WHERE region = ",
            );
            builder
                .push_bind(i64::from(region))
                .push(" AND date < ")
                .push_bind(today)
                .push(" AND type_id IN (");
            {
                let mut separated = builder.separated(", ");
                for id in chunk {
                    separated.push_bind(i64::from(*id));
                }
            }
            builder.push(")");
            let rows: Vec<(i64, f64, i64, String)> =
                builder.build_query_as().fetch_all(&self.pool).await?;
            for (type_id, average, volume, date) in rows {
                let type_id = u32::try_from(type_id).unwrap_or(0);
                result.insert(
                    type_id,
                    RegionalAverage {
                        average,
                        volume,
                        date,
                    },
                );
            }
        }
        Ok(result)
    }

    pub async fn coverage(
        &self,
        regions: &[u32],
        today: &str,
    ) -> Result<Vec<RegionCoverage>, sqlx::Error> {
        self.ready().await?;
        let mut out = Vec::with_capacity(regions.len());
        for region in regions {
            let count: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM regional_average WHERE region = ? AND date < ?",
            )
            .bind(i64::from(*region))
            .bind(today)
            .fetch_one(&self.pool)
            .await?;
            out.push(RegionCoverage {
                region: *region,
                types: count,
            });
        }
        Ok(out)
    }

    pub async fn import_status(&self) -> Result<ImportStatus, sqlx::Error> {
        self.ready().await?;
        let row = sqlx::query(
            "SELECT day, imported_at FROM history_import_days ORDER BY imported_at DESC LIMIT 1",
        )
        .fetch_optional(&self.pool)
        .await?;
        Ok(match row {
            Some(row) => ImportStatus {
                last_day: row.get(0),
                last_imported_at: row.get(1),
            },
            None => ImportStatus {
                last_day: None,
                last_imported_at: None,
            },
        })
    }

    pub async fn esi_attempt_allowed(
        &self,
        region: u32,
        type_id: u32,
        now_ms: i64,
    ) -> Result<bool, sqlx::Error> {
        self.ready().await?;
        let last: Option<i64> = sqlx::query_scalar(
            "SELECT attempted_at FROM esi_backfill_attempts WHERE region = ? AND type_id = ?",
        )
        .bind(i64::from(region))
        .bind(i64::from(type_id))
        .fetch_optional(&self.pool)
        .await?;
        Ok(last.is_none_or(|at| now_ms.saturating_sub(at) >= 86_400_000))
    }

    pub async fn record_esi_attempt(
        &self,
        region: u32,
        type_id: u32,
        attempted_at: i64,
    ) -> Result<(), sqlx::Error> {
        self.ready().await?;
        sqlx::query(
            "INSERT INTO esi_backfill_attempts (region, type_id, attempted_at) VALUES (?, ?, ?)
             ON CONFLICT(region, type_id) DO UPDATE SET attempted_at = excluded.attempted_at",
        )
        .bind(i64::from(region))
        .bind(i64::from(type_id))
        .bind(attempted_at)
        .execute(&self.pool)
        .await?;
        Ok(())
    }
}

/// UTC 当天日期 `YYYY-MM-DD`（不依赖 chrono）。
pub fn today_utc() -> String {
    let days = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |duration| {
            i64::try_from(duration.as_secs() / 86_400).unwrap_or(0)
        });
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    format!("{year:04}-{m:02}-{d:02}")
}

/// 解析 EVE Ref 的 Market History CSV 流，按批回调；只保留镜像星域和完整交易日（date < today）。
/// 返回实际送出的行数。
pub fn parse_history_csv<R, F>(
    reader: R,
    allowed_regions: &[u32],
    today: &str,
    mut on_batch: F,
) -> Result<u64, String>
where
    R: BufRead,
    F: FnMut(Vec<RegionalAverageRow>) -> Result<(), String>,
{
    let allowed: HashSet<u32> = allowed_regions.iter().copied().collect();
    let mut lines = reader.lines();
    let header = lines
        .next()
        .ok_or_else(|| "empty market history csv".to_owned())?
        .map_err(|error| error.to_string())?;
    let header = header.trim_start_matches('\u{feff}');
    let columns: Vec<String> = header
        .split(',')
        .map(|column| column.trim().to_ascii_lowercase())
        .collect();
    let index = |name: &str| {
        columns
            .iter()
            .position(|column| column == name)
            .ok_or_else(|| format!("missing column {name}"))
    };
    let average_i = index("average")?;
    let date_i = index("date")?;
    let volume_i = index("volume")?;
    let region_i = index("region_id")?;
    let type_i = index("type_id")?;

    let mut batch = Vec::with_capacity(500);
    let mut total = 0_u64;
    for line in lines {
        let line = line.map_err(|error| error.to_string())?;
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let fields: Vec<&str> = line.split(',').collect();
        let max_index = average_i
            .max(date_i)
            .max(volume_i)
            .max(region_i)
            .max(type_i);
        if fields.len() <= max_index {
            continue;
        }
        let date = fields[date_i].trim();
        if date >= today {
            continue;
        }
        let region_id: u32 = match fields[region_i].trim().parse() {
            Ok(value) => value,
            Err(_) => continue,
        };
        if !allowed.contains(&region_id) {
            continue;
        }
        let type_id: u32 = match fields[type_i].trim().parse() {
            Ok(value) => value,
            Err(_) => continue,
        };
        let average: f64 = match fields[average_i].trim().parse() {
            Ok(value) => value,
            Err(_) => continue,
        };
        let volume: i64 = match fields[volume_i].trim().parse() {
            Ok(value) => value,
            Err(_) => continue,
        };
        batch.push(RegionalAverageRow {
            region_id,
            type_id,
            date: date.to_owned(),
            average,
            volume,
        });
        total += 1;
        if batch.len() >= 500 {
            on_batch(std::mem::take(&mut batch))?;
        }
    }
    if !batch.is_empty() {
        on_batch(batch)?;
    }
    Ok(total)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn keeps_latest_complete_day_and_mirrored_regions() {
        let store = MarketHistoryStore::in_memory();
        let csv = include_str!("../../../../fixtures/market-history/everef-sample.csv");
        let mut rows = Vec::new();
        parse_history_csv(csv.as_bytes(), &[10_000_002], "2026-12-15", |batch| {
            rows.extend(batch);
            Ok(())
        })
        .unwrap();
        assert!(!rows.is_empty());
        assert!(rows.iter().all(|row| row.region_id == 10_000_002));
        assert!(rows.iter().all(|row| row.date == "2026-12-13"));
        store
            .upsert_rows(&rows, "everef", millis(SystemTime::now()))
            .await
            .unwrap();
        let found = store
            .lookup_many(10_000_002, &[34, 35, 999_999_999], "2026-12-15")
            .await
            .unwrap();
        assert!(found.contains_key(&34));
        assert!(!found.contains_key(&999_999_999));
        assert_eq!(found.get(&34).unwrap().date, "2026-12-13");
    }

    #[tokio::test]
    async fn does_not_take_today_or_older_dates_over_newer() {
        let store = MarketHistoryStore::in_memory();
        let newer = RegionalAverageRow {
            region_id: 10_000_002,
            type_id: 34,
            date: "2026-12-14".to_owned(),
            average: 5.0,
            volume: 100,
        };
        let older = RegionalAverageRow {
            region_id: 10_000_002,
            type_id: 34,
            date: "2026-12-13".to_owned(),
            average: 4.0,
            volume: 90,
        };
        store
            .upsert_rows(&[older.clone(), newer.clone()], "everef", 1)
            .await
            .unwrap();
        let found = store
            .lookup_many(10_000_002, &[34], "2026-12-15")
            .await
            .unwrap();
        assert_eq!(found[&34].date, "2026-12-14");
        assert_eq!(found[&34].average, 5.0);
        // 更旧日期不会覆盖较新日期
        store.upsert_rows(&[older], "everef", 2).await.unwrap();
        let found = store
            .lookup_many(10_000_002, &[34], "2026-12-15")
            .await
            .unwrap();
        assert_eq!(found[&34].date, "2026-12-14");
        // 只有当天一行时，查询也不返回当天
        let today_only = MarketHistoryStore::in_memory();
        today_only
            .upsert_rows(
                &[RegionalAverageRow {
                    region_id: 10_000_002,
                    type_id: 34,
                    date: "2026-12-15".to_owned(),
                    average: 9.0,
                    volume: 10,
                }],
                "everef",
                3,
            )
            .await
            .unwrap();
        let same_day = today_only
            .lookup_many(10_000_002, &[34], "2026-12-15")
            .await
            .unwrap();
        assert!(!same_day.contains_key(&34));
    }
}
