//! SQLite 里的分享快照。表名带 `share_` 前缀，模块关掉不影响别的模块。
//!
//! 快照用 zstd 压缩后存。总大小有上限，超了按“最久没被打开”的先删（LRU）；
//! 配置了保存天数时，超过天数的快照读取时当作不存在，并由后台任务清掉。

use std::path::Path;
use std::str::FromStr;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::{Row, SqlitePool};
use tokio::sync::OnceCell;

const SCHEMA: &[&str] = &[
    "CREATE TABLE IF NOT EXISTS share_snapshot (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        last_access INTEGER NOT NULL,
        size INTEGER NOT NULL,
        body BLOB NOT NULL
    )",
    "CREATE INDEX IF NOT EXISTS share_snapshot_access ON share_snapshot (last_access)",
];

/// 读的时候最多这么久才更新一次“最近打开”时间，避免每次读都写库。
const TOUCH_AFTER_S: i64 = 300;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Snapshot {
    pub kind: String,
    pub created_at: i64,
    /// 解压后的 JSON 文本
    pub data: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Totals {
    pub snapshots: i64,
    pub bytes: i64,
}

pub struct ShareStore {
    pool: SqlitePool,
    schema: OnceCell<()>,
    max_bytes: i64,
    ttl_s: Option<i64>,
}

pub fn now_s() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| {
            i64::try_from(elapsed.as_secs()).unwrap_or(i64::MAX)
        })
}

impl ShareStore {
    /// 连接到数据目录下的 `share.db`；连接是惰性的，表结构在第一次使用时建立。
    pub fn open(data_dir: &str, max_mb: u32, ttl_days: Option<u32>) -> Self {
        let _ = std::fs::create_dir_all(data_dir);
        let options = SqliteConnectOptions::new()
            .filename(Path::new(data_dir).join("share.db"))
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Normal)
            .busy_timeout(Duration::from_secs(30));
        Self::from_options(
            options,
            4,
            i64::from(max_mb) * 1024 * 1024,
            ttl_days.map(|days| i64::from(days) * 86_400),
        )
    }

    /// 内存库（测试用）。
    pub fn in_memory(max_bytes: i64, ttl_s: Option<i64>) -> Self {
        let options = SqliteConnectOptions::from_str("sqlite::memory:").expect("valid sqlite url");
        Self::from_options(options, 1, max_bytes, ttl_s)
    }

    fn from_options(
        options: SqliteConnectOptions,
        connections: u32,
        max_bytes: i64,
        ttl_s: Option<i64>,
    ) -> Self {
        Self {
            pool: SqlitePoolOptions::new()
                .max_connections(connections)
                .connect_lazy_with(options),
            schema: OnceCell::new(),
            max_bytes,
            ttl_s,
        }
    }

    pub fn ttl_seconds(&self) -> Option<i64> {
        self.ttl_s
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

    /// 保存一份快照；id 已被占用返回 false（调用方换一个再试）。保存后超出容量就按 LRU 清除。
    pub async fn put(
        &self,
        id: &str,
        kind: &str,
        data: &str,
        now: i64,
    ) -> Result<bool, sqlx::Error> {
        self.ready().await?;
        let body = zstd::encode_all(data.as_bytes(), 3)
            .map_err(|error| sqlx::Error::Io(std::io::Error::other(error)))?;
        let inserted = sqlx::query(
            "INSERT OR IGNORE INTO share_snapshot (id, kind, created_at, last_access, size, body) VALUES (?,?,?,?,?,?)",
        )
        .bind(id)
        .bind(kind)
        .bind(now)
        .bind(now)
        .bind(i64::try_from(body.len()).unwrap_or(i64::MAX))
        .bind(&body)
        .execute(&self.pool)
        .await?
        .rows_affected()
            > 0;
        if inserted {
            self.evict(id).await?;
        }
        Ok(inserted)
    }

    /// 总大小超过上限时，从最久没被打开的开始删，直到回到上限以内；刚存的这一份不删。
    async fn evict(&self, keep: &str) -> Result<(), sqlx::Error> {
        loop {
            let total: i64 = sqlx::query("SELECT COALESCE(SUM(size), 0) FROM share_snapshot")
                .fetch_one(&self.pool)
                .await?
                .get(0);
            if total <= self.max_bytes {
                return Ok(());
            }
            let removed = sqlx::query(
                "DELETE FROM share_snapshot WHERE id = (SELECT id FROM share_snapshot WHERE id != ? ORDER BY last_access ASC, created_at ASC LIMIT 1)",
            )
            .bind(keep)
            .execute(&self.pool)
            .await?
            .rows_affected();
            if removed == 0 {
                return Ok(());
            }
        }
    }

    /// 读一份快照；没有、已过期（配置了保存天数时）都返回 None。读到会刷新“最近打开”时间。
    pub async fn get(&self, id: &str, now: i64) -> Result<Option<Snapshot>, sqlx::Error> {
        self.ready().await?;
        let row = sqlx::query(
            "SELECT kind, created_at, last_access, body FROM share_snapshot WHERE id = ?",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        let Some(row) = row else { return Ok(None) };
        let created_at: i64 = row.get(1);
        if self.expired(created_at, now) {
            sqlx::query("DELETE FROM share_snapshot WHERE id = ?")
                .bind(id)
                .execute(&self.pool)
                .await?;
            return Ok(None);
        }
        if now - row.get::<i64, _>(2) > TOUCH_AFTER_S {
            sqlx::query("UPDATE share_snapshot SET last_access = ? WHERE id = ?")
                .bind(now)
                .bind(id)
                .execute(&self.pool)
                .await?;
        }
        let body: Vec<u8> = row.get(3);
        let data = match zstd::decode_all(body.as_slice())
            .ok()
            .and_then(|bytes| String::from_utf8(bytes).ok())
        {
            Some(data) => data,
            // 损坏的条目当作不存在并清掉
            None => {
                sqlx::query("DELETE FROM share_snapshot WHERE id = ?")
                    .bind(id)
                    .execute(&self.pool)
                    .await?;
                return Ok(None);
            }
        };
        Ok(Some(Snapshot {
            kind: row.get(0),
            created_at,
            data,
        }))
    }

    pub fn expired(&self, created_at: i64, now: i64) -> bool {
        self.ttl_s.is_some_and(|ttl| now - created_at >= ttl)
    }

    /// 清掉已过期的快照（没配置保存天数时什么都不做），返回删除的条数。
    pub async fn sweep(&self, now: i64) -> Result<u64, sqlx::Error> {
        let Some(ttl) = self.ttl_s else { return Ok(0) };
        self.ready().await?;
        Ok(
            sqlx::query("DELETE FROM share_snapshot WHERE created_at <= ?")
                .bind(now - ttl)
                .execute(&self.pool)
                .await?
                .rows_affected(),
        )
    }

    pub async fn totals(&self) -> Result<Totals, sqlx::Error> {
        self.ready().await?;
        let row = sqlx::query("SELECT COUNT(*), COALESCE(SUM(size), 0) FROM share_snapshot")
            .fetch_one(&self.pool)
            .await?;
        Ok(Totals {
            snapshots: row.get(0),
            bytes: row.get(1),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MB: i64 = 1024 * 1024;

    #[tokio::test]
    async fn stores_and_reads_back_compressed() {
        let store = ShareStore::in_memory(MB, None);
        let data = format!("{{\"rows\":[{}]}}", "1,".repeat(5000) + "1");
        assert!(store.put("abc", "appraisal", &data, 100).await.unwrap());
        let snapshot = store.get("abc", 200).await.unwrap().unwrap();
        assert_eq!(snapshot.data, data);
        assert_eq!(snapshot.kind, "appraisal");
        assert_eq!(snapshot.created_at, 100);
        let totals = store.totals().await.unwrap();
        assert_eq!(totals.snapshots, 1);
        assert!(totals.bytes < i64::try_from(data.len()).unwrap() / 4);
    }

    #[tokio::test]
    async fn a_taken_id_is_refused_and_kept() {
        let store = ShareStore::in_memory(MB, None);
        assert!(store.put("abc", "appraisal", "{\"a\":1}", 1).await.unwrap());
        assert!(!store.put("abc", "appraisal", "{\"a\":2}", 2).await.unwrap());
        assert_eq!(
            store.get("abc", 3).await.unwrap().unwrap().data,
            "{\"a\":1}"
        );
        assert!(store.get("missing", 3).await.unwrap().is_none());
    }

    #[tokio::test]
    async fn no_ttl_means_never_expires() {
        let store = ShareStore::in_memory(MB, None);
        store.put("abc", "appraisal", "{}", 0).await.unwrap();
        assert!(store.get("abc", 10 * 365 * 86_400).await.unwrap().is_some());
        assert_eq!(store.sweep(10 * 365 * 86_400).await.unwrap(), 0);
    }

    #[tokio::test]
    async fn expires_after_the_configured_time() {
        let store = ShareStore::in_memory(MB, Some(1000));
        store.put("old", "appraisal", "{}", 0).await.unwrap();
        store.put("new", "appraisal", "{}", 900).await.unwrap();
        assert!(store.get("old", 999).await.unwrap().is_some());
        assert!(store.get("old", 1000).await.unwrap().is_none());
        assert!(store.get("new", 1899).await.unwrap().is_some());
        assert_eq!(store.sweep(1899).await.unwrap(), 0);
        assert_eq!(store.sweep(1900).await.unwrap(), 1);
        assert!(store.get("new", 1900).await.unwrap().is_none());
        assert_eq!(store.totals().await.unwrap().snapshots, 0);
    }

    /// 压缩不掉的数据，保证大小可控
    fn noisy(seed: u64, len: usize) -> String {
        let mut state = seed;
        let digits: String = (0..len)
            .map(|_| {
                state = state
                    .wrapping_mul(6_364_136_223_846_793_005)
                    .wrapping_add(1_442_695_040_888_963_407);
                char::from(b'a' + u8::try_from((state >> 33) % 26).unwrap())
            })
            .collect();
        format!("{{\"x\":\"{digits}\"}}")
    }

    #[tokio::test]
    async fn over_capacity_removes_the_least_recently_opened_first() {
        // 每份压缩后约 1.3 KB：放得下两份，放不下三份
        let store = ShareStore::in_memory(3200, None);
        store
            .put("a", "appraisal", &noisy(1, 2000), 100)
            .await
            .unwrap();
        store
            .put("b", "appraisal", &noisy(2, 2000), 200)
            .await
            .unwrap();
        // 打开 a：它比 b 更晚被用过（超过刷新间隔才记录）
        assert!(store.get("a", 1000).await.unwrap().is_some());
        store
            .put("c", "appraisal", &noisy(3, 2000), 1100)
            .await
            .unwrap();
        assert!(
            store.get("b", 1200).await.unwrap().is_none(),
            "b 最久没被打开，应被清掉"
        );
        assert!(store.get("a", 1200).await.unwrap().is_some());
        assert!(store.get("c", 1200).await.unwrap().is_some());
        assert!(store.totals().await.unwrap().bytes <= 3200);
    }

    #[tokio::test]
    async fn the_snapshot_just_saved_is_never_evicted_by_itself() {
        let store = ShareStore::in_memory(10, None);
        store
            .put("big", "appraisal", &noisy(9, 3000), 1)
            .await
            .unwrap();
        assert!(store.get("big", 2).await.unwrap().is_some());
    }
}
