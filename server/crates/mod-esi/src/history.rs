//! 自己攒的历史（挂在 `/v1/warzone/`）：ESI 只给现在的情况，过去的要定时记下来。
//!
//! - NPC 舰船被毁：ESI `GET /universe/system_kills` 只有近 1 小时，每小时存一份，加起来就是近 24 小时；
//! - 主权变更：定时取 ESI `GET /sovereignty/systems`，和上次比，联盟变了就记一条。
//!
//! 刚部署时没有历史，中途停机会缺几个小时，所以结果都带着从什么时候开始记、算进了几个小时。

use std::collections::HashMap;
use std::path::Path;
use std::str::FromStr;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::{
    extract::State,
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use serde::{Deserialize, Serialize};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::{Row, SqlitePool};
use tokio::sync::OnceCell;
use tracing::{info, warn};
use utoipa::ToSchema;

use crate::client::UpstreamClient;

const HOUR: i64 = 3600;
const DAY: i64 = 24 * HOUR;
/// 每小时一份的发布时间会前后差几分钟，数 24 份时留出这个余量
const SLACK: i64 = 600;
/// 最新一份比这还旧时不再给“近 24 小时”
const NPC_TOO_OLD: i64 = 3 * HOUR;
const NPC_KEEP: i64 = 2 * DAY;
const SOV_KEEP: i64 = 90 * DAY;
/// 主权表约 1.3 MB（压缩后小得多），变化很少，不用按 ESI 的 5 分钟缓存来取
const SOV_INTERVAL: Duration = Duration::from_secs(1800);
const RETRY: Duration = Duration::from_secs(600);
/// 主权接口列出所有星系；比这少说明回来的数据不完整，不能拿来比较
const MIN_SYSTEMS: usize = 3000;

const SOV_FROM: &str = "sov_from";
const SOV_CHECKED: &str = "sov_checked";

const SCHEMA: &[&str] = &[
    "CREATE TABLE IF NOT EXISTS npc_snapshot (at INTEGER PRIMARY KEY)",
    "CREATE TABLE IF NOT EXISTS npc_kills (at INTEGER NOT NULL, system_id INTEGER NOT NULL, kills INTEGER NOT NULL, PRIMARY KEY (at, system_id)) WITHOUT ROWID",
    "CREATE TABLE IF NOT EXISTS sov_owner (system_id INTEGER PRIMARY KEY, alliance_id INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS sov_change (at INTEGER NOT NULL, system_id INTEGER NOT NULL, from_alliance INTEGER, to_alliance INTEGER, PRIMARY KEY (at, system_id)) WITHOUT ROWID",
    "CREATE TABLE IF NOT EXISTS warzone_state (key TEXT PRIMARY KEY, value INTEGER NOT NULL)",
];

/// 近 24 小时各星系被毁的 NPC 舰船（海盗、警察等），由每小时一份的数据相加。
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct NpcKills {
    /// 算进来的最早时间，秒级时间戳
    pub from: i64,
    /// 算到什么时候，秒级时间戳
    pub to: i64,
    /// 这段时间里实际有几个小时的数据；不到 24 说明不完整
    pub hours: i64,
    pub systems: Vec<NpcKillsSystem>,
}

#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct NpcKillsSystem {
    pub system_id: i64,
    pub kills: i64,
}

/// 记录到的主权变更，新的在前。
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SovereigntyChanges {
    /// 从什么时候开始记录，秒级时间戳；最多保留 90 天
    pub from: i64,
    /// 上次核对的时间，秒级时间戳
    pub checked_at: i64,
    pub changes: Vec<SovereigntyChange>,
}

#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SovereigntyChange {
    pub system_id: i64,
    /// 新联盟占领的时间；只是失去主权的，是发现的时间（约 30 分钟核对一次）
    pub at: i64,
    /// 原来的联盟
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from_alliance_id: Option<i64>,
    /// 现在的联盟；没有表示失去后没有联盟占领
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to_alliance_id: Option<i64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Holder {
    pub alliance: i64,
    /// 占领时间，秒级时间戳
    pub since: Option<i64>,
}

#[derive(Deserialize)]
struct RawKills {
    system_id: i64,
    npc_kills: i64,
}

#[derive(Deserialize)]
struct RawSovereignty {
    solar_systems: Vec<RawSystem>,
}
#[derive(Deserialize)]
struct RawSystem {
    solar_system_id: i64,
    claim: RawClaim,
}
#[derive(Deserialize)]
struct RawClaim {
    alliance: Option<RawAlliance>,
}
#[derive(Deserialize)]
struct RawAlliance {
    alliance_id: i64,
    claimed_since: Option<String>,
}

fn parse_npc(body: &[u8]) -> Result<Vec<(i64, i64)>, String> {
    let rows: Vec<RawKills> = serde_json::from_slice(body).map_err(|error| error.to_string())?;
    if rows.is_empty() {
        return Err("no systems in the response".to_owned());
    }
    Ok(rows
        .into_iter()
        .filter(|row| row.npc_kills > 0)
        .map(|row| (row.system_id, row.npc_kills))
        .collect())
}

/// `2026-12-21T00:35:57Z` 或带小数秒 → 秒级时间戳。
fn parse_time(text: &str) -> Option<i64> {
    let number = |range: std::ops::Range<usize>| text.get(range)?.parse::<i64>().ok();
    if !text.is_ascii() || !text.ends_with('Z') || text.as_bytes().get(10) != Some(&b'T') {
        return None;
    }
    let (year, month, day) = (number(0..4)?, number(5..7)?, number(8..10)?);
    let (hour, minute, second) = (number(11..13)?, number(14..16)?, number(17..19)?);
    // 从 3 月算起的历法换算：闰日落在年末，不用单独处理
    let year = if month <= 2 { year - 1 } else { year };
    let day_of_year = (153 * ((month + 9) % 12) + 2) / 5 + day - 1;
    let days =
        365 * year + year.div_euclid(4) - year.div_euclid(100) + year.div_euclid(400) + day_of_year
            - 719_468;
    Some(days * DAY + hour * HOUR + minute * 60 + second)
}

/// 联盟占领的星系；不完整的数据当作出错，免得误记一大批失去主权。
pub fn parse_sovereignty(body: &[u8]) -> Result<HashMap<i64, Holder>, String> {
    let raw: RawSovereignty = serde_json::from_slice(body).map_err(|error| error.to_string())?;
    if raw.solar_systems.len() < MIN_SYSTEMS {
        return Err(format!("only {} systems", raw.solar_systems.len()));
    }
    let held: HashMap<i64, Holder> = raw
        .solar_systems
        .into_iter()
        .filter_map(|row| {
            let alliance = row.claim.alliance?;
            let holder = Holder {
                alliance: alliance.alliance_id,
                since: alliance.claimed_since.as_deref().and_then(parse_time),
            };
            Some((row.solar_system_id, holder))
        })
        .collect();
    if held.is_empty() {
        return Err("no system is held by an alliance".to_owned());
    }
    Ok(held)
}

fn unix(time: SystemTime) -> i64 {
    time.duration_since(UNIX_EPOCH).map_or(0, |elapsed| {
        i64::try_from(elapsed.as_secs()).unwrap_or(i64::MAX)
    })
}

pub struct HistoryDb {
    pool: SqlitePool,
    schema: OnceCell<()>,
}

impl HistoryDb {
    /// 连接到数据目录下的 `warzone.db`；连接是惰性的，表结构在第一次使用时建立。
    pub fn open(data_dir: &str) -> Self {
        let _ = std::fs::create_dir_all(data_dir);
        let options = SqliteConnectOptions::new()
            .filename(Path::new(data_dir).join("warzone.db"))
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Normal)
            .busy_timeout(Duration::from_secs(30));
        Self::from_options(options, 2)
    }

    /// 内存库（测试用）。
    pub fn in_memory() -> Self {
        Self::from_options(
            SqliteConnectOptions::from_str("sqlite::memory:").expect("valid sqlite url"),
            1,
        )
    }

    fn from_options(options: SqliteConnectOptions, connections: u32) -> Self {
        Self {
            pool: SqlitePoolOptions::new()
                .max_connections(connections)
                .connect_lazy_with(options),
            schema: OnceCell::new(),
        }
    }

    async fn ready(&self) -> Result<(), sqlx::Error> {
        self.schema
            .get_or_try_init(|| async {
                for statement in SCHEMA {
                    sqlx::query(*statement).execute(&self.pool).await?;
                }
                Ok::<(), sqlx::Error>(())
            })
            .await?;
        Ok(())
    }

    /// 存一份近 1 小时的数据；`at` 是 ESI 生成它的时间，同一份只存一次。
    pub async fn save_npc(&self, at: i64, rows: &[(i64, i64)]) -> Result<(), sqlx::Error> {
        self.ready().await?;
        let mut tx = self.pool.begin().await?;
        let added = sqlx::query("INSERT OR IGNORE INTO npc_snapshot (at) VALUES (?)")
            .bind(at)
            .execute(&mut *tx)
            .await?
            .rows_affected();
        if added > 0 {
            for (system, kills) in rows {
                sqlx::query("INSERT INTO npc_kills (at, system_id, kills) VALUES (?, ?, ?)")
                    .bind(at)
                    .bind(system)
                    .bind(kills)
                    .execute(&mut *tx)
                    .await?;
            }
            for statement in [
                "DELETE FROM npc_kills WHERE at < ?",
                "DELETE FROM npc_snapshot WHERE at < ?",
            ] {
                sqlx::query(statement)
                    .bind(at - NPC_KEEP)
                    .execute(&mut *tx)
                    .await?;
            }
        }
        tx.commit().await
    }

    /// 最近 24 份相加；还没有数据，或者最新的一份太旧时没有结果。
    pub async fn npc(&self, now: i64) -> Result<Option<NpcKills>, sqlx::Error> {
        self.ready().await?;
        let latest: Option<i64> = sqlx::query("SELECT MAX(at) FROM npc_snapshot")
            .fetch_one(&self.pool)
            .await?
            .get(0);
        let Some(to) = latest.filter(|at| now - at < NPC_TOO_OLD) else {
            return Ok(None);
        };
        let after = to - DAY + SLACK;
        let row = sqlx::query("SELECT MIN(at), COUNT(*) FROM npc_snapshot WHERE at > ?")
            .bind(after)
            .fetch_one(&self.pool)
            .await?;
        let first: i64 = row.get(0);
        let systems = sqlx::query(
            "SELECT system_id, SUM(kills) FROM npc_kills WHERE at > ? GROUP BY system_id ORDER BY system_id",
        )
        .bind(after)
        .fetch_all(&self.pool)
        .await?
        .iter()
        .map(|row| NpcKillsSystem {
            system_id: row.get(0),
            kills: row.get(1),
        })
        .collect();
        Ok(Some(NpcKills {
            from: first - HOUR,
            to,
            hours: row.get::<i64, _>(1).min(24),
            systems,
        }))
    }

    async fn state(&self, key: &str) -> Result<Option<i64>, sqlx::Error> {
        Ok(sqlx::query("SELECT value FROM warzone_state WHERE key = ?")
            .bind(key)
            .fetch_optional(&self.pool)
            .await?
            .map(|row| row.get(0)))
    }

    /// 和上次的归属比较，记下变了的；第一次只存归属。返回记了几条。
    pub async fn save_sovereignty(
        &self,
        now: i64,
        held: &HashMap<i64, Holder>,
    ) -> Result<usize, sqlx::Error> {
        self.ready().await?;
        let first = self.state(SOV_FROM).await?.is_none();
        let last_check = self.state(SOV_CHECKED).await?.unwrap_or(now);
        let before: HashMap<i64, i64> = sqlx::query("SELECT system_id, alliance_id FROM sov_owner")
            .fetch_all(&self.pool)
            .await?
            .iter()
            .map(|row| (row.get(0), row.get(1)))
            .collect();
        let mut changes: Vec<(i64, i64, Option<i64>, Option<i64>)> = Vec::new();
        if !first {
            for (system, holder) in held {
                let old = before.get(system).copied();
                if old != Some(holder.alliance) {
                    // 占领时间要落在两次核对之间才可信
                    let at = holder
                        .since
                        .filter(|since| (last_check - HOUR..=now).contains(since))
                        .unwrap_or(now);
                    changes.push((at, *system, old, Some(holder.alliance)));
                }
            }
            for (system, old) in &before {
                if !held.contains_key(system) {
                    changes.push((now, *system, Some(*old), None));
                }
            }
        }
        let mut tx = self.pool.begin().await?;
        for (at, system, old, new) in &changes {
            sqlx::query("INSERT OR REPLACE INTO sov_change (at, system_id, from_alliance, to_alliance) VALUES (?, ?, ?, ?)")
                .bind(at)
                .bind(system)
                .bind(old)
                .bind(new)
                .execute(&mut *tx)
                .await?;
        }
        if first || !changes.is_empty() {
            sqlx::query("DELETE FROM sov_owner")
                .execute(&mut *tx)
                .await?;
            for (system, holder) in held {
                sqlx::query("INSERT INTO sov_owner (system_id, alliance_id) VALUES (?, ?)")
                    .bind(system)
                    .bind(holder.alliance)
                    .execute(&mut *tx)
                    .await?;
            }
        }
        sqlx::query("DELETE FROM sov_change WHERE at < ?")
            .bind(now - SOV_KEEP)
            .execute(&mut *tx)
            .await?;
        sqlx::query("INSERT OR IGNORE INTO warzone_state (key, value) VALUES (?, ?)")
            .bind(SOV_FROM)
            .bind(now)
            .execute(&mut *tx)
            .await?;
        sqlx::query("INSERT OR REPLACE INTO warzone_state (key, value) VALUES (?, ?)")
            .bind(SOV_CHECKED)
            .bind(now)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(changes.len())
    }

    /// 还没开始记录时没有结果。
    pub async fn sovereignty(&self, now: i64) -> Result<Option<SovereigntyChanges>, sqlx::Error> {
        self.ready().await?;
        let (Some(from), Some(checked_at)) =
            (self.state(SOV_FROM).await?, self.state(SOV_CHECKED).await?)
        else {
            return Ok(None);
        };
        let changes = sqlx::query("SELECT system_id, at, from_alliance, to_alliance FROM sov_change ORDER BY at DESC, system_id")
            .fetch_all(&self.pool)
            .await?
            .iter()
            .map(|row| SovereigntyChange {
                system_id: row.get(0),
                at: row.get(1),
                from_alliance_id: row.get(2),
                to_alliance_id: row.get(3),
            })
            .collect();
        Ok(Some(SovereigntyChanges {
            from: from.max(now - SOV_KEEP),
            checked_at,
            changes,
        }))
    }
}

pub struct History {
    pub db: HistoryDb,
    esi: UpstreamClient,
}

impl History {
    /// `esi` 的地址不带版本号：主权接口在 `/latest` 下没有。
    pub fn new(db: HistoryDb, esi: UpstreamClient) -> Self {
        Self { db, esi }
    }

    /// 取一次 NPC 被毁数；返回多久以后再取。
    pub async fn refresh_npc(&self) -> Duration {
        let result = async {
            let upstream = self
                .esi
                .get("/universe/system_kills")
                .await
                .map_err(|error| error.to_string())?;
            let rows = parse_npc(&upstream.body)?;
            let at = upstream
                .last_modified
                .ok_or_else(|| "no Last-Modified".to_owned())?;
            self.db
                .save_npc(unix(at), &rows)
                .await
                .map_err(|error| error.to_string())?;
            Ok::<_, String>(upstream.expires)
        }
        .await;
        match result {
            Ok(expires) => expires
                .and_then(|at| at.duration_since(SystemTime::now()).ok())
                .unwrap_or(RETRY)
                .saturating_add(Duration::from_secs(30))
                .clamp(Duration::from_secs(60), Duration::from_secs(3600)),
            Err(error) => {
                warn!(%error, "cannot record npc kills");
                RETRY
            }
        }
    }

    /// 核对一次主权；返回多久以后再核对。
    pub async fn refresh_sovereignty(&self) -> Duration {
        let result = async {
            let upstream = self
                .esi
                .get("/sovereignty/systems")
                .await
                .map_err(|error| error.to_string())?;
            let held = parse_sovereignty(&upstream.body)?;
            self.db
                .save_sovereignty(unix(SystemTime::now()), &held)
                .await
                .map_err(|error| error.to_string())
        }
        .await;
        match result {
            Ok(changes) => {
                info!(changes, "sovereignty checked");
                SOV_INTERVAL
            }
            Err(error) => {
                warn!(%error, "cannot check sovereignty");
                RETRY
            }
        }
    }
}

fn reply<T: Serialize>(result: Result<Option<T>, sqlx::Error>) -> Response {
    let unavailable = |status: StatusCode, message: &str| {
        (
            status,
            [(header::CACHE_CONTROL, "no-store")],
            Json(serde_json::json!({ "error": message })),
        )
            .into_response()
    };
    match result {
        Ok(Some(data)) => {
            ([(header::CACHE_CONTROL, "public, max-age=300")], Json(data)).into_response()
        }
        Ok(None) => unavailable(StatusCode::SERVICE_UNAVAILABLE, "nothing recorded yet"),
        Err(error) => {
            tracing::error!(%error, "warzone history query failed");
            unavailable(StatusCode::INTERNAL_SERVER_ERROR, "database error")
        }
    }
}

/// 近 24 小时各星系被毁的 NPC 舰船。`hours` 不到 24 说明有几个小时没有记录。
#[utoipa::path(
    get,
    path = "/v1/warzone/npc-kills",
    responses((status = 200, description = "各星系合计", body = NpcKills), (status = 503, description = "还没有记录，或最近几个小时没有取到"))
)]
pub(crate) async fn npc_kills(State(state): State<Arc<History>>) -> Response {
    reply(state.db.npc(unix(SystemTime::now())).await)
}

/// 近 90 天记录到的主权变更。只记联盟的变化，军团在联盟内部转手不算。
#[utoipa::path(
    get,
    path = "/v1/warzone/sovereignty-changes",
    responses((status = 200, description = "变更，新的在前", body = SovereigntyChanges), (status = 503, description = "还没有开始记录"))
)]
pub(crate) async fn sovereignty_changes(State(state): State<Arc<History>>) -> Response {
    reply(state.db.sovereignty(unix(SystemTime::now())).await)
}

pub fn routes(state: Arc<History>) -> Router {
    Router::new()
        .route("/npc-kills", get(npc_kills))
        .route("/sovereignty-changes", get(sovereignty_changes))
        .with_state(state)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_iso_times() {
        assert_eq!(parse_time("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(parse_time("2024-02-29T12:30:05Z"), Some(1_709_209_805));
        assert_eq!(parse_time("2026-12-21T00:35:57.544Z"), Some(1_797_813_357));
        for bad in ["", "2026-12-21", "2026-12-21T00:35:57+08:00", "零零零零"] {
            assert_eq!(parse_time(bad), None, "{bad}");
        }
    }
}
