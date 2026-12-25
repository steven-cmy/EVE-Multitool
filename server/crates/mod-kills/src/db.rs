//! SQLite 存储。表名带 `kills_` 前缀，模块关掉不影响别的模块。

use std::collections::HashMap;
use std::path::Path;
use std::str::FromStr;
use std::time::Duration;

use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::{Connection, Row, SqliteConnection, SqlitePool};
use tokio::sync::OnceCell;

use crate::batch::{Entity, LocalKill};
use crate::model::{
    fit_items, ArchiveKill, EsiKillmail, Kill, KillAttacker, KillHeatSystem, KillItem, KillList,
    KillPosition, KillVictim, KillZkb, KillsStatus, R2z2Entry, ZkbInput,
};
use crate::raw::{Aggregate, RawParts};
use crate::time::{format_iso, parse_iso};
use crate::zkb::BatchEntry;

/// `kills_days.size` 的占位值：这一天要重新下载归档，把原文补进库里。
pub const REBUILD_SIZE: i64 = -1;
/// `kills_state` 里“归档还在重写历史”的标记。
pub const RAW_REBUILD_KEY: &str = "raw_rebuild";

pub const MAX_RESULT: i64 = 20_000;

/// 批量补 zkb 的累计计数。
const BATCH_FETCHES_KEY: &str = "zkb_batch_fetches";
const BATCH_FILLED_KEY: &str = "zkb_batch_filled";
const BATCH_INSERTED_KEY: &str = "zkb_batch_inserted";
const SLOW_QUERIES_KEY: &str = "zkb_slow_queries";
const SLOW_KILLS_KEY: &str = "zkb_slow_kills";
const SLOW_FILLED_KEY: &str = "zkb_slow_filled";
const RETRY_PENDING_KEY: &str = "zkb_retry_pending";

fn add_named(
    named: &mut std::collections::HashSet<Entity>,
    alliance: Option<i64>,
    corporation: Option<i64>,
    character: Option<i64>,
) {
    named.extend(alliance.map(Entity::Alliance));
    named.extend(corporation.map(Entity::Corporation));
    named.extend(character.map(Entity::Character));
}

/// `want_zkb` 的结果。
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct ZkbWanted {
    /// 给的 ID 里库里有的击杀数
    pub known: i64,
    /// 其中仍然缺 zkb 的（已排上队，会在后台慢慢取）
    pub pending: i64,
}

const SCHEMA: &[&str] = &[
    "CREATE TABLE IF NOT EXISTS kills_kill (
        kill_id INTEGER PRIMARY KEY,
        hash TEXT NOT NULL,
        ts INTEGER NOT NULL,
        system_id INTEGER NOT NULL,
        victim_character INTEGER,
        victim_corporation INTEGER,
        victim_alliance INTEGER,
        victim_ship INTEGER NOT NULL,
        damage_taken INTEGER NOT NULL,
        total_value REAL NOT NULL,
        points INTEGER NOT NULL,
        npc INTEGER NOT NULL,
        solo INTEGER NOT NULL,
        awox INTEGER NOT NULL,
        location_id INTEGER,
        pos_x REAL, pos_y REAL, pos_z REAL,
        labels TEXT NOT NULL,
        has_zkb INTEGER NOT NULL DEFAULT 1,
        items TEXT
    )",
    "CREATE INDEX IF NOT EXISTS kills_kill_ts ON kills_kill (ts)",
    "CREATE INDEX IF NOT EXISTS kills_kill_system ON kills_kill (system_id, ts)",
    "CREATE INDEX IF NOT EXISTS kills_kill_vchar ON kills_kill (victim_character, ts)",
    "CREATE INDEX IF NOT EXISTS kills_kill_vcorp ON kills_kill (victim_corporation, ts)",
    "CREATE INDEX IF NOT EXISTS kills_kill_valliance ON kills_kill (victim_alliance, ts)",
    "CREATE TABLE IF NOT EXISTS kills_attacker (
        kill_id INTEGER NOT NULL,
        character_id INTEGER,
        corporation_id INTEGER,
        alliance_id INTEGER,
        ship_type_id INTEGER,
        weapon_type_id INTEGER,
        damage_done INTEGER NOT NULL,
        final_blow INTEGER NOT NULL
    )",
    "CREATE INDEX IF NOT EXISTS kills_attacker_kill ON kills_attacker (kill_id)",
    "CREATE INDEX IF NOT EXISTS kills_attacker_char ON kills_attacker (character_id, kill_id)",
    "CREATE INDEX IF NOT EXISTS kills_attacker_corp ON kills_attacker (corporation_id, kill_id)",
    "CREATE INDEX IF NOT EXISTS kills_attacker_alliance ON kills_attacker (alliance_id, kill_id)",
    "CREATE TABLE IF NOT EXISTS kills_state (key TEXT PRIMARY KEY, value INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS kills_doc (key TEXT PRIMARY KEY, value TEXT NOT NULL, fetched_at INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS kills_name (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, name TEXT, fetched_at INTEGER NOT NULL DEFAULT 0, next_try INTEGER NOT NULL DEFAULT 0, fails INTEGER NOT NULL DEFAULT 0, backlog INTEGER NOT NULL DEFAULT 0, weight INTEGER NOT NULL DEFAULT 0)",
    "CREATE INDEX IF NOT EXISTS kills_name_todo ON kills_name (next_try) WHERE name IS NULL",
    "CREATE INDEX IF NOT EXISTS kills_name_backlog ON kills_name (weight DESC) WHERE name IS NULL AND backlog = 1",
    "CREATE INDEX IF NOT EXISTS kills_name_refresh ON kills_name (fetched_at) WHERE name IS NOT NULL",
    "CREATE INDEX IF NOT EXISTS kills_name_search ON kills_name (kind, name COLLATE NOCASE) WHERE name IS NOT NULL",
    "CREATE TABLE IF NOT EXISTS kills_days (day TEXT PRIMARY KEY, size INTEGER NOT NULL, complete INTEGER NOT NULL, kills INTEGER NOT NULL, at INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS kills_share (code TEXT PRIMARY KEY, created_at INTEGER NOT NULL, kill_count INTEGER NOT NULL, state TEXT NOT NULL, image BLOB)",
    "CREATE TABLE IF NOT EXISTS kills_share_kill (code TEXT NOT NULL, kill_id INTEGER NOT NULL, PRIMARY KEY (code, kill_id))",
    "CREATE INDEX IF NOT EXISTS kills_share_kill_id ON kills_share_kill (kill_id)",
    // 同地点活动用的按天缓存：day 是 UTC 日序号（时间戳 / 86400）
    "CREATE TABLE IF NOT EXISTS kills_seen_stat (day INTEGER PRIMARY KEY, characters INTEGER NOT NULL, computed_at INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS kills_day_seen (character_id INTEGER NOT NULL, day INTEGER NOT NULL, system_id INTEGER NOT NULL, PRIMARY KEY (character_id, day, system_id)) WITHOUT ROWID",
    "CREATE INDEX IF NOT EXISTS kills_day_seen_day ON kills_day_seen (day)",
    // 联盟进出（intel.rs）：打开过的联盟、每天的军团名单、军团联盟记录缓存和待取队列
    "CREATE TABLE IF NOT EXISTS intel_watch (alliance_id INTEGER PRIMARY KEY, added_at INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS intel_snapshot (alliance_id INTEGER NOT NULL, day INTEGER NOT NULL, corps TEXT NOT NULL, PRIMARY KEY (alliance_id, day))",
    "CREATE TABLE IF NOT EXISTS intel_corp_history (corp_id INTEGER PRIMARY KEY, history TEXT NOT NULL, fetched_at INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS intel_queue (corp_id INTEGER PRIMARY KEY, queued_at INTEGER NOT NULL, fails INTEGER NOT NULL DEFAULT 0, next_try INTEGER NOT NULL DEFAULT 0)",
    "CREATE TABLE IF NOT EXISTS kills_system_stat (first_day INTEGER NOT NULL, system_id INTEGER NOT NULL, residents INTEGER NOT NULL, computed_at INTEGER NOT NULL, PRIMARY KEY (first_day, system_id)) WITHOUT ROWID",
];

/// 一份保存的战报快照。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShareRecord {
    pub code: String,
    pub created_at: i64,
    pub kill_count: i64,
    /// 前端给的 JSON 原文
    pub state: String,
    pub kill_ids: Vec<i64>,
}

/// `kills_days` 的一行：某个 UTC 日的归档与对账记录。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct DayRecord {
    /// EVE Ref 归档文件大小
    pub size: i64,
    pub complete: bool,
    /// 上次对账时库里这一天的击杀数
    pub kills: i64,
    /// 上次读到的 zKill（R2Z2）当日总数，没读过为 0
    pub zkill: i64,
    /// 上次取 R2Z2 当日索引的时间（秒），没取过为 0
    pub zindex_at: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EntityKind {
    Character,
    Corporation,
    Alliance,
}

impl EntityKind {
    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "character" => Some(Self::Character),
            "corporation" => Some(Self::Corporation),
            "alliance" => Some(Self::Alliance),
            _ => None,
        }
    }

    fn victim_column(self) -> &'static str {
        match self {
            Self::Character => "victim_character",
            Self::Corporation => "victim_corporation",
            Self::Alliance => "victim_alliance",
        }
    }

    fn attacker_column(self) -> &'static str {
        match self {
            Self::Character => "character_id",
            Self::Corporation => "corporation_id",
            Self::Alliance => "alliance_id",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Side {
    Both,
    Kills,
    Losses,
}

/// 实体查询的筛选：哪一侧，以及可选的只要某艘船。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EntityFilter {
    pub side: Side,
    /// 只要该实体用这个舰船类型出手的击杀、和丢了这艘船的损失
    pub ship: Option<i64>,
}

impl From<Side> for EntityFilter {
    fn from(side: Side) -> Self {
        Self { side, ship: None }
    }
}

pub struct KillsDb {
    pub(crate) pool: SqlitePool,
    schema: OnceCell<()>,
    /// 内存库（测试用）：连接被丢弃（比如查询被取消）后重新连上的是一个空库，
    /// 所以另外开一个连接占着共享缓存的库，库才不会随池里的连接消失。
    memory: Option<(
        SqliteConnectOptions,
        tokio::sync::Mutex<Option<SqliteConnection>>,
    )>,
}

static MEMORY_DBS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// 归档回填每个事务写多少条。
const ARCHIVE_BATCH: usize = 500;

const KILL_COLUMNS: &str = "kill_id, hash, ts, system_id, victim_character, victim_corporation, victim_alliance, victim_ship, damage_taken, total_value, points, npc, solo, awox, location_id, pos_x, pos_y, pos_z, labels, has_zkb, items, victim_faction";

impl KillsDb {
    /// 连接到数据目录下的 `kills.db`；连接是惰性的，表结构在第一次使用时建立。
    pub fn open(data_dir: &str) -> Self {
        let _ = std::fs::create_dir_all(data_dir);
        let path = Path::new(data_dir).join("kills.db");
        let options = SqliteConnectOptions::new()
            .filename(path)
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Normal)
            .busy_timeout(Duration::from_secs(30));
        Self::from_options(options, 4)
    }

    /// 内存库（测试用）：每个实例一个命名的共享缓存库，池里只开一个连接，
    /// 另有一个连接在第一次使用时打开并一直占着，防止库在池里的连接被丢弃时消失。
    pub fn in_memory() -> Self {
        let id = MEMORY_DBS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let url = format!(
            "sqlite:file:kills_mem_{}_{id}?mode=memory&cache=shared",
            std::process::id()
        );
        let options = SqliteConnectOptions::from_str(&url).expect("valid sqlite url");
        let mut db = Self::from_options(options.clone(), 1);
        db.memory = Some((options, tokio::sync::Mutex::new(None)));
        db
    }

    fn from_options(options: SqliteConnectOptions, connections: u32) -> Self {
        let pool = SqlitePoolOptions::new()
            .max_connections(connections)
            .connect_lazy_with(options);
        Self {
            pool,
            schema: OnceCell::new(),
            memory: None,
        }
    }

    pub async fn ready(&self) -> Result<(), sqlx::Error> {
        self.schema
            .get_or_try_init(|| async {
                if let Some((options, keeper)) = &self.memory {
                    let mut keeper = keeper.lock().await;
                    if keeper.is_none() {
                        *keeper = Some(SqliteConnection::connect_with(options).await?);
                    }
                }
                let mut tx = self.pool.begin().await?;
                for statement in SCHEMA {
                    sqlx::query(*statement).execute(&mut *tx).await?;
                }
                // 旧库没有 has_zkb 列：补上（旧数据都来自 R2Z2，有 zkb）
                let columns = sqlx::query("PRAGMA table_info(kills_kill)")
                    .fetch_all(&mut *tx)
                    .await?;
                if !columns
                    .iter()
                    .any(|column| column.get::<String, _>(1) == "has_zkb")
                {
                    sqlx::query(
                        "ALTER TABLE kills_kill ADD COLUMN has_zkb INTEGER NOT NULL DEFAULT 1",
                    )
                    .execute(&mut *tx)
                    .await?;
                }
                // 旧库没有 items 列：补上。归档来源的击杀当时没存物品，清掉让回填重新来一遍
                if !columns
                    .iter()
                    .any(|column| column.get::<String, _>(1) == "items")
                {
                    sqlx::query("ALTER TABLE kills_kill ADD COLUMN items TEXT")
                        .execute(&mut *tx)
                        .await?;
                    sqlx::query("DELETE FROM kills_attacker WHERE kill_id IN (SELECT kill_id FROM kills_kill WHERE has_zkb = 0)")
                        .execute(&mut *tx)
                        .await?;
                    sqlx::query("DELETE FROM kills_kill WHERE has_zkb = 0")
                        .execute(&mut *tx)
                        .await?;
                    sqlx::query("DELETE FROM kills_days")
                        .execute(&mut *tx)
                        .await?;
                }
                // 旧库没有懒加载 zkb 用的两列：登记时间、下次可重试时间
                if !columns
                    .iter()
                    .any(|column| column.get::<String, _>(1) == "zkb_wanted")
                {
                    sqlx::query(
                        "ALTER TABLE kills_kill ADD COLUMN zkb_wanted INTEGER NOT NULL DEFAULT 0",
                    )
                    .execute(&mut *tx)
                    .await?;
                }
                // 各查各的列，以前被中断、只补了一列的库也能补齐
                if !columns
                    .iter()
                    .any(|column| column.get::<String, _>(1) == "zkb_next_try")
                {
                    sqlx::query(
                        "ALTER TABLE kills_kill ADD COLUMN zkb_next_try INTEGER NOT NULL DEFAULT 0",
                    )
                    .execute(&mut *tx)
                    .await?;
                }
                // 分享图是后加的列：旧库补上（旧快照没有图）
                let share_columns = sqlx::query("PRAGMA table_info(kills_share)")
                    .fetch_all(&mut *tx)
                    .await?;
                if !share_columns
                    .iter()
                    .any(|column| column.get::<String, _>(1) == "image")
                {
                    sqlx::query("ALTER TABLE kills_share ADD COLUMN image BLOB")
                        .execute(&mut *tx)
                        .await?;
                }
                // 旧库的 kills_days 没有 zKill 当日总数、上次取 zKill 索引的时间两列：补上，不清表
                let day_columns = sqlx::query("PRAGMA table_info(kills_days)")
                    .fetch_all(&mut *tx)
                    .await?;
                if !day_columns
                    .iter()
                    .any(|column| column.get::<String, _>(1) == "zkill")
                {
                    sqlx::query("ALTER TABLE kills_days ADD COLUMN zkill INTEGER NOT NULL DEFAULT 0")
                        .execute(&mut *tx)
                        .await?;
                }
                if !day_columns
                    .iter()
                    .any(|column| column.get::<String, _>(1) == "zindex_at")
                {
                    sqlx::query(
                        "ALTER TABLE kills_days ADD COLUMN zindex_at INTEGER NOT NULL DEFAULT 0",
                    )
                    .execute(&mut *tx)
                    .await?;
                }
                // 原文和势力是后加的列：补上，并让归档回填把每一天重新写一遍
                if !columns.iter().any(|column| column.get::<String, _>(1) == "raw") {
                    for statement in [
                        "ALTER TABLE kills_kill ADD COLUMN raw BLOB",
                        "ALTER TABLE kills_kill ADD COLUMN victim_faction INTEGER",
                        "ALTER TABLE kills_kill ADD COLUMN has_esi INTEGER NOT NULL DEFAULT 0",
                        "ALTER TABLE kills_kill ADD COLUMN raw_next_try INTEGER NOT NULL DEFAULT 0",
                        "ALTER TABLE kills_attacker ADD COLUMN faction_id INTEGER",
                    ] {
                        sqlx::query(statement).execute(&mut *tx).await?;
                    }
                    sqlx::query("UPDATE kills_days SET complete = 0, size = ?")
                        .bind(REBUILD_SIZE)
                        .execute(&mut *tx)
                        .await?;
                    sqlx::query("INSERT INTO kills_state (key, value) VALUES (?, 1) ON CONFLICT(key) DO UPDATE SET value = 1")
                        .bind(RAW_REBUILD_KEY)
                        .execute(&mut *tx)
                        .await?;
                }
                sqlx::query("CREATE INDEX IF NOT EXISTS kills_kill_no_raw ON kills_kill (kill_id) WHERE has_esi = 0")
                    .execute(&mut *tx)
                    .await?;
                sqlx::query("CREATE INDEX IF NOT EXISTS kills_kill_zkb_wanted ON kills_kill (zkb_wanted) WHERE has_zkb = 0 AND zkb_wanted > 0")
                    .execute(&mut *tx)
                    .await?;
                tx.commit().await?;
                Ok::<(), sqlx::Error>(())
            })
            .await
            .map(|_| ())
    }

    /// 写入一封击杀；已存在（同一封被重新处理）返回 false。
    pub async fn insert(&self, entry: &R2z2Entry) -> Result<bool, sqlx::Error> {
        self.ready().await?;
        let mut transaction = self.pool.begin().await?;
        let inserted = insert_in(
            &mut transaction,
            entry.killmail_id,
            &entry.hash,
            &entry.esi,
            Some(&entry.zkb),
            Some(("r2z2", &entry.raw)),
        )
        .await?;
        transaction.commit().await?;
        Ok(inserted)
    }

    /// 一次事务写入一批来自 EVE Ref 归档的击杀（没有 zkb）；返回新增条数，已有的不动。
    pub async fn insert_archive(&self, kills: &[ArchiveKill]) -> Result<u64, sqlx::Error> {
        self.ready().await?;
        // 分成小事务：一天两万条一个事务会长时间占着写锁，实时采集写不进去；
        // 重启时已提交的批次保留，没写完的这一天不会被标成完整，下次重来（INSERT OR IGNORE，重复写无害）。
        let mut added = 0;
        for batch in kills.chunks(ARCHIVE_BATCH) {
            let mut transaction = self.pool.begin().await?;
            for kill in batch {
                let raw = archive_parts(kill);
                if insert_in(
                    &mut transaction,
                    kill.killmail_id,
                    "",
                    &kill.esi,
                    None,
                    Some(("everef", &raw)),
                )
                .await?
                {
                    added += 1;
                }
            }
            transaction.commit().await?;
        }
        Ok(added)
    }

    /// 写入一批对账补回的击杀：和归档一样没有 zkb，但带 R2Z2 索引给的 hash；已有的不动。
    pub async fn insert_reconciled(
        &self,
        kills: &[(String, ArchiveKill)],
    ) -> Result<u64, sqlx::Error> {
        self.ready().await?;
        let mut added = 0;
        for batch in kills.chunks(ARCHIVE_BATCH) {
            let mut transaction = self.pool.begin().await?;
            for (hash, kill) in batch {
                let raw = archive_parts(kill);
                if insert_in(
                    &mut transaction,
                    kill.killmail_id,
                    hash,
                    &kill.esi,
                    None,
                    Some(("esi", &raw)),
                )
                .await?
                {
                    added += 1;
                }
            }
            transaction.commit().await?;
        }
        Ok(added)
    }

    /// 库里时间在 [from, to) 之间的击杀数。
    pub async fn count_between(&self, from: i64, to: i64) -> Result<i64, sqlx::Error> {
        self.ready().await?;
        let row = sqlx::query("SELECT COUNT(*) FROM kills_kill WHERE ts >= ? AND ts < ?")
            .bind(from)
            .bind(to)
            .fetch_one(&self.pool)
            .await?;
        Ok(row.get(0))
    }

    /// 库里时间在 [from, to) 之间的击杀 id。
    pub async fn ids_between(
        &self,
        from: i64,
        to: i64,
    ) -> Result<std::collections::HashSet<i64>, sqlx::Error> {
        self.ready().await?;
        let rows = sqlx::query("SELECT kill_id FROM kills_kill WHERE ts >= ? AND ts < ?")
            .bind(from)
            .bind(to)
            .fetch_all(&self.pool)
            .await?;
        Ok(rows.iter().map(|row| row.get::<i64, _>(0)).collect())
    }

    /// 实时采集跳过了一个缺失的序号；累计次数。
    pub async fn add_hole_skipped(&self) -> Result<(), sqlx::Error> {
        self.ready().await?;
        sqlx::query("INSERT INTO kills_state (key, value) VALUES ('holes_skipped', 1) ON CONFLICT(key) DO UPDATE SET value = value + 1")
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn last_sequence(&self) -> Result<i64, sqlx::Error> {
        self.ready().await?;
        let row = sqlx::query("SELECT value FROM kills_state WHERE key = 'sequence'")
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.map_or(0, |row| row.get::<i64, _>(0)))
    }

    pub async fn set_last_sequence(&self, sequence: i64) -> Result<(), sqlx::Error> {
        self.ready().await?;
        sqlx::query("INSERT INTO kills_state (key, value) VALUES ('sequence', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
            .bind(sequence)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// 某天归档的记录：(文件大小, 是否完整)。
    pub async fn day_state(&self, day: &str) -> Result<Option<(i64, bool)>, sqlx::Error> {
        self.ready().await?;
        let row = sqlx::query("SELECT size, complete FROM kills_days WHERE day = ?")
            .bind(day)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.map(|row| (row.get::<i64, _>(0), row.get::<bool, _>(1))))
    }

    /// 某天的完整记录。
    pub async fn day_record(&self, day: &str) -> Result<Option<DayRecord>, sqlx::Error> {
        self.ready().await?;
        let row = sqlx::query(
            "SELECT size, complete, kills, zkill, zindex_at FROM kills_days WHERE day = ?",
        )
        .bind(day)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|row| DayRecord {
            size: row.get(0),
            complete: row.get(1),
            kills: row.get(2),
            zkill: row.get(3),
            zindex_at: row.get(4),
        }))
    }

    /// 记过的所有天（`YYYY-MM-DD`）。
    pub async fn recorded_days(&self) -> Result<Vec<String>, sqlx::Error> {
        self.ready().await?;
        let rows = sqlx::query("SELECT day FROM kills_days ORDER BY day DESC")
            .fetch_all(&self.pool)
            .await?;
        Ok(rows.iter().map(|row| row.get::<String, _>(0)).collect())
    }

    pub async fn record_day(
        &self,
        day: &str,
        size: i64,
        complete: bool,
        kills: i64,
    ) -> Result<(), sqlx::Error> {
        self.ready().await?;
        sqlx::query("INSERT INTO kills_days (day, size, complete, kills, at) VALUES (?,?,?,?,?) ON CONFLICT(day) DO UPDATE SET size = excluded.size, complete = excluded.complete, kills = excluded.kills, at = excluded.at")
            .bind(day)
            .bind(size)
            .bind(complete)
            .bind(kills)
            .bind(now_secs())
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// 对账结果：除了 `record_day` 的内容，还记 zKill 当日总数；`zindex_at` 为 0 时保留原来的取索引时间。
    pub async fn record_reconciled_day(
        &self,
        day: &str,
        record: &DayRecord,
    ) -> Result<(), sqlx::Error> {
        self.ready().await?;
        sqlx::query("INSERT INTO kills_days (day, size, complete, kills, at, zkill, zindex_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(day) DO UPDATE SET size = excluded.size, complete = excluded.complete, kills = excluded.kills, at = excluded.at, zkill = excluded.zkill, zindex_at = CASE WHEN excluded.zindex_at > 0 THEN excluded.zindex_at ELSE zindex_at END")
            .bind(day)
            .bind(record.size)
            .bind(record.complete)
            .bind(record.kills)
            .bind(now_secs())
            .bind(record.zkill)
            .bind(record.zindex_at)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    async fn complete_days(&self) -> Result<std::collections::HashSet<String>, sqlx::Error> {
        self.ready().await?;
        let rows = sqlx::query("SELECT day FROM kills_days WHERE complete = 1")
            .fetch_all(&self.pool)
            .await?;
        Ok(rows.iter().map(|row| row.get::<String, _>(0)).collect())
    }

    /// R2Z2 要求我们等到这个时刻（unix 秒）之前别再请求；存在库里，容器重启后接着等，
    /// 不会一重启就又去敲一遍把封禁时间续上。
    pub async fn blocked_until(&self) -> Result<i64, sqlx::Error> {
        Ok(self.state_value("r2z2_blocked_until").await?.unwrap_or(0))
    }

    pub async fn set_blocked_until(&self, until: i64) -> Result<(), sqlx::Error> {
        self.set_state_value("r2z2_blocked_until", until).await
    }

    pub async fn state_i64(&self, key: &str) -> Result<Option<i64>, sqlx::Error> {
        self.state_value(key).await
    }

    pub async fn set_state_i64(&self, key: &str, value: i64) -> Result<(), sqlx::Error> {
        self.set_state_value(key, value).await
    }

    /// 登记想要这些击杀的 zkb：只动还没有 zkb 的。返回库里有的条数和其中仍缺 zkb 的条数。
    pub async fn want_zkb(&self, ids: &[i64], now: i64) -> Result<ZkbWanted, sqlx::Error> {
        self.ready().await?;
        let mut wanted = ZkbWanted::default();
        for chunk in ids.chunks(500) {
            let marks = vec!["?"; chunk.len()].join(",");
            let update_sql = format!(
                "UPDATE kills_kill SET zkb_wanted = ? WHERE has_zkb = 0 AND kill_id IN ({marks})"
            );
            let mut update = sqlx::query(sqlx::AssertSqlSafe(update_sql.as_str())).bind(now);
            for id in chunk {
                update = update.bind(id);
            }
            update.execute(&self.pool).await?;
            let count_sql = format!(
                "SELECT COUNT(*), COALESCE(SUM(has_zkb = 0), 0) FROM kills_kill WHERE kill_id IN ({marks})"
            );
            let mut count = sqlx::query(sqlx::AssertSqlSafe(count_sql.as_str()));
            for id in chunk {
                count = count.bind(id);
            }
            let row = count.fetch_one(&self.pool).await?;
            wanted.known += row.get::<i64, _>(0);
            wanted.pending += row.get::<i64, _>(1);
        }
        Ok(wanted)
    }

    /// 该去 zKill 取 zkb 的击杀，按优先级：最近登记的优先，跳过还没到重试时间的。(id, 击杀时间)。
    pub async fn wanted_queue(&self, now: i64, ttl: i64) -> Result<Vec<(i64, i64)>, sqlx::Error> {
        self.ready().await?;
        let rows = sqlx::query(
            "SELECT kill_id, ts FROM kills_kill WHERE has_zkb = 0 AND zkb_wanted > ? AND zkb_next_try <= ? ORDER BY zkb_wanted DESC, kill_id DESC LIMIT 20000",
        )
        .bind(now - ttl)
        .bind(now)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows
            .iter()
            .map(|row| (row.get::<i64, _>(0), row.get::<i64, _>(1)))
            .collect())
    }

    /// 用 zKill 的回答补上这封击杀的 zkb；只改 zkb 相关的列，已经有 zkb 的不动。
    pub async fn fill_zkb(
        &self,
        kill_id: i64,
        hash: &str,
        zkb: &ZkbInput,
    ) -> Result<bool, sqlx::Error> {
        self.ready().await?;
        let done = sqlx::query(
            "UPDATE kills_kill SET total_value = ?, points = ?, npc = ?, solo = ?, awox = ?, location_id = ?, labels = ?, hash = CASE WHEN hash = '' THEN ? ELSE hash END, has_zkb = 1, zkb_wanted = 0 WHERE kill_id = ? AND has_zkb = 0",
        )
        .bind(zkb.total_value)
        .bind(zkb.points)
        .bind(zkb.npc)
        .bind(zkb.solo)
        .bind(zkb.awox)
        .bind(zkb.location_id)
        .bind(serde_json::to_string(&zkb.labels).unwrap_or_else(|_| "[]".to_owned()))
        .bind(hash)
        .bind(kill_id)
        .execute(&self.pool)
        .await?;
        if let Some(raw) = &zkb.raw {
            let mut transaction = self.pool.begin().await?;
            let parts = RawParts {
                zkb: Some(raw.clone()),
                ..RawParts::default()
            };
            merge_raw(&mut transaction, kill_id, "zkill", &parts).await?;
            transaction.commit().await?;
        }
        Ok(done.rows_affected() > 0)
    }

    pub async fn system_of(&self, kill_id: i64) -> Result<Option<i64>, sqlx::Error> {
        self.ready().await?;
        let row = sqlx::query("SELECT system_id FROM kills_kill WHERE kill_id = ?")
            .bind(kill_id)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.map(|row| row.get::<i64, _>(0)))
    }

    /// 某星系 `[from, to)` 里此刻该补 zkb 的击杀：(id, 击杀时间)。
    pub async fn wanted_in(
        &self,
        system: i64,
        from: i64,
        to: i64,
        now: i64,
        ttl: i64,
    ) -> Result<Vec<(i64, i64)>, sqlx::Error> {
        self.ready().await?;
        let rows = sqlx::query(
            "SELECT kill_id, ts FROM kills_kill WHERE system_id = ? AND ts >= ? AND ts < ? AND has_zkb = 0 AND zkb_wanted > ? AND zkb_next_try <= ?",
        )
        .bind(system)
        .bind(from)
        .bind(to)
        .bind(now - ttl)
        .bind(now)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows
            .iter()
            .map(|row| (row.get::<i64, _>(0), row.get::<i64, _>(1)))
            .collect())
    }

    /// 某星系 `[from, to)` 里每封击杀的参与实体，用来数批量查询要翻几页。
    pub async fn local_kills(
        &self,
        system: i64,
        from: i64,
        to: i64,
    ) -> Result<HashMap<i64, LocalKill>, sqlx::Error> {
        self.ready().await?;
        let mut kills: HashMap<i64, LocalKill> = HashMap::new();
        let rows = sqlx::query(
            "SELECT kill_id, ts, victim_alliance, victim_corporation, victim_character, victim_ship FROM kills_kill WHERE system_id = ? AND ts >= ? AND ts < ?",
        )
        .bind(system)
        .bind(from)
        .bind(to)
        .fetch_all(&self.pool)
        .await?;
        for row in rows {
            let kill = kills.entry(row.get(0)).or_default();
            kill.ts = row.get(1);
            add_named(&mut kill.named, row.get(2), row.get(3), row.get(4));
            kill.named.insert(Entity::ShipType(row.get(5)));
        }
        let rows = sqlx::query(
            "SELECT a.kill_id, a.alliance_id, a.corporation_id, a.character_id, a.ship_type_id FROM kills_kill k JOIN kills_attacker a ON a.kill_id = k.kill_id WHERE k.system_id = ? AND k.ts >= ? AND k.ts < ?",
        )
        .bind(system)
        .bind(from)
        .bind(to)
        .fetch_all(&self.pool)
        .await?;
        for row in rows {
            let Some(kill) = kills.get_mut(&row.get::<i64, _>(0)) else {
                continue;
            };
            add_named(&mut kill.named, row.get(1), row.get(2), row.get(3));
            if let Some(ship) = row.get::<Option<i64>, _>(4) {
                kill.attacker_ships.insert(ship);
            }
        }
        Ok(kills)
    }

    /// 记一次批量请求。
    pub async fn count_batch_fetch(&self) -> Result<(), sqlx::Error> {
        self.add_state(BATCH_FETCHES_KEY, 1).await
    }

    /// 一次批量查询超时或出错，`kills` 封改走逐封。
    pub async fn count_slow_batch(&self, kills: usize) -> Result<(), sqlx::Error> {
        self.add_state(SLOW_QUERIES_KEY, 1).await?;
        self.add_state(SLOW_KILLS_KEY, i64::try_from(kills).unwrap_or(i64::MAX))
            .await
    }

    /// 改走逐封的击杀又补上了几封。
    pub async fn count_slow_filled(&self, kills: usize) -> Result<(), sqlx::Error> {
        if kills == 0 {
            return Ok(());
        }
        self.add_state(SLOW_FILLED_KEY, i64::try_from(kills).unwrap_or(i64::MAX))
            .await
    }

    pub async fn set_retry_pending(&self, count: usize) -> Result<(), sqlx::Error> {
        self.set_state_i64(RETRY_PENDING_KEY, i64::try_from(count).unwrap_or(i64::MAX))
            .await
    }

    async fn add_state(&self, key: &str, amount: i64) -> Result<(), sqlx::Error> {
        self.ready().await?;
        sqlx::query("INSERT INTO kills_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = value + excluded.value")
            .bind(key)
            .bind(amount)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// 批量查询带回的击杀入库：缺 zkb 的补上，库里没有的新插入，原文只补缺的部分。
    /// 返回 (补到 zkb 的封数, 新插入的封数)。
    pub async fn save_batch(&self, entries: &[BatchEntry]) -> Result<(i64, i64), sqlx::Error> {
        self.ready().await?;
        let (mut filled, mut inserted) = (0, 0);
        // 先读后写：开头就拿写锁，让 busy_timeout 生效；否则中途别处写过就直接报 database is locked
        let mut transaction = self.pool.begin_with("BEGIN IMMEDIATE").await?;
        for entry in entries {
            let stored: Option<(bool, bool)> =
                sqlx::query("SELECT has_zkb, has_esi FROM kills_kill WHERE kill_id = ?")
                    .bind(entry.killmail_id)
                    .fetch_optional(&mut *transaction)
                    .await?
                    .map(|row| (row.get(0), row.get(1)));
            let had_zkb = stored.map(|(zkb, _)| zkb);
            // 已经有原文的不再带上 zKill 这份：它的字段、小数位和攻击者顺序和别的来源不一样，
            // 比对只会把同一封当成两份原文存下来
            let has_esi = stored.is_some_and(|(_, esi)| esi);
            let parts = RawParts {
                esi: entry
                    .esi
                    .as_ref()
                    .filter(|_| !has_esi)
                    .map(|(_, raw)| raw.clone()),
                zkb: entry.zkb.raw.clone(),
                ..RawParts::default()
            };
            if let Some((esi, _)) = &entry.esi {
                insert_in(
                    &mut transaction,
                    entry.killmail_id,
                    &entry.hash,
                    esi,
                    Some(&entry.zkb),
                    Some(("zkill", &parts)),
                )
                .await?;
            } else if had_zkb.is_some() {
                sqlx::query("UPDATE kills_kill SET total_value = ?, points = ?, npc = ?, solo = ?, awox = ?, location_id = ?, labels = ?, has_zkb = 1, zkb_wanted = 0 WHERE kill_id = ? AND has_zkb = 0")
                    .bind(entry.zkb.total_value)
                    .bind(entry.zkb.points)
                    .bind(entry.zkb.npc)
                    .bind(entry.zkb.solo)
                    .bind(entry.zkb.awox)
                    .bind(entry.zkb.location_id)
                    .bind(serde_json::to_string(&entry.zkb.labels).unwrap_or_else(|_| "[]".to_owned()))
                    .bind(entry.killmail_id)
                    .execute(&mut *transaction)
                    .await?;
                merge_raw(&mut transaction, entry.killmail_id, "zkill", &parts).await?;
            }
            if had_zkb.is_some() {
                sqlx::query("UPDATE kills_kill SET hash = ? WHERE kill_id = ? AND hash = ''")
                    .bind(&entry.hash)
                    .bind(entry.killmail_id)
                    .execute(&mut *transaction)
                    .await?;
            }
            match had_zkb {
                Some(false) => filled += 1,
                None if entry.esi.is_some() => inserted += 1,
                _ => {}
            }
        }
        transaction.commit().await?;
        self.add_state(BATCH_FILLED_KEY, filled).await?;
        self.add_state(BATCH_INSERTED_KEY, inserted).await?;
        Ok((filled, inserted))
    }

    /// 某封击杀存下的原文（解压后）。
    pub async fn raw(&self, kill_id: i64) -> Result<Option<Aggregate>, sqlx::Error> {
        self.ready().await?;
        let row = sqlx::query("SELECT raw FROM kills_kill WHERE kill_id = ?")
            .bind(kill_id)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row
            .and_then(|row| row.get::<Option<Vec<u8>>, _>(0))
            .and_then(|bytes| Aggregate::decompress(&bytes).ok()))
    }

    /// 下一封该向 ESI 补原文的击杀：(id, hash)；没有 hash 的跳过，等归档。
    pub async fn next_without_raw(&self, now: i64) -> Result<Option<(i64, String)>, sqlx::Error> {
        self.ready().await?;
        let row = sqlx::query("SELECT kill_id, hash FROM kills_kill WHERE has_esi = 0 AND hash != '' AND raw_next_try <= ? ORDER BY kill_id DESC LIMIT 1")
            .bind(now)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.map(|row| (row.get(0), row.get(1))))
    }

    pub async fn retry_raw_after(&self, kill_id: i64, at: i64) -> Result<(), sqlx::Error> {
        self.ready().await?;
        sqlx::query("UPDATE kills_kill SET raw_next_try = ? WHERE kill_id = ?")
            .bind(at)
            .bind(kill_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// 归档回填还没把历史原文写完。
    pub async fn raw_rebuild_pending(&self) -> Result<bool, sqlx::Error> {
        Ok(self.state_value(RAW_REBUILD_KEY).await? == Some(1))
    }

    /// 还等着重新下载归档的天。
    pub async fn rebuild_days(&self) -> Result<Vec<String>, sqlx::Error> {
        self.ready().await?;
        let rows = sqlx::query("SELECT day FROM kills_days WHERE size = ? ORDER BY day DESC")
            .bind(REBUILD_SIZE)
            .fetch_all(&self.pool)
            .await?;
        Ok(rows.iter().map(|row| row.get::<String, _>(0)).collect())
    }

    pub async fn set_doc(&self, key: &str, value: &str, now: i64) -> Result<(), sqlx::Error> {
        self.ready().await?;
        sqlx::query("INSERT INTO kills_doc (key, value, fetched_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, fetched_at = excluded.fetched_at")
            .bind(key)
            .bind(value)
            .bind(now)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// (内容, 取得时间)
    pub async fn doc(&self, key: &str) -> Result<Option<(String, i64)>, sqlx::Error> {
        self.ready().await?;
        let row = sqlx::query("SELECT value, fetched_at FROM kills_doc WHERE key = ?")
            .bind(key)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.map(|row| (row.get(0), row.get(1))))
    }

    /// 这封暂时取不到（zKill 还没有、或出错）：到 `at`（秒）之前不再试。
    pub async fn retry_zkb_after(&self, kill_id: i64, at: i64) -> Result<(), sqlx::Error> {
        self.ready().await?;
        sqlx::query("UPDATE kills_kill SET zkb_next_try = ? WHERE kill_id = ?")
            .bind(at)
            .bind(kill_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// 还在排队等取 zkb 的击杀数。
    pub async fn zkb_queue_len(&self, now: i64, ttl: i64) -> Result<i64, sqlx::Error> {
        self.ready().await?;
        let row =
            sqlx::query("SELECT COUNT(*) FROM kills_kill WHERE has_zkb = 0 AND zkb_wanted > ?")
                .bind(now - ttl)
                .fetch_one(&self.pool)
                .await?;
        Ok(row.get(0))
    }

    async fn count(&self, sql: &'static str) -> Result<i64, sqlx::Error> {
        Ok(sqlx::query(sql)
            .fetch_one(&self.pool)
            .await?
            .get::<i64, _>(0))
    }

    async fn state_value(&self, key: &str) -> Result<Option<i64>, sqlx::Error> {
        self.ready().await?;
        let row = sqlx::query("SELECT value FROM kills_state WHERE key = ?")
            .bind(key)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.map(|row| row.get::<i64, _>(0)))
    }

    async fn set_state_value(&self, key: &str, value: i64) -> Result<(), sqlx::Error> {
        self.ready().await?;
        sqlx::query("INSERT INTO kills_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
            .bind(key)
            .bind(value)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// 还没记录覆盖起点时，把它定在 `now`（保守：此前的数据不保证完整）。
    pub async fn ensure_coverage(&self, now: i64) -> Result<(), sqlx::Error> {
        if self.state_value("coverage_from").await?.is_none() {
            self.set_state_value("coverage_from", now).await?;
        }
        Ok(())
    }

    /// 序号断档、跳过了一段时，覆盖起点重置为 `now`。
    pub async fn reset_coverage(&self, now: i64) -> Result<(), sqlx::Error> {
        self.set_state_value("coverage_from", now).await
    }

    pub async fn mark_caught_up(&self, now: i64) -> Result<(), sqlx::Error> {
        self.set_state_value("caught_up_at", now).await
    }

    async fn load(
        &self,
        rows: Vec<sqlx::sqlite::SqliteRow>,
        limit: i64,
    ) -> Result<KillList, sqlx::Error> {
        let truncated = i64::try_from(rows.len()).unwrap_or(i64::MAX) > limit;
        let rows: Vec<_> = rows
            .into_iter()
            .take(usize::try_from(limit).unwrap_or(usize::MAX))
            .collect();
        let mut kills: Vec<Kill> = rows.iter().map(kill_from_row).collect();

        let mut attackers: HashMap<i64, Vec<KillAttacker>> = HashMap::new();
        for chunk in kills.chunks(500) {
            let marks = vec!["?"; chunk.len()].join(",");
            let sql = format!("SELECT kill_id, character_id, corporation_id, alliance_id, ship_type_id, damage_done, final_blow, faction_id FROM kills_attacker WHERE kill_id IN ({marks}) ORDER BY rowid");
            let mut query = sqlx::query(sqlx::AssertSqlSafe(sql.as_str()));
            for kill in chunk {
                query = query.bind(kill.killmail_id);
            }
            for row in query.fetch_all(&self.pool).await? {
                attackers.entry(row.get(0)).or_default().push(KillAttacker {
                    character_id: row.get(1),
                    corporation_id: row.get(2),
                    alliance_id: row.get(3),
                    ship_type_id: row.get(4),
                    damage_done: row.get(5),
                    final_blow: row.get(6),
                    faction_id: row.get(7),
                });
            }
        }
        for kill in &mut kills {
            kill.attackers = attackers.remove(&kill.killmail_id).unwrap_or_default();
        }
        Ok(KillList { kills, truncated })
    }

    /// 某星系在时间窗口内的击杀（按时间升序）。
    pub async fn window(
        &self,
        system: i64,
        from: i64,
        to: i64,
        limit: i64,
    ) -> Result<KillList, sqlx::Error> {
        self.ready().await?;
        let limit = limit.clamp(1, MAX_RESULT);
        let rows = sqlx::query(sqlx::AssertSqlSafe(format!(
            "SELECT {KILL_COLUMNS} FROM kills_kill WHERE system_id = ? AND ts >= ? AND ts <= ? ORDER BY ts ASC, kill_id ASC LIMIT ?"
        )))
        .bind(system)
        .bind(from)
        .bind(to)
        .bind(limit + 1)
        .fetch_all(&self.pool)
        .await?;
        self.load(rows, limit).await
    }

    /// 时间窗口 `[from, to]` 内按星系汇总。指定走时间索引：按星系索引分组要扫全表。
    pub async fn heat(&self, from: i64, to: i64) -> Result<Vec<KillHeatSystem>, sqlx::Error> {
        self.ready().await?;
        let rows = sqlx::query(
            "SELECT system_id, COUNT(*), SUM(npc != 0), SUM(victim_ship IN (670, 33328)), TOTAL(total_value), \
             SUM(victim_faction IS NOT NULL AND victim_character IS NOT NULL AND victim_ship NOT IN (670, 33328)) \
             FROM kills_kill INDEXED BY kills_kill_ts WHERE ts >= ? AND ts <= ? GROUP BY system_id ORDER BY system_id",
        )
        .bind(from)
        .bind(to)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows
            .iter()
            .map(|row| KillHeatSystem {
                system_id: row.get(0),
                kills: row.get(1),
                npc_kills: row.get(2),
                pod_kills: row.get(3),
                value: row.get(4),
                militia_kills: row.get(5),
            })
            .collect())
    }

    /// 某个角色/军团/联盟在时间窗口内的击杀和损失。
    pub async fn entity(
        &self,
        kind: EntityKind,
        id: i64,
        filter: impl Into<EntityFilter>,
        from: i64,
        to: i64,
        limit: i64,
    ) -> Result<KillList, sqlx::Error> {
        let EntityFilter { side, ship } = filter.into();
        self.ready().await?;
        let limit = limit.clamp(1, MAX_RESULT);
        // 指定舰船：受害者只算丢了这艘船的，攻击者只算该实体用这艘船出手的
        let (victim_ship, attacker_ship) = if ship.is_some() {
            (" AND victim_ship = ?5", " AND ship_type_id = ?5")
        } else {
            ("", "")
        };
        let victim = format!("{} = ?1{victim_ship}", kind.victim_column());
        let attacker = format!(
            "kill_id IN (SELECT kill_id FROM kills_attacker WHERE {} = ?1{attacker_ship})",
            kind.attacker_column()
        );
        let condition = match side {
            Side::Both => format!("({victim} OR {attacker})"),
            Side::Kills => attacker,
            Side::Losses => victim,
        };
        let mut query = sqlx::query(sqlx::AssertSqlSafe(format!(
            "SELECT {KILL_COLUMNS} FROM kills_kill WHERE {condition} AND ts >= ?2 AND ts <= ?3 ORDER BY ts ASC, kill_id ASC LIMIT ?4"
        )))
        .bind(id)
        .bind(from)
        .bind(to)
        .bind(limit + 1);
        if let Some(ship) = ship {
            query = query.bind(ship);
        }
        let rows = query.fetch_all(&self.pool).await?;
        self.load(rows, limit).await
    }

    /// 给这个实体丢的那些击杀补上装配（从原文解析）；没有原文的保持不带。
    pub async fn attach_fits(
        &self,
        kind: EntityKind,
        id: i64,
        kills: &mut [Kill],
    ) -> Result<(), sqlx::Error> {
        let lost = |kill: &Kill| {
            let victim = &kill.victim;
            let owner = match kind {
                EntityKind::Character => victim.character_id,
                EntityKind::Corporation => victim.corporation_id,
                EntityKind::Alliance => victim.alliance_id,
            };
            owner == Some(id)
        };
        let ids: Vec<i64> = kills
            .iter()
            .filter(|kill| lost(kill))
            .map(|kill| kill.killmail_id)
            .collect();
        let mut fits = HashMap::new();
        for chunk in ids.chunks(500) {
            let marks = vec!["?"; chunk.len()].join(",");
            let sql = format!(
                "SELECT kill_id, raw FROM kills_kill WHERE raw IS NOT NULL AND kill_id IN ({marks})"
            );
            let mut query = sqlx::query(sqlx::AssertSqlSafe(sql.as_str()));
            for kill_id in chunk {
                query = query.bind(kill_id);
            }
            for row in query.fetch_all(&self.pool).await? {
                let esi = Aggregate::decompress(&row.get::<Vec<u8>, _>(1))
                    .ok()
                    .and_then(|raw| raw.esi)
                    .and_then(|esi| serde_json::from_str::<EsiKillmail>(esi.get()).ok());
                if let Some(esi) = esi {
                    fits.insert(row.get::<i64, _>(0), fit_items(&esi.victim.items));
                }
            }
        }
        for kill in kills {
            kill.fit = fits.remove(&kill.killmail_id);
        }
        Ok(())
    }

    pub async fn get(&self, kill_id: i64) -> Result<Option<Kill>, sqlx::Error> {
        self.ready().await?;
        let rows = sqlx::query(sqlx::AssertSqlSafe(format!(
            "SELECT {KILL_COLUMNS} FROM kills_kill WHERE kill_id = ?"
        )))
        .bind(kill_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(self.load(rows, 1).await?.kills.into_iter().next())
    }

    /// 给的 ID 里库里没有的（升序、去重）。
    pub async fn missing_ids(&self, ids: &[i64]) -> Result<Vec<i64>, sqlx::Error> {
        self.ready().await?;
        let mut wanted: Vec<i64> = ids.to_vec();
        wanted.sort_unstable();
        wanted.dedup();
        let mut present = std::collections::HashSet::new();
        for chunk in wanted.chunks(500) {
            let marks = vec!["?"; chunk.len()].join(",");
            let sql = format!("SELECT kill_id FROM kills_kill WHERE kill_id IN ({marks})");
            let mut query = sqlx::query(sqlx::AssertSqlSafe(sql.as_str()));
            for id in chunk {
                query = query.bind(id);
            }
            for row in query.fetch_all(&self.pool).await? {
                present.insert(row.get::<i64, _>(0));
            }
        }
        Ok(wanted
            .into_iter()
            .filter(|id| !present.contains(id))
            .collect())
    }

    /// 按 ID 取击杀（库里没有的跳过），按时间升序。
    pub async fn kills_by_ids(&self, ids: &[i64]) -> Result<KillList, sqlx::Error> {
        self.ready().await?;
        let mut wanted: Vec<i64> = ids.to_vec();
        wanted.sort_unstable();
        wanted.dedup();
        let mut rows = Vec::new();
        for chunk in wanted.chunks(500) {
            let marks = vec!["?"; chunk.len()].join(",");
            let sql = format!("SELECT {KILL_COLUMNS} FROM kills_kill WHERE kill_id IN ({marks})");
            let mut query = sqlx::query(sqlx::AssertSqlSafe(sql.as_str()));
            for id in chunk {
                query = query.bind(id);
            }
            rows.extend(query.fetch_all(&self.pool).await?);
        }
        rows.sort_by_key(|row| (row.get::<i64, _>(2), row.get::<i64, _>(0)));
        let limit = i64::try_from(rows.len()).unwrap_or(i64::MAX).max(1);
        self.load(rows, limit).await
    }

    /// 写入调用方带来的、库里没有的击杀（格式同对外输出）；已有的不动。
    /// 带 zkb 的照存，没有的登记补 zkb。返回新增条数。
    pub async fn insert_supplied(&self, kills: &[Kill], now: i64) -> Result<u64, sqlx::Error> {
        self.ready().await?;
        let mut added = 0;
        let mut without_zkb = Vec::new();
        for batch in kills.chunks(ARCHIVE_BATCH) {
            let mut transaction = self.pool.begin().await?;
            for kill in batch {
                let esi = esi_from_kill(kill);
                let zkb = kill.zkb.as_ref().map(|zkb| ZkbInput {
                    location_id: zkb.location_id,
                    total_value: zkb.total_value,
                    points: zkb.points,
                    npc: zkb.npc,
                    solo: zkb.solo,
                    awox: zkb.awox,
                    labels: zkb.labels.clone(),
                    raw: None,
                });
                if insert_in(
                    &mut transaction,
                    kill.killmail_id,
                    &kill.hash,
                    &esi,
                    zkb.as_ref(),
                    None,
                )
                .await?
                {
                    added += 1;
                    if zkb.is_none() {
                        without_zkb.push(kill.killmail_id);
                    }
                }
            }
            transaction.commit().await?;
        }
        if !without_zkb.is_empty() {
            self.want_zkb(&without_zkb, now).await?;
        }
        Ok(added)
    }

    /// 保存一份战报快照；code 已被占用返回 false（调用方换一个再试）。
    pub async fn create_share(
        &self,
        code: &str,
        now: i64,
        state: &str,
        kill_ids: &[i64],
        image: Option<&[u8]>,
    ) -> Result<bool, sqlx::Error> {
        self.ready().await?;
        let mut transaction = self.pool.begin().await?;
        let inserted = sqlx::query(
            "INSERT OR IGNORE INTO kills_share (code, created_at, kill_count, state, image) VALUES (?,?,?,?,?)",
        )
        .bind(code)
        .bind(now)
        .bind(i64::try_from(kill_ids.len()).unwrap_or(i64::MAX))
        .bind(state)
        .bind(image)
        .execute(&mut *transaction)
        .await?
        .rows_affected()
            > 0;
        if !inserted {
            return Ok(false);
        }
        for id in kill_ids {
            sqlx::query("INSERT OR IGNORE INTO kills_share_kill (code, kill_id) VALUES (?,?)")
                .bind(code)
                .bind(id)
                .execute(&mut *transaction)
                .await?;
        }
        transaction.commit().await?;
        Ok(true)
    }

    /// 快照的分享图；没有这个码或没存图都是 None。
    pub async fn share_image(&self, code: &str) -> Result<Option<Vec<u8>>, sqlx::Error> {
        self.ready().await?;
        let row = sqlx::query("SELECT image FROM kills_share WHERE code = ?")
            .bind(code)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.and_then(|row| row.get::<Option<Vec<u8>>, _>(0)))
    }

    pub async fn get_share(&self, code: &str) -> Result<Option<ShareRecord>, sqlx::Error> {
        self.ready().await?;
        let Some(row) = sqlx::query(
            "SELECT code, created_at, kill_count, state FROM kills_share WHERE code = ?",
        )
        .bind(code)
        .fetch_optional(&self.pool)
        .await?
        else {
            return Ok(None);
        };
        let kill_ids =
            sqlx::query("SELECT kill_id FROM kills_share_kill WHERE code = ? ORDER BY kill_id")
                .bind(code)
                .fetch_all(&self.pool)
                .await?
                .iter()
                .map(|row| row.get::<i64, _>(0))
                .collect();
        Ok(Some(ShareRecord {
            code: row.get(0),
            created_at: row.get(1),
            kill_count: row.get(2),
            state: row.get(3),
            kill_ids,
        }))
    }

    /// 删除早于时间戳的击杀，返回删除条数。
    pub async fn purge_before(&self, ts: i64) -> Result<u64, sqlx::Error> {
        self.ready().await?;
        let mut transaction = self.pool.begin().await?;
        // 被保存的战报引用的击杀不删：分享链接打开时还要用它们
        sqlx::query("DELETE FROM kills_attacker WHERE kill_id IN (SELECT kill_id FROM kills_kill WHERE ts < ? AND kill_id NOT IN (SELECT kill_id FROM kills_share_kill))")
            .bind(ts)
            .execute(&mut *transaction)
            .await?;
        let removed = sqlx::query("DELETE FROM kills_kill WHERE ts < ? AND kill_id NOT IN (SELECT kill_id FROM kills_share_kill)")
            .bind(ts)
            .execute(&mut *transaction)
            .await?
            .rows_affected();
        sqlx::query("DELETE FROM kills_days WHERE day < ?")
            .bind(crate::time::day_string(ts))
            .execute(&mut *transaction)
            .await?;
        for statement in [
            "DELETE FROM kills_seen_stat WHERE day < ?",
            "DELETE FROM kills_day_seen WHERE day < ?",
        ] {
            sqlx::query(statement)
                .bind(ts.div_euclid(86_400))
                .execute(&mut *transaction)
                .await?;
        }
        transaction.commit().await?;
        Ok(removed)
    }

    pub(crate) fn pool(&self) -> &sqlx::SqlitePool {
        &self.pool
    }

    /// 库里数据从什么时候起是完整的；没开过采集时退回最早一封击杀，空库返回 None。
    pub(crate) async fn coverage_start(&self) -> Result<Option<i64>, sqlx::Error> {
        let live_from = self.state_value("coverage_from").await?.unwrap_or(0);
        if live_from > 0 {
            let complete = self.complete_days().await?;
            return Ok(Some(extend_coverage(live_from, &complete)));
        }
        let row = sqlx::query("SELECT MIN(ts) FROM kills_kill")
            .fetch_one(&self.pool)
            .await?;
        Ok(row.get(0))
    }

    pub async fn status(&self, retention_days: u32) -> Result<KillsStatus, sqlx::Error> {
        self.ready().await?;
        let row = sqlx::query(
            "SELECT COUNT(*), COALESCE(MIN(ts), 0), COALESCE(MAX(ts), 0) FROM kills_kill",
        )
        .fetch_one(&self.pool)
        .await?;
        let live_from = self.state_value("coverage_from").await?.unwrap_or(0);
        let complete = self.complete_days().await?;
        let coverage_from = extend_coverage(live_from, &complete);
        let names = self.name_counts().await?;
        let cutoff_day = crate::time::day_string(now_secs() - i64::from(retention_days) * 86_400);
        let short_days =
            sqlx::query("SELECT COUNT(*) FROM kills_days WHERE day >= ? AND zkill > kills")
                .bind(cutoff_day)
                .fetch_one(&self.pool)
                .await?
                .get::<i64, _>(0);
        Ok(KillsStatus {
            last_sequence: self.last_sequence().await?,
            kill_count: row.get(0),
            oldest: row.get(1),
            newest: row.get(2),
            retention_days,
            coverage_from: coverage_from.max(now_secs() - i64::from(retention_days) * 86_400),
            archive_days: i64::try_from(complete.len()).unwrap_or(i64::MAX),
            caught_up_at: self.state_value("caught_up_at").await?.unwrap_or(0),
            zkb_queue: self
                .zkb_queue_len(now_secs(), crate::zkb::WANTED_TTL_SECS)
                .await?,
            names: names.total,
            names_pending: names.pending,
            names_backlog: names.backlog,
            holes_skipped: self.state_value("holes_skipped").await?.unwrap_or(0),
            short_days,
            missing_raw: self
                .count("SELECT COUNT(*) FROM kills_kill WHERE has_esi = 0")
                .await?,
            shares: self.count("SELECT COUNT(*) FROM kills_share").await?,
            zkb_batch_fetches: self.state_value(BATCH_FETCHES_KEY).await?.unwrap_or(0),
            zkb_batch_filled: self.state_value(BATCH_FILLED_KEY).await?.unwrap_or(0),
            zkb_batch_inserted: self.state_value(BATCH_INSERTED_KEY).await?.unwrap_or(0),
            zkb_slow_queries: self.state_value(SLOW_QUERIES_KEY).await?.unwrap_or(0),
            zkb_slow_kills: self.state_value(SLOW_KILLS_KEY).await?.unwrap_or(0),
            zkb_slow_filled: self.state_value(SLOW_FILLED_KEY).await?.unwrap_or(0),
            zkb_retry_pending: self.state_value(RETRY_PENDING_KEY).await?.unwrap_or(0),
            pinned_kills: self
                .count("SELECT COUNT(DISTINCT kill_id) FROM kills_share_kill")
                .await?,
        })
    }
}

/// 实时采集的覆盖起点 `live_from` 往前，只要每一天的归档都完整入库，就一天天往前延伸。
/// 起点所在那天的归档必须完整（它补上起点之前的那部分），否则不能延伸。
pub fn extend_coverage(live_from: i64, complete: &std::collections::HashSet<String>) -> i64 {
    if live_from <= 0 {
        return live_from;
    }
    let mut day = crate::time::day_start(live_from);
    let mut covered = live_from;
    while complete.contains(&crate::time::day_string(day)) {
        covered = day;
        day -= 86_400;
    }
    covered
}

/// 对外输出的击杀转回 ESI 形态，走和别的来源一样的写入。
fn esi_from_kill(kill: &Kill) -> EsiKillmail {
    EsiKillmail {
        killmail_time: kill.time.clone(),
        solar_system_id: kill.solar_system_id,
        victim: crate::model::EsiVictim {
            character_id: kill.victim.character_id,
            corporation_id: kill.victim.corporation_id,
            alliance_id: kill.victim.alliance_id,
            faction_id: kill.victim.faction_id,
            ship_type_id: kill.victim.ship_type_id,
            damage_taken: kill.victim.damage_taken,
            position: kill.position.as_ref().map(|p| crate::model::Position {
                x: p.x,
                y: p.y,
                z: p.z,
            }),
            items: kill
                .items
                .iter()
                .flatten()
                .map(|item| crate::model::EsiItem {
                    flag: None,
                    item_type_id: item.type_id,
                    quantity_destroyed: Some(item.quantity),
                    quantity_dropped: None,
                    items: Vec::new(),
                })
                .collect(),
        },
        attackers: kill
            .attackers
            .iter()
            .map(|attacker| crate::model::EsiAttacker {
                character_id: attacker.character_id,
                corporation_id: attacker.corporation_id,
                alliance_id: attacker.alliance_id,
                faction_id: attacker.faction_id,
                ship_type_id: attacker.ship_type_id,
                weapon_type_id: None,
                damage_done: attacker.damage_done,
                final_blow: attacker.final_blow,
            })
            .collect(),
    }
}

fn items_json(items: &[crate::model::EsiItem]) -> String {
    let merged: Vec<[i64; 2]> = crate::model::aggregate_items(items)
        .into_iter()
        .map(|(type_id, quantity)| [type_id, quantity])
        .collect();
    serde_json::to_string(&merged).unwrap_or_else(|_| "[]".to_owned())
}

fn archive_parts(kill: &ArchiveKill) -> RawParts {
    RawParts {
        esi: Some(kill.raw.clone()),
        ..RawParts::default()
    }
}

/// 写入一封击杀；已有的行只补原文缺的部分（以及之前没有原文时的势力、攻击者、zkb）。
async fn insert_in(
    transaction: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    killmail_id: i64,
    hash: &str,
    esi: &EsiKillmail,
    zkb: Option<&ZkbInput>,
    raw: Option<(&str, &RawParts)>,
) -> Result<bool, sqlx::Error> {
    let Some(ts) = parse_iso(&esi.killmail_time) else {
        return Ok(false);
    };
    let victim = &esi.victim;
    let default_zkb = ZkbInput::default();
    let zkb_values = zkb.unwrap_or(&default_zkb);
    let labels = serde_json::to_string(&zkb_values.labels).unwrap_or_else(|_| "[]".to_owned());
    let inserted = sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT OR IGNORE INTO kills_kill ({KILL_COLUMNS}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
    )))
    .bind(killmail_id)
    .bind(hash)
    .bind(ts)
    .bind(esi.solar_system_id)
    .bind(victim.character_id)
    .bind(victim.corporation_id)
    .bind(victim.alliance_id)
    .bind(victim.ship_type_id)
    .bind(victim.damage_taken)
    .bind(zkb_values.total_value)
    .bind(zkb_values.points)
    .bind(zkb_values.npc)
    .bind(zkb_values.solo)
    .bind(zkb_values.awox)
    .bind(zkb_values.location_id)
    .bind(victim.position.as_ref().map(|p| p.x))
    .bind(victim.position.as_ref().map(|p| p.y))
    .bind(victim.position.as_ref().map(|p| p.z))
    .bind(&labels)
    .bind(zkb.is_some())
    .bind(items_json(&victim.items))
    .bind(victim.faction_id)
    .execute(&mut **transaction)
    .await?
    .rows_affected()
        > 0;
    let had_esi: bool = if inserted {
        false
    } else if raw.is_some() {
        sqlx::query("SELECT has_esi FROM kills_kill WHERE kill_id = ?")
            .bind(killmail_id)
            .fetch_one(&mut **transaction)
            .await?
            .get(0)
    } else {
        return Ok(false);
    };
    if let Some((source, parts)) = raw {
        merge_raw(transaction, killmail_id, source, parts).await?;
    }
    if !inserted {
        // 实时流晚到时给归档写的行补上 zkb；已有的不动
        if let Some(zkb) = zkb {
            sqlx::query("UPDATE kills_kill SET total_value = ?, points = ?, npc = ?, solo = ?, awox = ?, location_id = ?, labels = ?, has_zkb = 1, zkb_wanted = 0 WHERE kill_id = ? AND has_zkb = 0")
                .bind(zkb.total_value)
                .bind(zkb.points)
                .bind(zkb.npc)
                .bind(zkb.solo)
                .bind(zkb.awox)
                .bind(zkb.location_id)
                .bind(&labels)
                .bind(killmail_id)
                .execute(&mut **transaction)
                .await?;
        }
        if had_esi || raw.is_none_or(|(_, parts)| parts.esi.is_none()) {
            return Ok(false);
        }
        // 之前没有原文（前端回传的、旧数据）：按原文重写势力、物品和攻击者
        sqlx::query("UPDATE kills_kill SET victim_faction = ?, damage_taken = ?, items = ?, hash = CASE WHEN hash = '' THEN ? ELSE hash END WHERE kill_id = ?")
            .bind(victim.faction_id)
            .bind(victim.damage_taken)
            .bind(items_json(&victim.items))
            .bind(hash)
            .bind(killmail_id)
            .execute(&mut **transaction)
            .await?;
        sqlx::query("DELETE FROM kills_attacker WHERE kill_id = ?")
            .bind(killmail_id)
            .execute(&mut **transaction)
            .await?;
    }
    // 回填、对账往过去的日子写了东西：那天的人数缓存作废（今天和昨天按时间过期）
    let changed = sqlx::query("DELETE FROM kills_seen_stat WHERE day = ? AND day < ?")
        .bind(ts.div_euclid(86_400))
        .bind(now_secs().div_euclid(86_400) - 1)
        .execute(&mut **transaction)
        .await?;
    if changed.rows_affected() > 0 {
        sqlx::query("DELETE FROM kills_system_stat")
            .execute(&mut **transaction)
            .await?;
    }
    remember_names(transaction, esi).await?;
    for attacker in &esi.attackers {
        sqlx::query("INSERT INTO kills_attacker (kill_id, character_id, corporation_id, alliance_id, ship_type_id, weapon_type_id, damage_done, final_blow, faction_id) VALUES (?,?,?,?,?,?,?,?,?)")
            .bind(killmail_id)
            .bind(attacker.character_id)
            .bind(attacker.corporation_id)
            .bind(attacker.alliance_id)
            .bind(attacker.ship_type_id)
            .bind(attacker.weapon_type_id)
            .bind(attacker.damage_done)
            .bind(attacker.final_blow)
            .bind(attacker.faction_id)
            .execute(&mut **transaction)
            .await?;
    }
    Ok(inserted)
}

/// 把这次收到的原文并进库里那份。
async fn merge_raw(
    transaction: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    killmail_id: i64,
    source: &str,
    parts: &RawParts,
) -> Result<(), sqlx::Error> {
    let Some(row) = sqlx::query("SELECT raw FROM kills_kill WHERE kill_id = ?")
        .bind(killmail_id)
        .fetch_optional(&mut **transaction)
        .await?
    else {
        return Ok(());
    };
    let mut aggregate = match row.get::<Option<Vec<u8>>, _>(0) {
        Some(bytes) => Aggregate::decompress(&bytes).unwrap_or_else(|error| {
            tracing::warn!(%error, killmail_id, "stored killmail is unreadable, replacing it");
            Aggregate::default()
        }),
        None => Aggregate::default(),
    };
    if !aggregate.merge(killmail_id, source, parts) {
        return Ok(());
    }
    let bytes = aggregate
        .compress()
        .map_err(|error| sqlx::Error::Encode(Box::new(error)))?;
    sqlx::query("UPDATE kills_kill SET raw = ?, has_esi = ? WHERE kill_id = ?")
        .bind(bytes)
        .bind(aggregate.esi.is_some())
        .bind(killmail_id)
        .execute(&mut **transaction)
        .await?;
    Ok(())
}

/// 把这封击杀里出现的角色、军团、联盟 id 登记成待补名称的占位行（已有的不动）；
/// 名称由后台任务批量向 ESI 解析，见 `names`。
async fn remember_names(
    transaction: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    esi: &EsiKillmail,
) -> Result<(), sqlx::Error> {
    let mut seen: std::collections::HashSet<(i64, &'static str)> = std::collections::HashSet::new();
    let mut add = |id: Option<i64>, kind: &'static str| {
        if let Some(id) = id.filter(|id| *id > 0) {
            seen.insert((id, kind));
        }
    };
    let victim = &esi.victim;
    add(victim.character_id, "character");
    add(victim.corporation_id, "corporation");
    add(victim.alliance_id, "alliance");
    for attacker in &esi.attackers {
        add(attacker.character_id, "character");
        add(attacker.corporation_id, "corporation");
        add(attacker.alliance_id, "alliance");
    }
    for (id, kind) in seen {
        sqlx::query("INSERT OR IGNORE INTO kills_name (id, kind) VALUES (?, ?)")
            .bind(id)
            .bind(kind)
            .execute(&mut **transaction)
            .await?;
    }
    Ok(())
}

fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| {
            i64::try_from(elapsed.as_secs()).unwrap_or(i64::MAX)
        })
}

fn kill_from_row(row: &sqlx::sqlite::SqliteRow) -> Kill {
    let position = match (
        row.get::<Option<f64>, _>(15),
        row.get::<Option<f64>, _>(16),
        row.get::<Option<f64>, _>(17),
    ) {
        (Some(x), Some(y), Some(z)) => Some(KillPosition { x, y, z }),
        _ => None,
    };
    let labels: String = row.get(18);
    Kill {
        fit: None,
        killmail_id: row.get(0),
        hash: row.get(1),
        time: format_iso(row.get(2)),
        solar_system_id: row.get(3),
        position,
        zkb: row.get::<bool, _>(19).then(|| KillZkb {
            total_value: row.get(9),
            points: row.get(10),
            npc: row.get(11),
            solo: row.get(12),
            awox: row.get(13),
            location_id: row.get(14),
            labels: serde_json::from_str(&labels).unwrap_or_default(),
        }),
        victim: KillVictim {
            character_id: row.get(4),
            corporation_id: row.get(5),
            alliance_id: row.get(6),
            faction_id: row.get(21),
            ship_type_id: row.get(7),
            damage_taken: row.get(8),
        },
        attackers: Vec::new(),
        items: row
            .get::<Option<String>, _>(20)
            .and_then(|text| serde_json::from_str::<Vec<[i64; 2]>>(&text).ok())
            .map(|pairs| {
                pairs
                    .into_iter()
                    .map(|[type_id, quantity]| KillItem { type_id, quantity })
                    .collect()
            }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    // 最早版本的 kills_kill：没有 has_zkb、items、zkb_wanted、zkb_next_try
    const OLD_KILL_TABLE: &str = "CREATE TABLE kills_kill (
        kill_id INTEGER PRIMARY KEY, hash TEXT NOT NULL, ts INTEGER NOT NULL,
        system_id INTEGER NOT NULL, victim_character INTEGER, victim_corporation INTEGER,
        victim_alliance INTEGER, victim_ship INTEGER NOT NULL, damage_taken INTEGER NOT NULL,
        total_value REAL NOT NULL, points INTEGER NOT NULL, npc INTEGER NOT NULL,
        solo INTEGER NOT NULL, awox INTEGER NOT NULL, location_id INTEGER,
        pos_x REAL, pos_y REAL, pos_z REAL, labels TEXT NOT NULL
    )";

    static NEXT: AtomicU32 = AtomicU32::new(0);

    fn temp_db() -> (KillsDb, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(format!(
            "eve-kills-db-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = std::fs::remove_dir_all(&dir);
        let db = KillsDb::open(dir.to_str().expect("utf8 path"));
        (db, dir)
    }

    async fn kill_columns(db: &KillsDb) -> Vec<String> {
        sqlx::query("PRAGMA table_info(kills_kill)")
            .fetch_all(&db.pool)
            .await
            .expect("table_info")
            .iter()
            .map(|row| row.get::<String, _>(1))
            .collect()
    }

    #[tokio::test]
    async fn ready_adds_every_missing_column() {
        let (db, dir) = temp_db();
        sqlx::query(OLD_KILL_TABLE)
            .execute(&db.pool)
            .await
            .expect("old table");
        db.ready().await.expect("ready");
        let columns = kill_columns(&db).await;
        for wanted in ["has_zkb", "items", "zkb_wanted", "zkb_next_try"] {
            assert!(columns.iter().any(|c| c == wanted), "missing {wanted}");
        }
        db.pool.close().await;
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn ready_repairs_a_half_migrated_table() {
        // 以前被中断过：有 zkb_wanted，缺 zkb_next_try
        let (db, dir) = temp_db();
        sqlx::query(OLD_KILL_TABLE)
            .execute(&db.pool)
            .await
            .expect("old table");
        for statement in [
            "ALTER TABLE kills_kill ADD COLUMN has_zkb INTEGER NOT NULL DEFAULT 1",
            "ALTER TABLE kills_kill ADD COLUMN items TEXT",
            "ALTER TABLE kills_kill ADD COLUMN zkb_wanted INTEGER NOT NULL DEFAULT 0",
        ] {
            sqlx::query(statement)
                .execute(&db.pool)
                .await
                .expect("alter");
        }
        db.ready().await.expect("ready");
        let columns = kill_columns(&db).await;
        assert!(columns.iter().any(|c| c == "zkb_next_try"));
        db.pool.close().await;
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn a_failing_step_leaves_the_structure_unchanged() {
        let (db, dir) = temp_db();
        sqlx::query(OLD_KILL_TABLE)
            .execute(&db.pool)
            .await
            .expect("old table");
        // 同名的表挡住最后一步的建索引，让整个过程在补列之后失败
        sqlx::query("CREATE TABLE kills_kill_zkb_wanted (x INTEGER)")
            .execute(&db.pool)
            .await
            .expect("blocker");
        assert!(db.ready().await.is_err());
        let columns = kill_columns(&db).await;
        assert!(!columns.iter().any(|c| c == "has_zkb" || c == "zkb_wanted"));
        let state_table = sqlx::query(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'kills_state'",
        )
        .fetch_optional(&db.pool)
        .await
        .expect("master");
        assert!(
            state_table.is_none(),
            "schema statements were not rolled back"
        );
        db.pool.close().await;
        let _ = std::fs::remove_dir_all(dir);
    }
}
