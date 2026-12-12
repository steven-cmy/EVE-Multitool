//! SQLite 里的缓存条目。表名带 `sde_` 前缀，模块关掉不影响别的模块。
//!
//! 只存取到了的数据；404 不进库（只在内存里短期记着）。总大小有上限，超了按最久没读的先删。

use std::path::Path;
use std::str::FromStr;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::{Row, SqlitePool};
use tokio::sync::OnceCell;

const SCHEMA: &[&str] = &[
    "CREATE TABLE IF NOT EXISTS sde_entry (
        key TEXT PRIMARY KEY,
        table_version TEXT NOT NULL,
        etag TEXT,
        body BLOB NOT NULL,
        fetched_at INTEGER NOT NULL,
        last_access INTEGER NOT NULL,
        size INTEGER NOT NULL
    )",
    "CREATE INDEX IF NOT EXISTS sde_entry_access ON sde_entry (last_access)",
];

/// 库里条目的总大小上限（字节）；整个 SDE 的记录加起来也远小于这个数。
pub const MAX_TOTAL_BYTES: i64 = 256 * 1024 * 1024;
/// 每写这么多条检查一次总大小。
const EVICT_EVERY: u64 = 100;
/// 读的时候最多这么久才更新一次“最近读取”时间，避免每次读都写库。
const TOUCH_AFTER: i64 = 3600;

#[derive(Debug, Clone)]
pub struct Entry {
    pub table_version: String,
    pub etag: Option<String>,
    pub body: std::sync::Arc<Vec<u8>>,
    pub fetched_at: i64,
}

pub struct SdeStore {
    pool: SqlitePool,
    schema: OnceCell<()>,
    writes: AtomicU64,
    max_bytes: i64,
}

fn now_s() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| {
            i64::try_from(elapsed.as_secs()).unwrap_or(i64::MAX)
        })
}

impl SdeStore {
    /// 连接到数据目录下的 `sde.db`；连接是惰性的，表结构在第一次使用时建立。
    pub fn open(data_dir: &str) -> Self {
        let _ = std::fs::create_dir_all(data_dir);
        let options = SqliteConnectOptions::new()
            .filename(Path::new(data_dir).join("sde.db"))
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Normal)
            .busy_timeout(Duration::from_secs(30));
        Self::from_options(options, 4)
    }

    /// 内存库（测试用）。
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
            writes: AtomicU64::new(0),
            max_bytes: MAX_TOTAL_BYTES,
        }
    }

    #[must_use]
    pub fn with_max_bytes(mut self, max_bytes: i64) -> Self {
        self.max_bytes = max_bytes;
        self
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

    pub async fn get(&self, key: &str) -> Result<Option<Entry>, sqlx::Error> {
        self.ready().await?;
        let row = sqlx::query(
            "SELECT table_version, etag, body, fetched_at, last_access FROM sde_entry WHERE key = ?",
        )
        .bind(key)
        .fetch_optional(&self.pool)
        .await?;
        let Some(row) = row else { return Ok(None) };
        let now = now_s();
        if now - row.get::<i64, _>(4) > TOUCH_AFTER {
            sqlx::query("UPDATE sde_entry SET last_access = ? WHERE key = ?")
                .bind(now)
                .bind(key)
                .execute(&self.pool)
                .await?;
        }
        Ok(Some(Entry {
            table_version: row.get(0),
            etag: row.get(1),
            body: std::sync::Arc::new(row.get(2)),
            fetched_at: row.get(3),
        }))
    }

    pub async fn put(
        &self,
        key: &str,
        table_version: &str,
        etag: Option<&str>,
        body: &[u8],
    ) -> Result<(), sqlx::Error> {
        self.ready().await?;
        let now = now_s();
        sqlx::query(
            "INSERT INTO sde_entry (key, table_version, etag, body, fetched_at, last_access, size)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET table_version = excluded.table_version,
               etag = excluded.etag, body = excluded.body, fetched_at = excluded.fetched_at,
               last_access = excluded.last_access, size = excluded.size",
        )
        .bind(key)
        .bind(table_version)
        .bind(etag)
        .bind(body)
        .bind(now)
        .bind(now)
        .bind(i64::try_from(body.len()).unwrap_or(i64::MAX))
        .execute(&self.pool)
        .await?;
        if self.writes.fetch_add(1, Ordering::Relaxed) % EVICT_EVERY == EVICT_EVERY - 1 {
            self.evict().await?;
        }
        Ok(())
    }

    /// 上游回 304：内容没变，只记下它现在对应的表版本。
    pub async fn revalidate(&self, key: &str, table_version: &str) -> Result<(), sqlx::Error> {
        self.ready().await?;
        let now = now_s();
        sqlx::query(
            "UPDATE sde_entry SET table_version = ?, fetched_at = ?, last_access = ? WHERE key = ?",
        )
        .bind(table_version)
        .bind(now)
        .bind(now)
        .bind(key)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn totals(&self) -> Result<(i64, i64), sqlx::Error> {
        self.ready().await?;
        let row = sqlx::query("SELECT COUNT(*), COALESCE(SUM(size), 0) FROM sde_entry")
            .fetch_one(&self.pool)
            .await?;
        Ok((row.get(0), row.get(1)))
    }

    /// 超过总大小上限时，按最久没读的先删，删到上限的 90%。
    pub async fn evict(&self) -> Result<u64, sqlx::Error> {
        let (_, total) = self.totals().await?;
        if total <= self.max_bytes {
            return Ok(0);
        }
        let target = self.max_bytes / 10 * 9;
        let rows = sqlx::query("SELECT key, size FROM sde_entry ORDER BY last_access ASC")
            .fetch_all(&self.pool)
            .await?;
        let mut remaining = total;
        let mut removed = 0;
        for row in rows {
            if remaining <= target {
                break;
            }
            sqlx::query("DELETE FROM sde_entry WHERE key = ?")
                .bind(row.get::<String, _>(0))
                .execute(&self.pool)
                .await?;
            remaining -= row.get::<i64, _>(1);
            removed += 1;
        }
        Ok(removed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn put_get_and_revalidate() {
        let store = SdeStore::in_memory();
        assert!(store.get("types/1").await.unwrap().is_none());
        store
            .put("types/1", "v1", Some("W/\"a\""), b"{\"typeID\":1}")
            .await
            .unwrap();
        let entry = store.get("types/1").await.unwrap().unwrap();
        assert_eq!(entry.table_version, "v1");
        assert_eq!(entry.etag.as_deref(), Some("W/\"a\""));
        assert_eq!(entry.body.as_slice(), b"{\"typeID\":1}");
        store.revalidate("types/1", "v2").await.unwrap();
        assert_eq!(
            store.get("types/1").await.unwrap().unwrap().table_version,
            "v2"
        );
    }

    #[tokio::test]
    async fn evicts_least_recently_used_over_the_limit() {
        let store = SdeStore::in_memory().with_max_bytes(100);
        for index in 0..10 {
            store
                .put(&format!("k{index}"), "v", None, &[b'x'; 20])
                .await
                .unwrap();
        }
        let removed = store.evict().await.unwrap();
        assert!(removed > 0);
        let (_, total) = store.totals().await.unwrap();
        assert!(total <= 90, "{total}");
    }
}
