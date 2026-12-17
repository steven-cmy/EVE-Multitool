//! EVE Ref 的每日击杀归档（<https://data.everef.net/killmails/>）：用来回填 R2Z2 实时流开始之前的历史，
//! 这样战报窗口不用再翻 zKill。数据来源：EVE Ref（everef.net），内容是 ESI 的原始击杀邮件，
//! 没有 zKill 的 `zkb` 信息。
//!
//! 按文档的要求：只下载需要的文件、一次一个、文件之间留间隔、用文件大小判断是否变过
//! （站点不再返回 ETag / Last-Modified）、带描述性 User-Agent。

use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::sync::Arc;
use std::time::Duration;

use serde::Deserialize;
use tracing::{debug, error, info, warn};

use eve_mod_esi::client::{UpstreamClient, UpstreamError};

use crate::collector::{remember_block, R2z2Client, R2z2Error};
use crate::db::{DayRecord, KillsDb, RAW_REBUILD_KEY, REBUILD_SIZE};
use crate::model::ArchiveKill;
use crate::time::{day_start, day_string};

/// 两个文件之间至少隔这么久
const GAP_BETWEEN_FILES: Duration = Duration::from_secs(3);
/// 昨天的归档还没发布时，每隔多久再看一次、最多几次（EVE Ref 每天几点出归档没有公开的承诺）
pub const UNPUBLISHED_RETRY: eve_core::daily::Retry = eve_core::daily::Retry {
    wait: Duration::from_secs(3600),
    max: 6,
};

/// 最近这么多天每一轮都重新和 zKill 对账（zKill 会迟到补进击杀）。
pub const RECHECK_DAYS: i64 = 7;
/// 每天每一轮最多从 ESI 补这么多封，超出的留到下一轮。
pub const RECONCILE_MAX_PER_DAY: usize = 500;
/// 同一天的 R2Z2 索引至少隔这么久才再取一次（对方的缓存是一天，重启也不该反复取）。
const INDEX_MIN_INTERVAL_SECS: i64 = 6 * 3600;
/// 升级后第一轮把保留期内所有天都对一遍，做完记下这个键。
const RECONCILE_DONE_KEY: &str = "reconcile_v1_done";

#[derive(Debug)]
pub struct ArchiveError(pub String);

impl std::fmt::Display for ArchiveError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for ArchiveError {}

#[derive(Debug, Deserialize)]
struct IndexFile {
    name: String,
    size: i64,
}

#[derive(Debug, Deserialize)]
struct Index {
    #[serde(default)]
    files: Vec<IndexFile>,
}

/// 和 zKill 对账用的两个客户端：R2Z2 的每日总数/索引，和 ESI 的单封击杀。
struct Reconciler {
    r2z2: R2z2Client,
    esi: UpstreamClient,
    retention_days: u32,
}

pub struct ArchiveClient {
    http: reqwest::Client,
    base: String,
    reconciler: Option<Reconciler>,
}

impl ArchiveClient {
    pub fn new(base: &str, user_agent: &str) -> Self {
        let http = reqwest::Client::builder()
            .user_agent(user_agent)
            .timeout(Duration::from_secs(120))
            .build()
            .expect("http client");
        Self {
            http,
            base: base.trim_end_matches('/').to_owned(),
            reconciler: None,
        }
    }

    /// 打开和 zKill 的对账：`retention_days` 是保留期（升级后第一轮只对保留期内的天）。
    #[must_use]
    pub fn with_reconcile(
        mut self,
        r2z2: R2z2Client,
        esi: UpstreamClient,
        retention_days: u32,
    ) -> Self {
        self.reconciler = Some(Reconciler {
            r2z2,
            esi,
            retention_days,
        });
        self
    }

    async fn get(&self, path: &str) -> Result<Vec<u8>, ArchiveError> {
        let response = self
            .http
            .get(format!("{}{path}", self.base))
            .send()
            .await
            .map_err(|error| ArchiveError(error.to_string()))?;
        if !response.status().is_success() {
            return Err(ArchiveError(format!("status {}", response.status())));
        }
        response
            .bytes()
            .await
            .map(|bytes| bytes.to_vec())
            .map_err(|error| ArchiveError(error.to_string()))
    }

    /// 某年的归档文件清单：文件名 -> 大小。
    async fn year_index(&self, year: &str) -> Result<HashMap<String, i64>, ArchiveError> {
        let body = self.get(&format!("/killmails/{year}/index.json")).await?;
        let index: Index =
            serde_json::from_slice(&body).map_err(|error| ArchiveError(error.to_string()))?;
        Ok(index
            .files
            .into_iter()
            .map(|file| (file.name, file.size))
            .collect())
    }

    /// 每天的击杀总数（`YYYYMMDD` -> 数量）。
    async fn totals(&self) -> Result<HashMap<String, i64>, ArchiveError> {
        let body = self.get("/killmails/totals.json").await?;
        serde_json::from_slice(&body).map_err(|error| ArchiveError(error.to_string()))
    }

    async fn day_file(&self, day: &str) -> Result<Vec<u8>, ArchiveError> {
        self.get(&format!("/killmails/{}/killmails-{day}.tar.bz2", &day[..4]))
            .await
    }
}

/// 解开一个 `tar.bz2` 归档里的全部击杀（每封一个 `killmails/<id>.json`）。
pub fn parse_archive(bytes: &[u8]) -> Result<Vec<ArchiveKill>, ArchiveError> {
    let decoder = bzip2::read::BzDecoder::new(bytes);
    let mut archive = tar::Archive::new(decoder);
    let mut kills = Vec::new();
    let entries = archive
        .entries()
        .map_err(|error| ArchiveError(error.to_string()))?;
    for entry in entries {
        let mut entry = entry.map_err(|error| ArchiveError(error.to_string()))?;
        let is_json = entry
            .path()
            .ok()
            .is_some_and(|path| path.extension().is_some_and(|ext| ext == "json"));
        if !is_json {
            continue;
        }
        let mut content = Vec::new();
        entry
            .read_to_end(&mut content)
            .map_err(|error| ArchiveError(error.to_string()))?;
        match serde_json::from_slice::<ArchiveKill>(&content) {
            Ok(kill) => kills.push(kill),
            Err(error) => debug!(%error, "skipping an unreadable archive entry"),
        }
    }
    Ok(kills)
}

/// 下载并入库一天的 EVE Ref 归档；返回归档里的条数。
async fn ingest_day(client: &ArchiveClient, db: &KillsDb, day: &str) -> Result<i64, ArchiveError> {
    let bytes = client.day_file(day).await?;
    let kills = tokio::task::spawn_blocking(move || parse_archive(&bytes))
        .await
        .map_err(|error| ArchiveError(error.to_string()))??;
    let found = i64::try_from(kills.len()).unwrap_or(i64::MAX);
    let added = db
        .insert_archive(&kills)
        .await
        .map_err(|error| ArchiveError(error.to_string()))?;
    info!(day, found, added, "everef archive day ingested");
    Ok(found)
}

fn db_error(error: sqlx::Error) -> ArchiveError {
    ArchiveError(error.to_string())
}

/// 某个 UTC 日（`YYYY-MM-DD`）的起止时间 [from, to)。
fn day_range(day: &str) -> Option<(i64, i64)> {
    let from = crate::time::parse_iso(&format!("{day}T00:00:00Z"))?;
    Some((from, from + 86_400))
}

/// R2Z2 是否可以请求：被限流期间不请求。
async fn r2z2_allowed(db: &KillsDb, now: i64) -> bool {
    db.blocked_until().await.unwrap_or(0) <= now
}

fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| i64::try_from(elapsed.as_secs()).unwrap_or(0))
}

/// 一天对账里 R2Z2 / ESI 这部分做了什么。
#[derive(Default)]
struct Fetched {
    /// 从 ESI 补回并写入的条数
    added: usize,
    /// 缺口都处理完时的时间（见 `fetch_missing`），否则为 0
    index_at: i64,
    /// 取到了 R2Z2 索引
    indexed: bool,
}

/// 用 R2Z2 的当日索引找出库里缺的击杀，再逐封向 ESI 取。最多补 `RECONCILE_MAX_PER_DAY` 封。
/// R2Z2 被限流时记下封禁并返回；ESI 出问题时停在这里，下一轮继续。
async fn fetch_missing(
    reconciler: &Reconciler,
    db: &KillsDb,
    day: &str,
    range: (i64, i64),
) -> Result<Fetched, ArchiveError> {
    let mut outcome = Fetched::default();
    let compact = day.replace('-', "");
    let index = match reconciler.r2z2.history_day(&compact).await {
        Ok(index) => index,
        Err(error) => {
            warn!(%error, day, "r2z2 history index unavailable");
            if let R2z2Error::RateLimited(_) = error {
                remember_block(db, error.wait(std::time::Duration::ZERO)).await;
            }
            return Ok(outcome);
        }
    };
    let present: HashSet<i64> = db.ids_between(range.0, range.1).await.map_err(db_error)?;
    let mut missing: Vec<(i64, String)> = index
        .into_iter()
        .filter_map(|(id, hash)| Some((id.parse::<i64>().ok()?, hash)))
        .filter(|(id, _)| !present.contains(id))
        .collect();
    missing.sort_unstable();
    let total_missing = missing.len();
    missing.truncate(RECONCILE_MAX_PER_DAY);
    let mut fetched: Vec<(String, ArchiveKill)> = Vec::new();
    let mut stopped = false;
    for (id, hash) in missing {
        match reconciler
            .esi
            .get(&format!("/killmails/{id}/{hash}/"))
            .await
        {
            Ok(upstream) => match ArchiveKill::from_slice_with_id(id, &upstream.body) {
                Ok(kill) => fetched.push((hash, kill)),
                Err(error) => warn!(%error, id, "cannot read the esi killmail"),
            },
            // 这一封 ESI 没有（或被拒）：跳过，别的照取
            Err(UpstreamError::Status(404 | 400 | 422)) => {
                warn!(id, "esi has no such killmail, skipping it");
            }
            // 闸门关着、限流、网络或 5xx：停下，已取到的先写，下一轮继续
            Err(error) => {
                warn!(%error, day, "esi killmail fetch stopped, will continue next round");
                stopped = true;
                break;
            }
        }
    }
    outcome.added = usize::try_from(db.insert_reconciled(&fetched).await.map_err(db_error)?)
        .unwrap_or(usize::MAX);
    // 只有这一天的缺口都处理过（没被条数上限截断、ESI 也没中途停下）才记取索引的时间，
    // 之后至少隔 `INDEX_MIN_INTERVAL_SECS` 才再取；否则下一轮接着补
    if total_missing <= RECONCILE_MAX_PER_DAY && !stopped {
        outcome.index_at = now_secs();
    }
    outcome.indexed = true;
    if total_missing > RECONCILE_MAX_PER_DAY {
        info!(
            day,
            remaining = total_missing - RECONCILE_MAX_PER_DAY,
            "kills reconcile capped, the rest follows next round"
        );
    }
    Ok(outcome)
}

/// 处理一天：先按 EVE Ref 归档，再按 zKill 的当日总数对账，最后按库里实际条数记录是否完整。
struct DayInput<'a> {
    day: &'a str,
    size: i64,
    everef: Option<i64>,
    zkill: Option<i64>,
    record: Option<DayRecord>,
    /// 这一天要不要（即使已经完整也）重新对账
    recheck: bool,
}

async fn process_day(
    client: &ArchiveClient,
    db: &KillsDb,
    input: DayInput<'_>,
    r2z2_open: &mut bool,
) -> Result<bool, ArchiveError> {
    let DayInput {
        day,
        size,
        everef,
        zkill,
        record,
        recheck,
    } = input;
    let Some(range) = day_range(day) else {
        return Ok(false);
    };
    let expected = match (everef, zkill) {
        (None, None) => None,
        (a, b) => Some(a.unwrap_or(0).max(b.unwrap_or(0))),
    };
    let reconciling = zkill.is_some();
    let was_complete = record.is_some_and(|record| record.complete);
    let seen_size = record.map(|record| record.size);
    // 原有行为：完整的天不再碰；不完整但归档没变的天也不重新下载
    if !reconciling && record.is_some() && (was_complete || seen_size == Some(size)) {
        return Ok(false);
    }
    if reconciling && was_complete && !recheck {
        return Ok(false);
    }
    let mut stored = db.count_between(range.0, range.1).await.map_err(db_error)?;
    let mut ingested: Option<i64> = None;
    let short = |stored: i64| expected.is_none_or(|expected| stored < expected);
    // 原文列是后加的：迁移把每一天的大小记成 REBUILD_SIZE，这样的天条数够了也重新下载一遍
    let rebuild = seen_size == Some(REBUILD_SIZE);
    if (short(stored) || rebuild) && seen_size != Some(size) {
        ingested = Some(ingest_day(client, db, day).await?);
        stored = db.count_between(range.0, range.1).await.map_err(db_error)?;
    }
    let mut fetched = Fetched::default();
    if let (Some(reconciler), Some(zkill)) = (&client.reconciler, zkill) {
        let last_index = record.map_or(0, |record| record.zindex_at);
        let due = now_secs() - last_index >= INDEX_MIN_INTERVAL_SECS;
        if stored < zkill && *r2z2_open && due {
            fetched = fetch_missing(reconciler, db, day, range).await?;
            if !fetched.indexed {
                // 没取到（多半被限流了）：本轮不再碰 R2Z2
                *r2z2_open = r2z2_allowed(db, now_secs()).await;
            }
            stored = db.count_between(range.0, range.1).await.map_err(db_error)?;
        }
    }
    let complete = !short(stored);
    db.record_reconciled_day(
        day,
        &DayRecord {
            size,
            complete,
            kills: stored,
            zkill: zkill.unwrap_or_else(|| record.map_or(0, |record| record.zkill)),
            zindex_at: fetched.index_at,
        },
    )
    .await
    .map_err(db_error)?;
    if reconciling {
        info!(
            day,
            expected = expected.unwrap_or(0),
            everef = everef.unwrap_or(0),
            zkill = zkill.unwrap_or(0),
            stored,
            fetched = fetched.added,
            complete,
            "kills day reconciled"
        );
    } else if let Some(found) = ingested {
        info!(day, found, stored, complete, "everef archive day recorded");
    }
    Ok(ingested.is_some())
}

/// 一轮回填：从昨天往前 `days` 天里，清单里有、而且还没完整入库的，按新到旧一个个来。
/// 打开了对账时，还会读 R2Z2 的每日总数，对最近 `RECHECK_DAYS` 天（和升级后第一轮的全部天）重新核对。
///
/// 返回值：这一轮有没有因为“昨天的归档还没发布”（或清单读不到）而没做完，调用方据此稍后重试。
/// 更早的天没有归档是永久的缺口，不算。
pub async fn run_round(client: &ArchiveClient, db: &KillsDb, days: u32, today: i64) -> bool {
    let mut unpublished = false;
    let totals = match client.totals().await {
        Ok(totals) => totals,
        Err(error) => {
            warn!(%error, "everef totals unavailable, skipping this round");
            return true;
        }
    };
    // R2Z2 的每日总数：读不到（网络、封禁）就只按原逻辑跑，不改任何天的完整标记
    let mut zkill_totals: Option<HashMap<String, i64>> = None;
    if let Some(reconciler) = &client.reconciler {
        if r2z2_allowed(db, now_secs()).await {
            match reconciler.r2z2.history_totals().await {
                Ok(totals) => zkill_totals = Some(totals),
                Err(error) => {
                    warn!(%error, "r2z2 history totals unavailable, reconcile skipped this round");
                    if let R2z2Error::RateLimited(_) = error {
                        remember_block(db, error.wait(std::time::Duration::ZERO)).await;
                    }
                }
            }
        } else {
            info!("r2z2 is blocked, reconcile skipped this round");
        }
    }
    let first_pass =
        zkill_totals.is_some() && db.state_i64(RECONCILE_DONE_KEY).await.ok().flatten() != Some(1);
    let mut r2z2_open = zkill_totals.is_some();

    // 要看的天（离今天的天数）：回填范围，加上第一轮里 kills_days 里更早、但还在保留期内的天
    let mut backs: Vec<i64> = (1..=i64::from(days)).collect();
    if first_pass {
        let retention = client
            .reconciler
            .as_ref()
            .map_or(0, |reconciler| i64::from(reconciler.retention_days));
        if let Ok(recorded) = db.recorded_days().await {
            for day in recorded {
                let Some((from, _)) = day_range(&day) else {
                    continue;
                };
                let back = (today - from) / 86_400;
                if back > i64::from(days) && back <= retention {
                    backs.push(back);
                }
            }
        }
    }
    // 等着重写原文的天：保留期内的都要重下，不限于回填范围
    if let Ok(rebuild) = db.rebuild_days().await {
        for day in rebuild {
            let Some((from, _)) = day_range(&day) else {
                continue;
            };
            let back = (today - from) / 86_400;
            if back >= 1 && !backs.contains(&back) {
                backs.push(back);
            }
        }
    }
    let mut indexes: HashMap<String, HashMap<String, i64>> = HashMap::new();
    let mut finished = true;
    for back in backs {
        let day = day_string(today - back * 86_400);
        let year = day[..4].to_owned();
        if !indexes.contains_key(&year) {
            match client.year_index(&year).await {
                Ok(index) => {
                    indexes.insert(year.clone(), index);
                }
                Err(error) => {
                    warn!(%error, year, "everef index unavailable");
                    unpublished |= back == 1;
                    finished = false;
                    continue;
                }
            }
        }
        let Some(size) = indexes
            .get(&year)
            .and_then(|index| index.get(&format!("killmails-{day}.tar.bz2")))
            .copied()
        else {
            unpublished |= back == 1; // 昨天的归档还没发布：稍后重试；更早的缺口是永久的
            continue;
        };
        let record = match db.day_record(&day).await {
            Ok(record) => record,
            Err(error) => {
                error!(%error, day, "cannot read archive state");
                return unpublished;
            }
        };
        let key = day.replace('-', "");
        let input = DayInput {
            day: &day,
            size,
            everef: totals.get(&key).copied(),
            zkill: zkill_totals
                .as_ref()
                .and_then(|totals| totals.get(&key).copied()),
            record,
            recheck: first_pass || back <= RECHECK_DAYS,
        };
        match process_day(client, db, input, &mut r2z2_open).await {
            // 下载过归档文件才需要和下一个文件隔开
            Ok(true) => tokio::time::sleep(GAP_BETWEEN_FILES).await,
            Ok(false) => {}
            Err(error) => {
                warn!(%error, day, "everef archive day failed, will retry next round");
                finished = false;
                tokio::time::sleep(GAP_BETWEEN_FILES).await;
            }
        }
    }
    if finished {
        if let Err(error) = db.set_state_i64(RAW_REBUILD_KEY, 0).await {
            warn!(%error, "cannot record the raw rebuild");
        }
    }
    if first_pass && finished {
        if let Err(error) = db.set_state_i64(RECONCILE_DONE_KEY, 1).await {
            warn!(%error, "cannot record the first reconcile pass");
        }
    }
    unpublished
}

/// 回填的一次执行（给每日调度用）：昨天的归档还没发布就返回 `Retry`。
pub async fn run_once(client: &ArchiveClient, db: &KillsDb, days: u32) -> eve_core::daily::Outcome {
    let today = day_start(
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |elapsed| i64::try_from(elapsed.as_secs()).unwrap_or(0)),
    );
    if run_round(client, db, days, today).await {
        eve_core::daily::Outcome::Retry("yesterday's archive is not published yet".to_owned())
    } else {
        eve_core::daily::Outcome::Done
    }
}

/// 回填：启动时一次，之后每天在统一的维护时间；昨天的归档没发布就每小时再试，最多 6 次。永不返回。
pub async fn run(client: Arc<ArchiveClient>, db: Arc<KillsDb>, days: u32, check_minute: u32) {
    info!(days, "kills backfill from EVE Ref enabled");
    eve_core::daily::run_forever(
        "kills-backfill",
        check_minute,
        UNPUBLISHED_RETRY,
        move || {
            let (client, db) = (Arc::clone(&client), Arc::clone(&db));
            eve_core::daily::boxed(async move { run_once(&client, &db, days).await })
        },
    )
    .await;
}
