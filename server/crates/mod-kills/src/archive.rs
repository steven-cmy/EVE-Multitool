//! EVE Ref 的每日击杀归档（<https://data.everef.net/killmails/>）：用来回填 R2Z2 实时流开始之前的历史，
//! 这样战报窗口不用再翻 zKill。数据来源：EVE Ref（everef.net），内容是 ESI 的原始击杀邮件，
//! 没有 zKill 的 `zkb` 信息。
//!
//! 按文档的要求：只下载需要的文件、一次一个、文件之间留间隔、用文件大小判断是否变过
//! （站点不再返回 ETag / Last-Modified）、带描述性 User-Agent。

use std::collections::HashMap;
use std::io::Read;
use std::sync::Arc;
use std::time::Duration;

use serde::Deserialize;
use tracing::{debug, error, info, warn};

use crate::db::KillsDb;
use crate::model::ArchiveKill;
use crate::time::{day_start, day_string};

/// 两个文件之间至少隔这么久
const GAP_BETWEEN_FILES: Duration = Duration::from_secs(3);
/// 昨天的归档还没发布时，每隔多久再看一次、最多几次（EVE Ref 每天几点出归档没有公开的承诺）
pub const UNPUBLISHED_RETRY: eve_core::daily::Retry = eve_core::daily::Retry {
    wait: Duration::from_secs(3600),
    max: 6,
};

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

pub struct ArchiveClient {
    http: reqwest::Client,
    base: String,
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
        }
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

/// 处理一天：下载、入库、记录是否完整（条数不少于 EVE Ref 公布的总数才算完整）。
async fn ingest_day(
    client: &ArchiveClient,
    db: &KillsDb,
    day: &str,
    size: i64,
    expected: Option<i64>,
) -> Result<(), ArchiveError> {
    let bytes = client.day_file(day).await?;
    let kills = tokio::task::spawn_blocking(move || parse_archive(&bytes))
        .await
        .map_err(|error| ArchiveError(error.to_string()))??;
    let found = i64::try_from(kills.len()).unwrap_or(i64::MAX);
    let added = db
        .insert_archive(&kills)
        .await
        .map_err(|error| ArchiveError(error.to_string()))?;
    let complete = expected.is_some_and(|total| found >= total);
    db.record_day(day, size, complete, found)
        .await
        .map_err(|error| ArchiveError(error.to_string()))?;
    info!(day, found, added, complete, "everef archive day ingested");
    Ok(())
}

/// 一轮回填：从昨天往前 `days` 天里，清单里有、而且还没完整入库的，按新到旧一个个来。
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
    let mut indexes: HashMap<String, HashMap<String, i64>> = HashMap::new();
    for back in 1..=i64::from(days) {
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
        match db.day_state(&day).await {
            Ok(Some((_, true))) => continue,
            Ok(Some((seen, false))) if seen == size => continue, // 没变过，等它更新
            Ok(_) => {}
            Err(error) => {
                error!(%error, day, "cannot read archive state");
                return unpublished;
            }
        }
        let expected = totals.get(&day.replace('-', "")).copied();
        if let Err(error) = ingest_day(client, db, &day, size, expected).await {
            warn!(%error, day, "everef archive day failed, will retry next round");
        }
        tokio::time::sleep(GAP_BETWEEN_FILES).await;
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
