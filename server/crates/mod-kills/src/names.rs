//! 击杀里出现过的角色、军团、联盟的名称。
//!
//! 入库时（实时采集和归档回填都一样）只登记 id：`kills_name` 里先放一行没有名称的占位，
//! 和写击杀在同一个事务里，已有的不动。名称由后台任务异步补：每轮取一批待补的 id，
//! 走 ESI `POST /universe/names/`（一次最多 1000 个，见 `eve_mod_esi::names`），失败不影响入库。
//!
//! - 限速：补名称走和其他 ESI 调用共用的闸门（全局限速、420/429 冷却、错误预算、`Retry-After`）；
//!   有积压时两批之间隔几秒，没积压时一分钟一轮，把新来的 id 攒成一批。
//! - 重试：ESI 说某个 id 无效就把它标成待重试，间隔 6 小时起每次翻倍，最长 30 天；
//!   网络错误和闸门关着的时候整轮退避，不动这些行。
//! - 改名：名称取到后 30 天过期，没有待补的 id 时才慢慢重新取（每批之间隔得更久），
//!   取不到就保留旧名称，下次再说。
//! - 慢速补齐：库里已有击杀里出现过、还没有名称的 id（升级时一次性登记，带上各自出现的击杀数）
//!   单独成一档，按击杀数从高到低、每批 500 个、两批隔 30 秒慢慢补，优先级低于实时入库的新 id；
//!   进度都在库里，重启后接着补。
//! - 保留：名称表不随击杀的保留期清理，永久累积（也供名称前缀搜索用）。

use std::sync::Arc;
use std::time::Duration;

use eve_mod_esi::client::{UpstreamClient, UpstreamError};
use eve_mod_esi::names::{fetch, NameRow, MAX_ID, MAX_IDS};
use serde::Serialize;
use sqlx::Row;
use tracing::{debug, error, info, warn};
use utoipa::ToSchema;

use crate::db::KillsDb;

/// 名称取到后多久算过期，重新取一次（改名很少见）。
pub const REFRESH_AFTER_SECS: i64 = 30 * 86_400;
/// 无效 id 的重试间隔：从这个起，每失败一次翻倍。
const RETRY_BASE_SECS: i64 = 6 * 3600;
const RETRY_MAX_SECS: i64 = 30 * 86_400;
const ERROR_MAX_WAIT: Duration = Duration::from_secs(300);
/// 慢速补齐每批多少个 id。
pub const BACKLOG_BATCH: usize = 500;
const SEEDED_KEY: &str = "names_seeded";

#[derive(Debug, Clone, Copy)]
pub struct NamePacing {
    /// 有待补的 id 时，两批之间的间隔
    pub pace: Duration,
    /// 只剩过期名称要刷新时，两批之间的间隔
    pub refresh_pace: Duration,
    /// 慢速补齐历史 id 时，两批之间的间隔
    pub backlog_pace: Duration,
    /// 什么都没有时，多久看一次
    pub idle: Duration,
    /// 出错后的起始等待，连续出错时翻倍
    pub error_wait: Duration,
}

impl Default for NamePacing {
    fn default() -> Self {
        Self {
            pace: Duration::from_secs(3),
            refresh_pace: Duration::from_secs(30),
            backlog_pace: Duration::from_secs(30),
            idle: Duration::from_secs(60),
            error_wait: Duration::from_secs(30),
        }
    }
}

/// 一个已知名称。
#[derive(Debug, Clone, Serialize, PartialEq, Eq, ToSchema)]
pub struct NameEntry {
    #[schema(value_type = i64)]
    pub id: i64,
    pub name: String,
    /// `character`、`corporation` 或 `alliance`
    pub kind: String,
}

#[derive(Debug, Clone, Copy, Default, Serialize, PartialEq, Eq)]
pub struct NameCounts {
    pub total: i64,
    /// 还没有名称的
    pub pending: i64,
    /// 其中等着慢速补齐的历史 id
    pub backlog: i64,
}

fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| {
            i64::try_from(elapsed.as_secs()).unwrap_or(i64::MAX)
        })
}

/// 第 `fails` 次失败之后多久再试。
pub fn retry_delay(fails: i64) -> i64 {
    let shift = u32::try_from((fails - 1).clamp(0, 20)).unwrap_or(20);
    (RETRY_BASE_SECS << shift).min(RETRY_MAX_SECS)
}

/// LIKE 里的通配符转义（配合 `ESCAPE '\'`）。
fn like_prefix(prefix: &str) -> String {
    let mut pattern = String::with_capacity(prefix.len() + 1);
    for ch in prefix.chars() {
        if matches!(ch, '\\' | '%' | '_') {
            pattern.push('\\');
        }
        pattern.push(ch);
    }
    pattern.push('%');
    pattern
}

fn placeholders(count: usize) -> String {
    vec!["?"; count].join(",")
}

impl KillsDb {
    /// 旧库升级时执行一次：把库里已有击杀出现过的 id 都登记成占位，带上各自出现的击杀数，
    /// 标成慢速补齐（和实时入库的登记同一张表）。
    pub async fn seed_names(&self) -> Result<u64, sqlx::Error> {
        self.ready().await?;
        if self.state_i64(SEEDED_KEY).await?.is_some() {
            return Ok(0);
        }
        let added = sqlx::query(
            "INSERT INTO kills_name (id, kind, backlog, weight)
             SELECT id, kind, 1, SUM(c) FROM (
               SELECT victim_character AS id, 'character' AS kind, COUNT(*) AS c FROM kills_kill WHERE victim_character > 0 GROUP BY 1
               UNION ALL SELECT victim_corporation, 'corporation', COUNT(*) FROM kills_kill WHERE victim_corporation > 0 GROUP BY 1
               UNION ALL SELECT victim_alliance, 'alliance', COUNT(*) FROM kills_kill WHERE victim_alliance > 0 GROUP BY 1
               UNION ALL SELECT character_id, 'character', COUNT(DISTINCT kill_id) FROM kills_attacker WHERE character_id > 0 GROUP BY 1
               UNION ALL SELECT corporation_id, 'corporation', COUNT(DISTINCT kill_id) FROM kills_attacker WHERE corporation_id > 0 GROUP BY 1
               UNION ALL SELECT alliance_id, 'alliance', COUNT(DISTINCT kill_id) FROM kills_attacker WHERE alliance_id > 0 GROUP BY 1
             ) WHERE true GROUP BY id, kind
             ON CONFLICT(id) DO UPDATE SET weight = excluded.weight,
               backlog = CASE WHEN kills_name.name IS NULL THEN 1 ELSE kills_name.backlog END",
        )
        .execute(&self.pool)
        .await?
        .rows_affected();
        self.set_state_i64(SEEDED_KEY, now_secs()).await?;
        Ok(added)
    }

    /// 新来的还没有名称、到了重试时间的 id（实时入库登记的）。
    pub async fn unnamed_ids(&self, now: i64, limit: usize) -> Result<Vec<i64>, sqlx::Error> {
        self.ready().await?;
        let rows = sqlx::query(
            "SELECT id FROM kills_name WHERE name IS NULL AND backlog = 0 AND next_try <= ? ORDER BY next_try, id LIMIT ?",
        )
        .bind(now)
        .bind(i64::try_from(limit).unwrap_or(i64::MAX))
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.iter().map(|row| row.get(0)).collect())
    }

    /// 等着慢速补齐的历史 id：出现的击杀数多的在前。
    pub async fn backlog_ids(&self, now: i64, limit: usize) -> Result<Vec<i64>, sqlx::Error> {
        self.ready().await?;
        let rows = sqlx::query(
            "SELECT id FROM kills_name WHERE name IS NULL AND backlog = 1 AND next_try <= ? ORDER BY weight DESC, id LIMIT ?",
        )
        .bind(now)
        .bind(i64::try_from(limit).unwrap_or(i64::MAX))
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.iter().map(|row| row.get(0)).collect())
    }

    /// 名称已经过期、该刷新的 id（最久没取的在前）。
    pub async fn stale_ids(&self, now: i64, limit: usize) -> Result<Vec<i64>, sqlx::Error> {
        self.ready().await?;
        let rows = sqlx::query(
            "SELECT id FROM kills_name WHERE name IS NOT NULL AND fetched_at < ? ORDER BY fetched_at, id LIMIT ?",
        )
        .bind(now - REFRESH_AFTER_SECS)
        .bind(i64::try_from(limit).unwrap_or(i64::MAX))
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.iter().map(|row| row.get(0)).collect())
    }

    /// 存下取到的名称（只更新已登记的 id）。
    pub async fn store_names(&self, rows: &[NameRow], now: i64) -> Result<(), sqlx::Error> {
        self.ready().await?;
        let mut transaction = self.pool.begin().await?;
        for row in rows {
            let kind = match row.category.as_str() {
                kind @ ("character" | "corporation" | "alliance") => Some(kind),
                _ => None,
            };
            sqlx::query("UPDATE kills_name SET name = ?, kind = COALESCE(?, kind), fetched_at = ?, next_try = 0, fails = 0 WHERE id = ?")
                .bind(&row.name)
                .bind(kind)
                .bind(now)
                .bind(row.id)
                .execute(&mut *transaction)
                .await?;
        }
        transaction.commit().await?;
        Ok(())
    }

    /// ESI 对这些 id 没有结果：还没名称的退避重试，已有名称的保留旧名称、重新计时。
    pub async fn mark_unresolved(&self, ids: &[i64], now: i64) -> Result<(), sqlx::Error> {
        self.ready().await?;
        let mut transaction = self.pool.begin().await?;
        for id in ids {
            let row = sqlx::query("SELECT name IS NULL, fails FROM kills_name WHERE id = ?")
                .bind(id)
                .fetch_optional(&mut *transaction)
                .await?;
            let Some(row) = row else { continue };
            if row.get::<bool, _>(0) {
                let fails = row.get::<i64, _>(1) + 1;
                sqlx::query("UPDATE kills_name SET fails = ?, next_try = ? WHERE id = ?")
                    .bind(fails)
                    .bind(now + retry_delay(fails))
                    .bind(id)
                    .execute(&mut *transaction)
                    .await?;
            } else {
                sqlx::query("UPDATE kills_name SET fetched_at = ? WHERE id = ?")
                    .bind(now)
                    .bind(id)
                    .execute(&mut *transaction)
                    .await?;
            }
        }
        transaction.commit().await?;
        Ok(())
    }

    /// 按 id 批量查已知名称。
    pub async fn names_by_id(&self, ids: &[i64]) -> Result<Vec<NameEntry>, sqlx::Error> {
        self.ready().await?;
        let mut entries = Vec::new();
        for chunk in ids.chunks(500) {
            let sql = format!(
                "SELECT id, name, kind FROM kills_name WHERE name IS NOT NULL AND id IN ({})",
                placeholders(chunk.len())
            );
            let mut query = sqlx::query(sqlx::AssertSqlSafe(sql.as_str()));
            for id in chunk {
                query = query.bind(id);
            }
            for row in query.fetch_all(&self.pool).await? {
                entries.push(NameEntry {
                    id: row.get(0),
                    name: row.get(1),
                    kind: row.get(2),
                });
            }
        }
        Ok(entries)
    }

    /// 名称前缀匹配（不区分大小写），可限定类型。
    pub async fn search_names(
        &self,
        prefix: &str,
        kind: Option<&str>,
        limit: i64,
    ) -> Result<Vec<NameEntry>, sqlx::Error> {
        self.ready().await?;
        let rows = sqlx::query(
            "SELECT id, name, kind FROM kills_name WHERE name IS NOT NULL AND name LIKE ? ESCAPE '\\' AND (? IS NULL OR kind = ?) ORDER BY name COLLATE NOCASE, id LIMIT ?",
        )
        .bind(like_prefix(prefix))
        .bind(kind)
        .bind(kind)
        .bind(limit)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows
            .iter()
            .map(|row| NameEntry {
                id: row.get(0),
                name: row.get(1),
                kind: row.get(2),
            })
            .collect())
    }

    pub async fn name_counts(&self) -> Result<NameCounts, sqlx::Error> {
        self.ready().await?;
        let row = sqlx::query("SELECT COUNT(*), COALESCE(SUM(name IS NULL), 0), COALESCE(SUM(name IS NULL AND backlog = 1), 0) FROM kills_name")
            .fetch_one(&self.pool)
            .await?;
        Ok(NameCounts {
            total: row.get(0),
            pending: row.get(1),
            backlog: row.get(2),
        })
    }
}

/// 补一批名称；返回是否做了事（没有待补的也没有过期的返回 false）。
pub async fn step(client: &UpstreamClient, db: &KillsDb, now: i64) -> Result<Step, UpstreamError> {
    let db_error = |error: sqlx::Error| UpstreamError::Network(error.to_string());
    let mut kind = Step::Filled;
    let mut ids = db.unnamed_ids(now, MAX_IDS).await.map_err(db_error)?;
    if ids.is_empty() {
        ids = db.backlog_ids(now, BACKLOG_BATCH).await.map_err(db_error)?;
        kind = Step::Backlog;
    }
    if ids.is_empty() {
        ids = db.stale_ids(now, MAX_IDS).await.map_err(db_error)?;
        kind = Step::Refreshed;
    }
    if ids.is_empty() {
        return Ok(Step::Idle);
    }
    let refresh = kind == Step::Refreshed;
    // ESI 的 id 是 int32，超出的一定无效，不发给上游
    let (valid, invalid): (Vec<i64>, Vec<i64>) = ids.iter().partition(|id| **id <= MAX_ID);
    if !invalid.is_empty() {
        db.mark_unresolved(&invalid, now)
            .await
            .map_err(|error| UpstreamError::Network(error.to_string()))?;
    }
    if !valid.is_empty() {
        let (found, resolved) = fetch(client, &valid).await?;
        let named: std::collections::HashSet<i64> = found.iter().map(|row| row.id).collect();
        let unresolved: Vec<i64> = resolved
            .into_iter()
            .filter(|id| !named.contains(id))
            .collect();
        db.store_names(&found, now)
            .await
            .map_err(|error| UpstreamError::Network(error.to_string()))?;
        db.mark_unresolved(&unresolved, now)
            .await
            .map_err(|error| UpstreamError::Network(error.to_string()))?;
        debug!(
            named = found.len(),
            unresolved = unresolved.len(),
            refresh,
            "kills names batch"
        );
    }
    Ok(kind)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Step {
    Idle,
    Filled,
    /// 慢速补齐历史 id
    Backlog,
    Refreshed,
}

/// 后台补名称的循环，永不返回。
pub async fn run(client: Arc<UpstreamClient>, db: Arc<KillsDb>, pacing: NamePacing) {
    match db.seed_names().await {
        Ok(0) => {}
        Ok(added) => info!(added, "kills names seeded from stored kills"),
        Err(error) => error!(%error, "cannot seed kills names"),
    }
    let mut failures: u32 = 0;
    loop {
        match step(&client, &db, now_secs()).await {
            Ok(result) => {
                failures = 0;
                tokio::time::sleep(match result {
                    Step::Idle => pacing.idle,
                    Step::Filled => pacing.pace,
                    Step::Backlog => pacing.backlog_pace,
                    Step::Refreshed => pacing.refresh_pace,
                })
                .await;
            }
            Err(error) => {
                failures = failures.saturating_add(1);
                let wait = match &error {
                    UpstreamError::Busy(seconds) => Duration::from_secs(*seconds),
                    _ => pacing
                        .error_wait
                        .saturating_mul(1 << (failures - 1).min(4))
                        .min(ERROR_MAX_WAIT.max(pacing.error_wait)),
                };
                warn!(%error, wait_s = wait.as_secs(), "kills names fetch failed, will retry");
                tokio::time::sleep(wait).await;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn retry_delay_doubles_and_caps() {
        assert_eq!(retry_delay(1), 6 * 3600);
        assert_eq!(retry_delay(2), 12 * 3600);
        assert_eq!(retry_delay(3), 24 * 3600);
        assert_eq!(retry_delay(50), RETRY_MAX_SECS);
    }

    #[test]
    fn like_prefix_escapes_wildcards() {
        assert_eq!(like_prefix("a_b%c\\"), "a\\_b\\%c\\\\%");
    }
}
