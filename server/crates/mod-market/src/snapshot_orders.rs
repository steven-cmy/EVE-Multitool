//! 全宇宙订单快照：实时镜像之外的星域，用 EVE Ref 的订单快照补上；顺带存公开建筑的名字。
//!
//! 数据来源是 EVE Ref（<https://everef.net>，数据站 <https://data.everef.net/>）：
//! - `market-orders/market-orders-latest.v3.csv.bz2`：全宇宙订单快照，约每 30 分钟更新；
//! - `structures/structures-latest.v2.json`：公开的玩家建筑。
//!
//! 按 EVE Ref 的使用说明：带描述性 User-Agent；每 10 分钟只读各自的 `index.json`，
//! 文件的 `etag` 变了才下载；一次只下载一个文件，失败按退避重试。
//! 快照先下到临时文件，边解压边解析、分批入库，不整份读进内存；
//! 整个替换在一个事务里，下载或解析失败就保留旧数据。

use std::collections::{BTreeMap, HashMap};
use std::io::Read;
use std::path::Path;
use std::str::FromStr;
use std::sync::{Arc, PoisonError, RwLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Deserialize;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::{QueryBuilder, Row, Sqlite, SqlitePool};
use tokio::sync::{mpsc, OnceCell};
use tracing::{info, warn};

use crate::contracts::parse_time_ms;
use crate::model::EsiOrder;
use crate::regional::EverefClient;

const ORDERS_INDEX: &str = "/market-orders/index.json";
const ORDERS_FILE: &str = "market-orders-latest.v3.csv.bz2";
const ORDERS_PATH: &str = "/market-orders/market-orders-latest.v3.csv.bz2";
const STRUCTURES_INDEX: &str = "/structures/index.json";
const STRUCTURES_FILE: &str = "structures-latest.v2.json";
const STRUCTURES_PATH: &str = "/structures/structures-latest.v2.json";
/// 多久看一次 `index.json`
const CHECK_EVERY: Duration = Duration::from_secs(600);
/// 解析线程和入库之间每批多少行
const BATCH: usize = 1000;
/// 比这个大的地点 id 是玩家建筑（NPC 空间站是 6 开头的八位数）
pub const STRUCTURE_ID_MIN: i64 = 100_000_000;

/// 快照里的一张订单。
#[derive(Debug, Clone, PartialEq)]
pub struct SnapshotOrder {
    pub region_id: u32,
    /// `http_last_modified`（毫秒）
    pub modified_at: i64,
    pub order: EsiOrder,
}

// ---------- 解析 ----------

/// 按表头列名读快照 CSV，跳过 `skip` 里的星域，每满一批交给 `sink`。读不出的行丢掉。
pub fn parse_orders<R: Read>(
    reader: R,
    skip: &[u32],
    mut sink: impl FnMut(Vec<SnapshotOrder>) -> Result<(), String>,
) -> Result<usize, String> {
    let mut csv = csv::Reader::from_reader(reader);
    let headers = csv.headers().map_err(|e| e.to_string())?.clone();
    let column = |name: &str| {
        headers
            .iter()
            .position(|header| header == name)
            .ok_or_else(|| format!("missing column {name}"))
    };
    let order_id = column("order_id")?;
    let type_id = column("type_id")?;
    let location_id = column("location_id")?;
    let price = column("price")?;
    let volume_remain = column("volume_remain")?;
    let volume_total = column("volume_total")?;
    let is_buy_order = column("is_buy_order")?;
    let duration = column("duration")?;
    let issued = column("issued")?;
    let min_volume = column("min_volume")?;
    let range = column("range")?;
    let system_id = column("system_id")?;
    let region_id = column("region_id")?;
    let modified = column("http_last_modified")?;

    fn field<T: FromStr>(record: &csv::StringRecord, index: usize) -> Option<T> {
        record.get(index)?.parse().ok()
    }

    let mut record = csv::StringRecord::new();
    let mut batch = Vec::with_capacity(BATCH);
    let mut total = 0;
    // 同一份快照里每个星域的时间字符串都一样，记下上一个免得逐行解析
    let mut last_time = (String::new(), 0_i64);
    while csv.read_record(&mut record).map_err(|e| e.to_string())? {
        let Some(region) = field::<u32>(&record, region_id) else {
            continue;
        };
        if skip.contains(&region) {
            continue;
        }
        let parsed = (|| {
            Some(EsiOrder {
                order_id: field(&record, order_id)?,
                type_id: field(&record, type_id)?,
                location_id: field(&record, location_id)?,
                price: field(&record, price)?,
                volume_remain: field(&record, volume_remain)?,
                volume_total: field(&record, volume_total)?,
                is_buy_order: field(&record, is_buy_order)?,
                duration: field(&record, duration)?,
                issued: record.get(issued)?.to_owned(),
                min_volume: field(&record, min_volume)?,
                range: record.get(range)?.to_owned(),
                system_id: field(&record, system_id)?,
            })
        })();
        let Some(order) = parsed else {
            continue;
        };
        let time = record.get(modified).unwrap_or_default();
        if time != last_time.0 {
            last_time = (time.to_owned(), parse_time_ms(time));
        }
        batch.push(SnapshotOrder {
            region_id: region,
            modified_at: last_time.1,
            order,
        });
        total += 1;
        if batch.len() >= BATCH {
            sink(std::mem::replace(&mut batch, Vec::with_capacity(BATCH)))?;
        }
    }
    if !batch.is_empty() {
        sink(batch)?;
    }
    Ok(total)
}

/// 公开建筑。
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Structure {
    pub structure_id: i64,
    pub name: Option<String>,
    pub solar_system_id: Option<i64>,
    pub type_id: Option<i64>,
    #[serde(default)]
    pub is_market_structure: bool,
}

/// 一座建筑的名字和所在星系。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StructurePlace {
    pub name: Option<String>,
    pub system_id: Option<i64>,
}

/// 文件是以建筑 id 为键的对象；名字和星系都没有的不要。
pub fn parse_structures(body: &[u8]) -> Result<Vec<Structure>, String> {
    let map: HashMap<String, Structure> =
        serde_json::from_slice(body).map_err(|e| e.to_string())?;
    Ok(map
        .into_values()
        .filter(|s| {
            s.name.as_deref().is_some_and(|name| !name.is_empty()) || s.solar_system_id.is_some()
        })
        .collect())
}

/// `index.json` 里某个文件的 `etag`。
pub fn index_etag(body: &[u8], file: &str) -> Result<String, String> {
    #[derive(Deserialize)]
    struct Index {
        files: Vec<File>,
    }
    #[derive(Deserialize)]
    struct File {
        name: String,
        etag: String,
    }
    let index: Index = serde_json::from_slice(body).map_err(|e| e.to_string())?;
    index
        .files
        .into_iter()
        .find(|f| f.name == file)
        .map(|f| f.etag)
        .ok_or_else(|| format!("{file} is not listed in the index"))
}

// ---------- 存储 ----------

const SCHEMA: &[&str] = &[
    "CREATE TABLE IF NOT EXISTS snapshot_order (order_id INTEGER NOT NULL, type_id INTEGER NOT NULL, region_id INTEGER NOT NULL, location_id INTEGER NOT NULL, system_id INTEGER NOT NULL, price REAL NOT NULL, volume_remain INTEGER NOT NULL, volume_total INTEGER NOT NULL, is_buy_order INTEGER NOT NULL, duration INTEGER NOT NULL, issued TEXT NOT NULL, min_volume INTEGER NOT NULL, range TEXT NOT NULL)",
    "CREATE INDEX IF NOT EXISTS snapshot_order_type ON snapshot_order (type_id)",
    "CREATE TABLE IF NOT EXISTS snapshot_region (region_id INTEGER PRIMARY KEY, modified_at INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS snapshot_meta (id INTEGER PRIMARY KEY CHECK (id = 1), etag TEXT NOT NULL, skipped TEXT NOT NULL, pulled_at INTEGER NOT NULL, rows INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS structure (structure_id INTEGER PRIMARY KEY, name TEXT NOT NULL, solar_system_id INTEGER, type_id INTEGER, is_market_structure INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS structure_meta (id INTEGER PRIMARY KEY CHECK (id = 1), etag TEXT NOT NULL, rows INTEGER NOT NULL)",
];

/// 内存里只留快照的说明；订单和建筑名按需查库。
#[derive(Debug, Clone, Default)]
pub struct SnapshotMeta {
    pub etag: String,
    /// 导入时跳过的星域（实时镜像的那些）
    skipped: String,
    pub pulled_at: i64,
    pub rows: i64,
    /// 星域 -> `http_last_modified`（毫秒）
    pub regions: BTreeMap<u32, i64>,
    pub structures_etag: String,
    pub structures: i64,
}

pub struct SnapshotStore {
    pool: SqlitePool,
    schema: OnceCell<()>,
    meta: RwLock<SnapshotMeta>,
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
}

fn skip_key(skip: &[u32]) -> String {
    let mut ids = skip.to_vec();
    ids.sort_unstable();
    ids.iter().map(u32::to_string).collect::<Vec<_>>().join(",")
}

impl SnapshotStore {
    pub fn open(data_dir: &str) -> Self {
        let _ = std::fs::create_dir_all(data_dir);
        let options = SqliteConnectOptions::new()
            .filename(Path::new(data_dir).join("universe-orders.db"))
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Normal)
            .busy_timeout(Duration::from_secs(30));
        Self::from_pool(
            SqlitePoolOptions::new()
                .max_connections(4)
                .connect_lazy_with(options),
        )
    }

    pub fn in_memory() -> Self {
        let options = SqliteConnectOptions::from_str("sqlite::memory:").expect("valid sqlite url");
        // 内存库跟着连接走：连接不能被回收
        Self::from_pool(
            SqlitePoolOptions::new()
                .max_connections(1)
                .min_connections(1)
                .idle_timeout(None)
                .max_lifetime(None)
                .connect_lazy_with(options),
        )
    }

    fn from_pool(pool: SqlitePool) -> Self {
        Self {
            pool,
            schema: OnceCell::new(),
            meta: RwLock::new(SnapshotMeta::default()),
        }
    }

    pub async fn ready(&self) -> Result<(), sqlx::Error> {
        self.schema
            .get_or_try_init(|| async {
                for statement in SCHEMA {
                    sqlx::query(*statement).execute(&self.pool).await?;
                }
                let mut meta = SnapshotMeta::default();
                if let Some(row) = sqlx::query(
                    "SELECT etag, skipped, pulled_at, rows FROM snapshot_meta WHERE id = 1",
                )
                .fetch_optional(&self.pool)
                .await?
                {
                    meta.etag = row.get("etag");
                    meta.skipped = row.get("skipped");
                    meta.pulled_at = row.get("pulled_at");
                    meta.rows = row.get("rows");
                }
                for row in sqlx::query("SELECT region_id, modified_at FROM snapshot_region")
                    .fetch_all(&self.pool)
                    .await?
                {
                    if let Ok(region) = u32::try_from(row.get::<i64, _>("region_id")) {
                        meta.regions.insert(region, row.get("modified_at"));
                    }
                }
                if let Some(row) = sqlx::query("SELECT etag, rows FROM structure_meta WHERE id = 1")
                    .fetch_optional(&self.pool)
                    .await?
                {
                    meta.structures_etag = row.get("etag");
                    meta.structures = row.get("rows");
                }
                *self.meta.write().unwrap_or_else(PoisonError::into_inner) = meta;
                Ok::<(), sqlx::Error>(())
            })
            .await?;
        Ok(())
    }

    pub fn meta(&self) -> SnapshotMeta {
        self.meta
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    pub fn status(&self) -> serde_json::Value {
        let meta = self.meta();
        serde_json::json!({
            "etag": meta.etag,
            "pulledAt": meta.pulled_at,
            "regions": meta.regions.len(),
            "rows": meta.rows,
            "structuresEtag": meta.structures_etag,
            "structures": meta.structures,
        })
    }

    /// 快照里这个物品的订单（带星域 id）。
    pub async fn orders(&self, type_id: u32) -> Result<Vec<(u32, EsiOrder)>, sqlx::Error> {
        self.ready().await?;
        let rows = sqlx::query("SELECT order_id, region_id, location_id, system_id, price, volume_remain, volume_total, is_buy_order, duration, issued, min_volume, range FROM snapshot_order WHERE type_id = ?")
            .bind(i64::from(type_id))
            .fetch_all(&self.pool)
            .await?;
        Ok(rows
            .iter()
            .filter_map(|row| {
                Some((
                    u32::try_from(row.get::<i64, _>("region_id")).ok()?,
                    EsiOrder {
                        order_id: row.get("order_id"),
                        type_id,
                        location_id: row.get("location_id"),
                        price: row.get("price"),
                        volume_remain: row.get("volume_remain"),
                        volume_total: row.get("volume_total"),
                        is_buy_order: row.get::<i64, _>("is_buy_order") != 0,
                        duration: i32::try_from(row.get::<i64, _>("duration")).ok()?,
                        issued: row.get("issued"),
                        min_volume: i32::try_from(row.get::<i64, _>("min_volume")).ok()?,
                        range: row.get("range"),
                        system_id: row.get("system_id"),
                    },
                ))
            })
            .collect())
    }

    /// 这些 id 里有名字的建筑。
    pub async fn structure_names(&self, ids: &[i64]) -> Result<BTreeMap<i64, String>, sqlx::Error> {
        Ok(self
            .structure_places(ids)
            .await?
            .into_iter()
            .filter_map(|(id, place)| Some((id, place.name?)))
            .collect())
    }

    /// 这些 id 里列表收录的建筑：名字和所在星系（各自可能没有）。
    pub async fn structure_places(
        &self,
        ids: &[i64],
    ) -> Result<BTreeMap<i64, StructurePlace>, sqlx::Error> {
        self.ready().await?;
        let mut places = BTreeMap::new();
        for chunk in ids.chunks(BATCH) {
            let mut query = QueryBuilder::<Sqlite>::new(
                "SELECT structure_id, name, solar_system_id FROM structure WHERE structure_id IN (",
            );
            let mut list = query.separated(", ");
            for id in chunk {
                list.push_bind(*id);
            }
            list.push_unseparated(")");
            for row in query.build().fetch_all(&self.pool).await? {
                places.insert(
                    row.get("structure_id"),
                    StructurePlace {
                        name: Some(row.get::<String, _>("name")).filter(|name| !name.is_empty()),
                        system_id: row.get("solar_system_id"),
                    },
                );
            }
        }
        Ok(places)
    }

    /// 用一份快照文件整体替换。解析在阻塞线程里进行，分批送过来入库；任何一步失败整个事务作废。
    pub async fn import_orders(
        &self,
        file: &Path,
        etag: &str,
        skip: &[u32],
    ) -> Result<usize, String> {
        self.ready().await.map_err(|e| e.to_string())?;
        let (sender, mut receiver) = mpsc::channel::<Vec<SnapshotOrder>>(4);
        let path = file.to_path_buf();
        let skipped = skip.to_vec();
        let parser = tokio::task::spawn_blocking(move || {
            let file = std::fs::File::open(path).map_err(|e| e.to_string())?;
            let reader = bzip2::read::MultiBzDecoder::new(std::io::BufReader::new(file));
            parse_orders(reader, &skipped, |batch| {
                sender
                    .blocking_send(batch)
                    .map_err(|_| "import stopped".to_owned())
            })
        });
        let db = |e: sqlx::Error| e.to_string();
        let mut tx = self.pool.begin().await.map_err(db)?;
        sqlx::query("DELETE FROM snapshot_order")
            .execute(&mut *tx)
            .await
            .map_err(db)?;
        let mut regions: BTreeMap<u32, i64> = BTreeMap::new();
        while let Some(batch) = receiver.recv().await {
            for row in &batch {
                let at = regions.entry(row.region_id).or_insert(row.modified_at);
                *at = (*at).max(row.modified_at);
            }
            let mut query = QueryBuilder::<Sqlite>::new("INSERT INTO snapshot_order (order_id, type_id, region_id, location_id, system_id, price, volume_remain, volume_total, is_buy_order, duration, issued, min_volume, range) ");
            query.push_values(batch, |mut values, row| {
                let order = row.order;
                values
                    .push_bind(order.order_id)
                    .push_bind(i64::from(order.type_id))
                    .push_bind(i64::from(row.region_id))
                    .push_bind(order.location_id)
                    .push_bind(order.system_id)
                    .push_bind(order.price)
                    .push_bind(order.volume_remain)
                    .push_bind(order.volume_total)
                    .push_bind(i64::from(order.is_buy_order))
                    .push_bind(order.duration)
                    .push_bind(order.issued)
                    .push_bind(order.min_volume)
                    .push_bind(order.range);
            });
            query.build().execute(&mut *tx).await.map_err(db)?;
        }
        // 解析失败（下载不完整、表头变了）时事务没有提交，旧数据原样保留
        let total = parser.await.map_err(|e| e.to_string())??;
        if total == 0 {
            return Err("snapshot has no usable rows".to_owned());
        }
        sqlx::query("DELETE FROM snapshot_region")
            .execute(&mut *tx)
            .await
            .map_err(db)?;
        for (region, modified_at) in &regions {
            sqlx::query("INSERT INTO snapshot_region (region_id, modified_at) VALUES (?, ?)")
                .bind(i64::from(*region))
                .bind(*modified_at)
                .execute(&mut *tx)
                .await
                .map_err(db)?;
        }
        let pulled_at = now_ms();
        let rows = i64::try_from(total).unwrap_or(i64::MAX);
        let skipped = skip_key(skip);
        sqlx::query("INSERT OR REPLACE INTO snapshot_meta (id, etag, skipped, pulled_at, rows) VALUES (1, ?, ?, ?, ?)")
            .bind(etag)
            .bind(&skipped)
            .bind(pulled_at)
            .bind(rows)
            .execute(&mut *tx)
            .await
            .map_err(db)?;
        tx.commit().await.map_err(db)?;
        // The import rewrites every row in one transaction; without this the WAL keeps that size on disk.
        match sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
            .fetch_one(&self.pool)
            .await
        {
            Ok(row) if row.get::<i64, _>(0) == 0 => {}
            Ok(_) => tracing::warn!("universe order snapshot checkpoint skipped: database busy"),
            Err(error) => tracing::warn!(%error, "universe order snapshot checkpoint failed"),
        }
        let mut meta = self.meta.write().unwrap_or_else(PoisonError::into_inner);
        meta.etag = etag.to_owned();
        meta.skipped = skipped;
        meta.pulled_at = pulled_at;
        meta.rows = rows;
        meta.regions = regions;
        Ok(total)
    }

    /// 整体替换建筑表。
    pub async fn replace_structures(
        &self,
        structures: &[Structure],
        etag: &str,
    ) -> Result<(), sqlx::Error> {
        self.ready().await?;
        let rows = i64::try_from(structures.len()).unwrap_or(i64::MAX);
        let mut tx = self.pool.begin().await?;
        sqlx::query("DELETE FROM structure")
            .execute(&mut *tx)
            .await?;
        for chunk in structures.chunks(BATCH) {
            let mut query = QueryBuilder::<Sqlite>::new("INSERT OR REPLACE INTO structure (structure_id, name, solar_system_id, type_id, is_market_structure) ");
            query.push_values(chunk, |mut values, s| {
                values
                    .push_bind(s.structure_id)
                    .push_bind(s.name.clone().unwrap_or_default())
                    .push_bind(s.solar_system_id)
                    .push_bind(s.type_id)
                    .push_bind(i64::from(s.is_market_structure));
            });
            query.build().execute(&mut *tx).await?;
        }
        sqlx::query("INSERT OR REPLACE INTO structure_meta (id, etag, rows) VALUES (1, ?, ?)")
            .bind(etag)
            .bind(rows)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        let mut meta = self.meta.write().unwrap_or_else(PoisonError::into_inner);
        meta.structures_etag = etag.to_owned();
        meta.structures = rows;
        Ok(())
    }
}

// ---------- 拉取 ----------

/// 快照有变化（或镜像星域换了）就下载导入；返回导入的行数，没有变化是 `None`。
pub async fn pull_orders(
    store: &SnapshotStore,
    client: &EverefClient,
    skip: &[u32],
) -> Result<Option<usize>, String> {
    store.ready().await.map_err(|e| e.to_string())?;
    let etag = index_etag(&client.get(ORDERS_INDEX).await?, ORDERS_FILE)?;
    let meta = store.meta();
    if meta.etag == etag && meta.skipped == skip_key(skip) {
        return Ok(None);
    }
    static DOWNLOADS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let temp = std::env::temp_dir().join(format!(
        "eve-market-orders-{}-{}.csv.bz2",
        std::process::id(),
        DOWNLOADS.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
    ));
    let result = match client.download_file(ORDERS_PATH, &temp).await {
        Ok(_) => store.import_orders(&temp, &etag, skip).await,
        Err(error) => Err(error),
    };
    let _ = tokio::fs::remove_file(&temp).await;
    result.map(Some)
}

/// 建筑列表有变化就换掉；返回建筑数，没有变化是 `None`。
pub async fn pull_structures(
    store: &SnapshotStore,
    client: &EverefClient,
) -> Result<Option<usize>, String> {
    store.ready().await.map_err(|e| e.to_string())?;
    let etag = index_etag(&client.get(STRUCTURES_INDEX).await?, STRUCTURES_FILE)?;
    if store.meta().structures_etag == etag {
        return Ok(None);
    }
    let structures = parse_structures(&client.get(STRUCTURES_PATH).await?)?;
    if structures.is_empty() {
        return Err("structure list is empty".to_owned());
    }
    store
        .replace_structures(&structures, &etag)
        .await
        .map_err(|e| e.to_string())?;
    Ok(Some(structures.len()))
}

/// 常驻任务：每 10 分钟核对一次；失败只记日志，保留旧数据，下一轮再试。
pub async fn run_puller(store: Arc<SnapshotStore>, client: Arc<EverefClient>, skip: Vec<u32>) {
    if let Err(error) = store.ready().await {
        warn!(%error, "universe order database is not usable, puller stopped");
        return;
    }
    loop {
        match pull_structures(&store, &client).await {
            Ok(Some(structures)) => info!(structures, "public structure list imported"),
            Ok(None) => {}
            Err(error) => warn!(%error, "structure list round failed, keeping the old data"),
        }
        let started = std::time::Instant::now();
        match pull_orders(&store, &client, &skip).await {
            Ok(Some(rows)) => info!(
                rows,
                regions = store.meta().regions.len(),
                seconds = started.elapsed().as_secs(),
                "universe order snapshot imported"
            ),
            Ok(None) => {}
            Err(error) => warn!(%error, "universe order round failed, keeping the old data"),
        }
        tokio::time::sleep(CHECK_EVERY).await;
    }
}
