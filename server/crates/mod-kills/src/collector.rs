//! R2Z2 采集：先取当前序号，之后逐个取 `{sequence}.json`，404 表示追上了，等一会儿再试。
//! 遵守 zKillboard 的要求：描述性 UA、gzip、每 IP 不超过 15 次/秒、404 后至少等 6 秒。

use std::sync::Arc;
use std::time::{Duration, Instant};

use reqwest::StatusCode;
use tracing::{debug, error, info, warn};

use crate::db::KillsDb;
use crate::model::R2z2Entry;
use crate::time::format_iso;

/// 追上之后落后超过这么多个序号（且文件已经取不到）就直接跳到当前序号。
const RATE_LIMIT_MIN_WAIT: Duration = Duration::from_secs(60);
const RATE_LIMIT_MAX_WAIT: Duration = Duration::from_secs(3600);
/// R2Z2 封禁（429 `temporarily_blocked`）不带 Retry-After，文档说一小时后再试；
/// 封禁期间继续请求只会让封禁更久
const RATE_LIMIT_DEFAULT_WAIT: Duration = Duration::from_secs(3600);
/// 其他错误（网络、5xx）连续出现时，等待时间翻倍，最长到这么久，别在对方出问题时一直敲
const ERROR_MAX_WAIT: Duration = Duration::from_secs(300);
/// 追平后这么久还没有任何新击杀，才怀疑文件已过期、去查一次 sequence.json
const STALL_BEFORE_GAP_CHECK: Duration = Duration::from_secs(300);
const GAP_THRESHOLD: i64 = 2000;
/// sequence.json 每 51 封更新一次：落后不超过这个数算还在实时边缘
const HEAD_UPDATE_STEP: i64 = 51;
const PROGRESS_EVERY: u64 = 500;
const SAVE_SEQUENCE_EVERY: u64 = 20;

#[derive(Debug)]
pub enum R2z2Error {
    Network(String),
    Status(u16),
    /// 被限流（429）；带上服务端要求的等待时间
    RateLimited(Duration),
    Parse(String),
}

impl std::fmt::Display for R2z2Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Network(message) => write!(f, "network error: {message}"),
            Self::Status(status) => write!(f, "unexpected status {status}"),
            Self::RateLimited(wait) => write!(f, "rate limited, retry after {}s", wait.as_secs()),
            Self::Parse(message) => write!(f, "cannot parse response: {message}"),
        }
    }
}

impl R2z2Error {
    /// 出错后等多久：被限流时按服务端给的时间（至少一分钟，最多十分钟），其余用默认值。
    pub fn wait(&self, default: Duration) -> Duration {
        match self {
            Self::RateLimited(wait) => (*wait)
                .clamp(RATE_LIMIT_MIN_WAIT, RATE_LIMIT_MAX_WAIT)
                .max(default),
            _ => default,
        }
    }
}

fn check_rate_limit(response: &reqwest::Response) -> Result<(), R2z2Error> {
    // 文档：被限制访问会收到 403（UA 为空也是 403）；和 429 一样按封禁处理，等一小时，期间不再请求
    if response.status() == StatusCode::FORBIDDEN {
        return Err(R2z2Error::RateLimited(RATE_LIMIT_DEFAULT_WAIT));
    }
    if response.status() == StatusCode::TOO_MANY_REQUESTS {
        let seconds = response
            .headers()
            .get(reqwest::header::RETRY_AFTER)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.parse::<u64>().ok())
            .unwrap_or(RATE_LIMIT_DEFAULT_WAIT.as_secs());
        return Err(R2z2Error::RateLimited(Duration::from_secs(seconds)));
    }
    Ok(())
}

pub enum Fetched {
    Entry(Box<R2z2Entry>),
    NotFound,
}

pub struct R2z2Client {
    http: reqwest::Client,
    base: String,
}

impl R2z2Client {
    pub fn new(base: &str, user_agent: &str) -> Self {
        let http = reqwest::Client::builder()
            .user_agent(user_agent)
            .timeout(Duration::from_secs(30))
            .gzip(true)
            .build()
            .expect("http client builds");
        Self {
            http,
            base: base.trim_end_matches('/').to_owned(),
        }
    }

    async fn get(&self, path: &str) -> Result<reqwest::Response, R2z2Error> {
        let url = format!("{}{path}", self.base);
        let started = Instant::now();
        let response = self
            .http
            .get(&url)
            .send()
            .await
            .map_err(|error| R2z2Error::Network(error.to_string()))?;
        debug!(
            url = %url,
            status = response.status().as_u16(),
            latency_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX),
            "r2z2 request"
        );
        Ok(response)
    }

    /// 当前序号（更新粒度是每 51 封，只用来定起点和发现缺口）。
    pub async fn current_sequence(&self) -> Result<i64, R2z2Error> {
        let response = self.get("/ephemeral/sequence.json").await?;
        check_rate_limit(&response)?;
        if !response.status().is_success() {
            return Err(R2z2Error::Status(response.status().as_u16()));
        }
        let value: serde_json::Value = response
            .json()
            .await
            .map_err(|error| R2z2Error::Parse(error.to_string()))?;
        value["sequence"]
            .as_i64()
            .ok_or_else(|| R2z2Error::Parse("missing sequence".to_owned()))
    }

    /// 每个 UTC 日的击杀总数（`YYYYMMDD` -> 数量），一天缓存一次。
    pub async fn history_totals(
        &self,
    ) -> Result<std::collections::HashMap<String, i64>, R2z2Error> {
        self.history_json("/history/totals.json").await
    }

    /// 某个 UTC 日全部击杀的索引（`killID` -> hash）。
    pub async fn history_day(
        &self,
        day: &str,
    ) -> Result<std::collections::HashMap<String, String>, R2z2Error> {
        self.history_json(&format!("/history/{day}.json")).await
    }

    async fn history_json<T: serde::de::DeserializeOwned>(
        &self,
        path: &str,
    ) -> Result<T, R2z2Error> {
        let response = self.get(path).await?;
        check_rate_limit(&response)?;
        if !response.status().is_success() {
            return Err(R2z2Error::Status(response.status().as_u16()));
        }
        response
            .json()
            .await
            .map_err(|error| R2z2Error::Parse(error.to_string()))
    }

    pub async fn fetch(&self, sequence: i64) -> Result<Fetched, R2z2Error> {
        let response = self.get(&format!("/ephemeral/{sequence}.json")).await?;
        check_rate_limit(&response)?;
        match response.status() {
            StatusCode::NOT_FOUND => Ok(Fetched::NotFound),
            status if status.is_success() => {
                let entry: R2z2Entry = response
                    .json()
                    .await
                    .map_err(|error| R2z2Error::Parse(error.to_string()))?;
                Ok(Fetched::Entry(Box::new(entry)))
            }
            status => Err(R2z2Error::Status(status.as_u16())),
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Pacing {
    /// 两次成功请求之间的间隔
    pub pace: Duration,
    /// 404 后等多久
    pub not_found_wait: Duration,
    /// 出错后等多久
    pub error_wait: Duration,
}

impl Default for Pacing {
    fn default() -> Self {
        // 文档的示例是每封之后睡 100 毫秒（10 次/秒），上限是 15 次/秒，这里和示例一致，留足余量；
        // 404 后等 10 秒（文档要求至少 6 秒；404 太多会被封 IP）
        Self {
            pace: Duration::from_millis(100),
            not_found_wait: Duration::from_secs(10),
            error_wait: Duration::from_secs(15),
        }
    }
}

fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| {
            i64::try_from(elapsed.as_secs()).unwrap_or(i64::MAX)
        })
}

/// 采集循环，永不返回。
pub async fn run(client: Arc<R2z2Client>, db: Arc<KillsDb>, pacing: Pacing) {
    // 重启前被限流的话，先等到解封时间
    if let Ok(until) = db.blocked_until().await {
        let left = until - now_secs();
        if left > 0 {
            info!(
                wait_s = left,
                "r2z2 asked us to wait before the restart, waiting"
            );
            tokio::time::sleep(Duration::from_secs(left as u64)).await;
        }
    }
    let mut next = loop {
        match start_sequence(&client, &db).await {
            Ok(sequence) => break sequence,
            Err((error, wait)) => {
                error!(%error, wait_s = wait.as_secs(), "kills collector cannot determine the start sequence");
                remember_block(&db, wait).await;
                tokio::time::sleep(wait.max(pacing.error_wait)).await;
            }
        }
    };
    info!(sequence = next, "kills collector started");
    if let Err(error) = db.ensure_coverage(now_secs()).await {
        error!(%error, "cannot record kills coverage start");
    }

    let mut caught_up = false;
    let mut ingested = 0_u64;
    let mut since_save = 0_u64;
    let mut last_new = Instant::now();
    let mut gap_checked_at: Option<Instant> = None;
    // 最近一次读到的 sequence.json
    let mut known_head: Option<i64> = None;
    let mut failures = 0_u32;

    loop {
        let result = client.fetch(next).await;
        if result.is_ok() {
            failures = 0;
        }
        match result {
            Ok(Fetched::Entry(entry)) => {
                match db.insert(&entry).await {
                    Ok(true) => ingested += 1,
                    Ok(false) => debug!(kill_id = entry.killmail_id, "kill already stored"),
                    Err(error) => {
                        // 写库失败就别往前走，免得丢数据
                        error!(%error, sequence = next, "cannot store kill");
                        tokio::time::sleep(pacing.error_wait).await;
                        continue;
                    }
                }
                last_new = Instant::now();
                next += 1;
                since_save += 1;
                if since_save >= SAVE_SEQUENCE_EVERY {
                    save(&db, next - 1).await;
                    since_save = 0;
                }
                if ingested > 0 && ingested.is_multiple_of(PROGRESS_EVERY) {
                    info!(
                        sequence = next - 1,
                        ingested, caught_up, "kills ingest progress"
                    );
                }
                tokio::time::sleep(pacing.pace).await;
            }
            Ok(Fetched::NotFound) => {
                save(&db, next - 1).await;
                since_save = 0;
                // sequence.json 请求太多也会被封：启动后查一次，之后只有长时间没有新击杀才再查
                let check_gap = gap_checked_at.is_none_or(|at| {
                    at.elapsed() >= STALL_BEFORE_GAP_CHECK
                        && last_new.elapsed() >= STALL_BEFORE_GAP_CHECK
                });
                let current = if check_gap {
                    gap_checked_at = Some(Instant::now());
                    client.current_sequence().await
                } else {
                    Err(R2z2Error::Status(0))
                };
                match current {
                    Ok(current) => {
                        known_head = Some(current);
                        if current - next > GAP_THRESHOLD {
                            warn!(
                                from = next,
                                to = current,
                                "kills sequence gap: files are gone, skipping ahead"
                            );
                            next = current;
                            caught_up = false;
                            if let Err(error) = db.reset_coverage(now_secs()).await {
                                error!(%error, "cannot reset kills coverage");
                            }
                            continue;
                        }
                        if current - next > HEAD_UPDATE_STEP {
                            // 落后不多却一直 404：中间缺了一个文件？只再看一次下一个
                            match client.fetch(next + 1).await {
                                Ok(Fetched::Entry(entry)) => match db.insert(&entry).await {
                                    Ok(_) => {
                                        warn!(sequence = next, "kills sequence hole, skipping one");
                                        if let Err(error) = db.add_hole_skipped().await {
                                            error!(%error, "cannot count the skipped hole");
                                        }
                                        last_new = Instant::now();
                                        next += 2;
                                        save(&db, next - 1).await;
                                        since_save = 0;
                                        continue;
                                    }
                                    Err(error) => {
                                        error!(%error, sequence = next + 1, "cannot store kill");
                                    }
                                },
                                Ok(Fetched::NotFound) => {}
                                Err(error) => {
                                    warn!(%error, sequence = next + 1, "hole check failed");
                                    if matches!(error, R2z2Error::RateLimited(_)) {
                                        let wait = error.wait(Duration::ZERO);
                                        remember_block(&db, wait).await;
                                        tokio::time::sleep(wait).await;
                                        continue;
                                    }
                                }
                            }
                        }
                    }
                    Err(R2z2Error::RateLimited(wait)) => {
                        let wait = R2z2Error::RateLimited(wait).wait(Duration::ZERO);
                        remember_block(&db, wait).await;
                        tokio::time::sleep(wait).await;
                        continue;
                    }
                    Err(_) => {}
                }
                // 已知落后（中间缺文件）时不刷新追平时间：战报要靠它判断结果是不是最新
                if known_head.is_none_or(|head| head <= next + HEAD_UPDATE_STEP) {
                    if let Err(error) = db.mark_caught_up(now_secs()).await {
                        warn!(%error, "cannot record kills catch-up time");
                    }
                }
                if !caught_up {
                    caught_up = true;
                    info!(
                        sequence = next - 1,
                        ingested, "kills collector caught up with the live feed"
                    );
                }
                tokio::time::sleep(pacing.not_found_wait).await;
            }
            Err(error) => {
                failures = failures.saturating_add(1);
                let backoff = pacing
                    .error_wait
                    .saturating_mul(1 << (failures - 1).min(4))
                    .min(ERROR_MAX_WAIT.max(pacing.error_wait));
                let wait = error.wait(backoff);
                warn!(%error, sequence = next, wait_s = wait.as_secs(), "r2z2 fetch failed, will retry");
                if matches!(error, R2z2Error::RateLimited(_)) {
                    remember_block(&db, wait).await;
                }
                tokio::time::sleep(wait).await;
            }
        }
    }
}

/// 把“要等到什么时候”记进库里（只记限流造成的长等待）。
pub(crate) async fn remember_block(db: &KillsDb, wait: Duration) {
    if wait >= RATE_LIMIT_MIN_WAIT {
        if let Err(error) = db
            .set_blocked_until(now_secs() + wait.as_secs() as i64)
            .await
        {
            error!(%error, "cannot remember the r2z2 block");
        }
    }
}

async fn start_sequence(client: &R2z2Client, db: &KillsDb) -> Result<i64, (String, Duration)> {
    let stored = db
        .last_sequence()
        .await
        .map_err(|error| (error.to_string(), Duration::ZERO))?;
    if stored > 0 {
        return Ok(stored + 1);
    }
    client
        .current_sequence()
        .await
        .map_err(|error| (error.to_string(), error.wait(Duration::ZERO)))
}

async fn save(db: &KillsDb, sequence: i64) {
    if let Err(error) = db.set_last_sequence(sequence).await {
        error!(%error, sequence, "cannot save the kills sequence");
    }
}

/// 清理超过保留天数的击杀；由每日调度（`DAILY_CHECK_TIME`）调用，不在采集循环里。
pub async fn purge(db: &KillsDb, retention_days: u32) {
    let cutoff = now_secs() - i64::from(retention_days) * 86_400;
    match db.purge_before(cutoff).await {
        Ok(removed) => info!(removed, before = %format_iso(cutoff), "kills retention purge"),
        Err(error) => error!(%error, "kills retention purge failed"),
    }
}
