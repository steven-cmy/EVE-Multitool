//! zKill 附加信息（点数、ISK 价值、NPC/Solo/Awox 标记）的懒加载。
//!
//! EVE Ref 归档回填的击杀只有 ESI 原文，没有这些字段，而它们只有 zKillboard 提供。
//! 这里不在采集或回填时取，而是前端打开某场战斗时，通过 `POST /v1/kills/zkb` 登记“想要哪些击杀”，
//! 由这个后台工作协程补进库里；已经有的不重取。同一星系一次查询能盖住多封时批量取
//! （见 [`crate::batch`]），其余一封一封取。批量和逐封各一条串行队列，互不等待，共用限速器。
//!
//! 只用文档里的 `GET /api/{修饰符}/` 和 `GET /api/killID/{id}/`（<https://zkillboard.com/api/docs/>），并遵守：
//! 描述性 User-Agent、gzip、保留路径末尾的 `/`、不带查询串、单线程串行并限速、
//! 429 按 `Retry-After` 等（封禁时间存库，重启后接着等）、403 视为封禁停手、5xx 和网络错误指数退避、
//! 200 里带 `error` 字段也当错误处理、不足 5 分钟的击杀接口不返回（返回空数组），隔一段时间再试。

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use tokio::sync::Mutex;
use tokio::time::Instant;

use reqwest::StatusCode;
use serde_json::value::RawValue;
use tracing::{debug, error, info, warn};

use crate::batch::{Batcher, Query, PAGE_SIZE};
use crate::db::KillsDb;
use crate::model::{EsiKillmail, ZkbInput};
use crate::time::parse_iso;

/// 登记之后多久内还算“想要”：超过这个时间没人再要，就不取了。
pub const WANTED_TTL_SECS: i64 = 24 * 3600;
/// 一次登记最多接受多少个击杀 ID。
pub const MAX_REQUEST_IDS: usize = 5000;
/// 429 没给 `Retry-After`、或 403 时，停手多久。
const BLOCK_DEFAULT: Duration = Duration::from_secs(3600);
const BLOCK_MIN: Duration = Duration::from_secs(60);
const BLOCK_MAX: Duration = Duration::from_secs(6 * 3600);
const ERROR_MAX_WAIT: Duration = Duration::from_secs(300);
/// 接口说“不足 5 分钟的击杀不返回”：这么新的击杀取不到时，过一阵再试。
const FRESH_KILL_SECS: i64 = 3600;
const FRESH_RETRY_SECS: i64 = 15 * 60;
/// 老的击杀取不到（zKill 没收录）时，多久后才再试。
const MISSING_RETRY_SECS: i64 = 6 * 3600;
/// 批量查询的超时：zKill 没缓存过的查询实测要半分钟到一分钟，等不起，超时就改走逐封。
const QUERY_TIMEOUT: Duration = Duration::from_secs(10);
/// 批量请求超过这么久还没回来，逐封队列不再等它挑下一批，先取别的。
const SLOW_AFTER: Duration = Duration::from_secs(2);
const BLOCK_KEY: &str = "zkill_blocked_until";

#[derive(Debug)]
pub enum ZkillError {
    Network(String),
    Timeout,
    Status(u16),
    /// 被限流或封禁（429 / 403）；带上要等多久
    Blocked(Duration),
    Parse(String),
}

impl std::fmt::Display for ZkillError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Network(message) => write!(f, "network error: {message}"),
            Self::Timeout => write!(f, "request timed out"),
            Self::Status(status) => write!(f, "unexpected status {status}"),
            Self::Blocked(wait) => write!(f, "blocked, wait {}s", wait.as_secs()),
            Self::Parse(message) => write!(f, "cannot parse response: {message}"),
        }
    }
}

/// zKill 对某封击杀的回答。
#[derive(Debug)]
pub enum ZkbFetched {
    Found {
        hash: String,
        zkb: Box<ZkbInput>,
    },
    /// 空数组：zKill 没有这封，或者还太新
    Missing,
}

/// 批量查询返回的一封击杀。
#[derive(Debug)]
pub struct BatchEntry {
    pub killmail_id: i64,
    pub hash: String,
    pub zkb: ZkbInput,
    /// ESI 原文（解析结果和原样文本）
    pub esi: Option<(EsiKillmail, Box<RawValue>)>,
}

pub struct ZkillClient {
    http: reqwest::Client,
    base: String,
    query_timeout: Duration,
    /// 两条队列共用的限速器：两次请求的间隔（毫秒，0 表示不限），和下一次最早什么时候发
    pace_ms: AtomicU64,
    next_at: Mutex<Option<Instant>>,
}

impl ZkillClient {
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
            query_timeout: QUERY_TIMEOUT,
            pace_ms: AtomicU64::new(0),
            next_at: Mutex::new(None),
        }
    }

    #[must_use]
    pub fn with_query_timeout(mut self, timeout: Duration) -> Self {
        self.query_timeout = timeout;
        self
    }

    pub fn set_pace(&self, pace: Duration) {
        let millis = u64::try_from(pace.as_millis()).unwrap_or(u64::MAX);
        self.pace_ms.store(millis, Ordering::Relaxed);
    }

    fn pace(&self) -> Duration {
        Duration::from_millis(self.pace_ms.load(Ordering::Relaxed))
    }

    /// 排队发请求：和上一个请求的发出、返回都至少隔一个间隔。
    async fn wait_turn(&self) {
        let mut next = self.next_at.lock().await;
        if let Some(at) = *next {
            tokio::time::sleep_until(at).await;
        }
        *next = Some(Instant::now() + self.pace());
    }

    async fn hold_off(&self, wait: Duration) {
        // 没开限速时（测试里逐步调用）不拦
        if self.pace().is_zero() {
            return;
        }
        let until = Instant::now() + wait;
        let mut next = self.next_at.lock().await;
        if next.is_none_or(|at| at < until) {
            *next = Some(until);
        }
    }

    /// `GET /api/killID/{id}/`（路径末尾的斜杠必须保留，也不能带查询串）。
    pub async fn fetch(&self, kill_id: i64) -> Result<ZkbFetched, ZkillError> {
        let url = format!("{}/api/killID/{kill_id}/", self.base);
        let body = self.get(&url, None).await?;
        parse_response(kill_id, &body)
    }

    /// `GET /api/{修饰符}/page/{n}/`：最多 200 封，新的在前。
    pub async fn fetch_query(
        &self,
        path: &str,
        page: usize,
    ) -> Result<Vec<BatchEntry>, ZkillError> {
        let url = format!("{}/api/{path}/page/{page}/", self.base);
        let body = self.get(&url, Some(self.query_timeout)).await?;
        parse_list(&body)
    }

    async fn get(
        &self,
        url: &str,
        timeout: Option<Duration>,
    ) -> Result<serde_json::Value, ZkillError> {
        self.wait_turn().await;
        let result = self.send(url, timeout).await;
        match &result {
            Err(ZkillError::Blocked(wait)) => self.hold_off(*wait).await,
            _ => self.hold_off(self.pace()).await,
        }
        result
    }

    async fn send(
        &self,
        url: &str,
        timeout: Option<Duration>,
    ) -> Result<serde_json::Value, ZkillError> {
        let started = std::time::Instant::now();
        let mut request = self
            .http
            .get(url)
            .header(reqwest::header::ACCEPT, "application/json");
        if let Some(timeout) = timeout {
            request = request.timeout(timeout);
        }
        let response = request.send().await.map_err(network)?;
        debug!(
            url = %url,
            status = response.status().as_u16(),
            latency_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX),
            "zkill request"
        );
        match response.status() {
            StatusCode::FORBIDDEN => return Err(ZkillError::Blocked(BLOCK_DEFAULT)),
            StatusCode::TOO_MANY_REQUESTS => {
                let seconds = response
                    .headers()
                    .get(reqwest::header::RETRY_AFTER)
                    .and_then(|value| value.to_str().ok())
                    .and_then(|value| value.trim().parse::<u64>().ok());
                let wait = seconds.map_or(BLOCK_DEFAULT, Duration::from_secs);
                return Err(ZkillError::Blocked(wait.clamp(BLOCK_MIN, BLOCK_MAX)));
            }
            status if !status.is_success() => return Err(ZkillError::Status(status.as_u16())),
            _ => {}
        }
        response.json().await.map_err(|error| {
            if error.is_timeout() {
                ZkillError::Timeout
            } else {
                ZkillError::Parse(error.to_string())
            }
        })
    }
}

fn network(error: reqwest::Error) -> ZkillError {
    if error.is_timeout() {
        ZkillError::Timeout
    } else {
        ZkillError::Network(error.to_string())
    }
}

fn entries(body: &serde_json::Value) -> Result<&Vec<serde_json::Value>, ZkillError> {
    // 文档：即使 HTTP 状态是 200 也要看 JSON 里的 error 字段
    if let Some(message) = body.get("error") {
        return Err(ZkillError::Parse(format!("zkill error: {message}")));
    }
    body.as_array()
        .ok_or_else(|| ZkillError::Parse("response is not an array".to_owned()))
}

fn parse_zkb(zkb: &serde_json::Value) -> Result<(String, ZkbInput), ZkillError> {
    let hash = zkb["hash"].as_str().unwrap_or_default().to_owned();
    let mut parsed: ZkbInput = serde_json::from_value(zkb.clone())
        .map_err(|error| ZkillError::Parse(format!("bad zkb: {error}")))?;
    parsed.raw = serde_json::value::to_raw_value(zkb).ok();
    Ok((hash, parsed))
}

/// 列表里的每一项是 ESI 原文加一个 `zkb`；没有 id 或 zkb 的项跳过。
fn parse_list(body: &serde_json::Value) -> Result<Vec<BatchEntry>, ZkillError> {
    let mut parsed = Vec::new();
    for entry in entries(body)? {
        let Some(killmail_id) = entry["killmail_id"].as_i64() else {
            continue;
        };
        let Some(zkb) = entry.get("zkb") else {
            continue;
        };
        let (hash, zkb) = parse_zkb(zkb)?;
        let esi = entry.as_object().and_then(|fields| {
            let fields: BTreeMap<&String, &serde_json::Value> =
                fields.iter().filter(|(name, _)| *name != "zkb").collect();
            let raw = serde_json::value::to_raw_value(&fields).ok()?;
            let esi: EsiKillmail = serde_json::from_str(raw.get()).ok()?;
            Some((esi, raw))
        });
        parsed.push(BatchEntry {
            killmail_id,
            hash,
            zkb,
            esi,
        });
    }
    Ok(parsed)
}

fn parse_response(kill_id: i64, body: &serde_json::Value) -> Result<ZkbFetched, ZkillError> {
    let list = entries(body)?;
    let Some(entry) = list
        .iter()
        .find(|entry| entry["killmail_id"].as_i64() == Some(kill_id))
    else {
        return Ok(ZkbFetched::Missing);
    };
    let Some(zkb) = entry.get("zkb") else {
        return Ok(ZkbFetched::Missing);
    };
    let (hash, parsed) = parse_zkb(zkb)?;
    Ok(ZkbFetched::Found {
        hash,
        zkb: Box::new(parsed),
    })
}

#[derive(Debug, Clone, Copy)]
pub struct ZkbPacing {
    /// 两次请求之间的间隔
    pub pace: Duration,
    /// 没有要取的击杀时，多久看一次库
    pub idle: Duration,
    /// 出错后等多久（连续出错时翻倍）
    pub error_wait: Duration,
}

impl Default for ZkbPacing {
    fn default() -> Self {
        Self {
            pace: Duration::from_secs(1),
            idle: Duration::from_secs(5),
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

fn storage(error: sqlx::Error) -> (ZkillError, Duration) {
    (
        ZkillError::Network(error.to_string()),
        Duration::from_secs(30),
    )
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Step {
    /// 发了一次请求
    Sent,
    /// 有要补的，但现在轮不到这条队列
    Waiting,
    /// 没有要补的
    Idle,
}

type StepResult = Result<Step, (ZkillError, Duration)>;

/// 批量队列走一步：接着翻页、到点的后台重试，或给下一封待补的挑一次批量查询。
/// 挑不出查询的记为逐封。
pub async fn batch_step(
    client: &ZkillClient,
    db: &KillsDb,
    batcher: &Mutex<Batcher>,
    now: i64,
) -> StepResult {
    let (query, step) = {
        let mut state = batcher.lock().await;
        let mut query = match state.query.take() {
            Some(query) => Some(query),
            None => state.take_due_retry(now),
        };
        let mut step = Step::Idle;
        if query.is_none() {
            let queue = db
                .wanted_queue(now, WANTED_TTL_SECS)
                .await
                .map_err(storage)?;
            for (kill_id, ts) in queue {
                step = Step::Waiting;
                if state.decided_single(kill_id) {
                    continue;
                }
                query = state
                    .plan(db, now, WANTED_TTL_SECS, kill_id, ts)
                    .await
                    .map_err(storage)?;
                if query.is_some() {
                    break;
                }
                state.single.insert(kill_id, now);
            }
        }
        if let Some(query) = &query {
            state.claimed.clone_from(&query.targets);
            state.busy_since = Some(std::time::Instant::now());
        }
        (query, step)
    };
    let Some(query) = query else {
        return Ok(step);
    };
    let result = batch_page(client, db, batcher, query, now).await;
    let pending = {
        let mut state = batcher.lock().await;
        state.busy_since = None;
        state.retries_pending()
    };
    db.set_retry_pending(pending).await.map_err(storage)?;
    result.map(|()| Step::Sent)
}

/// 逐封队列走一步：取一封确定要逐封的；批量请求迟迟不回时，没被它盖住的也先取。
pub async fn single_step(
    client: &ZkillClient,
    db: &KillsDb,
    batcher: &Mutex<Batcher>,
    now: i64,
) -> StepResult {
    let queue = db
        .wanted_queue(now, WANTED_TTL_SECS)
        .await
        .map_err(storage)?;
    if queue.is_empty() {
        return Ok(Step::Idle);
    }
    let next = {
        let state = batcher.lock().await;
        let slow = state
            .busy_since
            .is_some_and(|since| since.elapsed() >= SLOW_AFTER);
        queue.into_iter().find(|(kill_id, _)| {
            !state.claimed.contains(kill_id) && (slow || state.decided_single(*kill_id))
        })
    };
    let Some((kill_id, ts)) = next else {
        return Ok(Step::Waiting);
    };
    match client.fetch(kill_id).await {
        Ok(ZkbFetched::Found { hash, zkb }) => {
            if let Err(error) = db.fill_zkb(kill_id, &hash, &zkb).await {
                error!(%error, kill_id, "cannot save zkb");
            } else if batcher.lock().await.slow.remove(&kill_id) {
                db.count_slow_filled(1).await.map_err(storage)?;
            }
        }
        Ok(ZkbFetched::Missing) => {
            let wait = if now - ts < FRESH_KILL_SECS {
                FRESH_RETRY_SECS
            } else {
                MISSING_RETRY_SECS
            };
            debug!(
                kill_id,
                retry_in_s = wait,
                "zkill has no data for this kill yet"
            );
            if let Err(error) = db.retry_zkb_after(kill_id, now + wait).await {
                error!(%error, kill_id, "cannot save zkb retry time");
            }
        }
        Err(error) => {
            // 同一封先往后放一放，别在它身上卡住
            let _ = db.retry_zkb_after(kill_id, now + 60).await;
            let wait = match &error {
                ZkillError::Blocked(wait) => *wait,
                _ => Duration::ZERO,
            };
            return Err((error, wait));
        }
    }
    Ok(Step::Sent)
}

/// 两条队列依次各走一步，最多发一次请求；返回是否发了。
pub async fn step(
    client: &ZkillClient,
    db: &KillsDb,
    batcher: &Mutex<Batcher>,
    now: i64,
) -> Result<bool, (ZkillError, Duration)> {
    if batch_step(client, db, batcher, now).await? == Step::Sent {
        return Ok(true);
    }
    Ok(single_step(client, db, batcher, now).await? == Step::Sent)
}

/// 取批量查询的下一页并入库。
async fn batch_page(
    client: &ZkillClient,
    db: &KillsDb,
    batcher: &Mutex<Batcher>,
    mut query: Query,
    now: i64,
) -> Result<(), (ZkillError, Duration)> {
    db.count_batch_fetch().await.map_err(storage)?;
    let entries = match client.fetch_query(&query.path, query.next_page).await {
        Ok(entries) => entries,
        Err(error) => {
            // 被限流：等完接着取这一页
            if let ZkillError::Blocked(wait) = &error {
                let wait = *wait;
                batcher.lock().await.query = Some(query);
                return Err((error, wait));
            }
            if !query.is_retry {
                db.count_slow_batch(query.targets.len())
                    .await
                    .map_err(storage)?;
            }
            batcher.lock().await.fail(query, now);
            return Err((error, Duration::ZERO));
        }
    };
    let (filled, inserted) = match db.save_batch(&entries).await {
        Ok(saved) => saved,
        Err(error) => {
            // 存不进去也要放开这批，让逐封队列能取到
            batcher.lock().await.finish(query, now);
            return Err(storage(error));
        }
    };
    for entry in &entries {
        query.targets.remove(&entry.killmail_id);
    }
    debug!(
        path = %query.path,
        page = query.next_page,
        returned = entries.len(),
        filled,
        inserted,
        retry = query.is_retry,
        "zkill batch page"
    );
    let past_oldest = entries
        .iter()
        .filter_map(|entry| entry.esi.as_ref())
        .filter_map(|(esi, _)| parse_iso(&esi.killmail_time))
        .min()
        .is_some_and(|oldest| oldest < query.oldest);
    let done = entries.len() < PAGE_SIZE
        || past_oldest
        || query.next_page >= query.pages
        // 重试没有要补的目标，翻到最早那封为止
        || (!query.is_retry && query.targets.is_empty());
    let mut state = batcher.lock().await;
    let recovered = entries
        .iter()
        .filter(|entry| state.slow.remove(&entry.killmail_id))
        .count();
    db.count_slow_filled(recovered).await.map_err(storage)?;
    if done {
        state.finish(query, now);
    } else {
        query.next_page += 1;
        state.query = Some(query);
    }
    Ok(())
}

#[derive(Clone, Copy)]
enum Lane {
    Batch,
    Single,
}

async fn drive(
    lane: Lane,
    client: &ZkillClient,
    db: &KillsDb,
    batcher: &Mutex<Batcher>,
    pacing: ZkbPacing,
) {
    let mut failures: u32 = 0;
    loop {
        let result = match lane {
            Lane::Batch => batch_step(client, db, batcher, now_secs()).await,
            Lane::Single => single_step(client, db, batcher, now_secs()).await,
        };
        match result {
            // 间隔由限速器管
            Ok(Step::Sent) => failures = 0,
            Ok(Step::Waiting) => {
                tokio::time::sleep(pacing.pace.max(Duration::from_millis(100))).await;
            }
            Ok(Step::Idle) => tokio::time::sleep(pacing.idle).await,
            // 批量超时是预料中的慢查询，已经改走逐封，不退避
            Err((ZkillError::Timeout, _)) if matches!(lane, Lane::Batch) => {
                info!("zkill batch query timed out, fetching those kills one by one");
            }
            Err((error, blocked)) => {
                failures = failures.saturating_add(1);
                let backoff = pacing
                    .error_wait
                    .saturating_mul(1 << (failures - 1).min(4))
                    .min(ERROR_MAX_WAIT.max(pacing.error_wait));
                let wait = blocked.max(backoff);
                warn!(%error, wait_s = wait.as_secs(), "zkill fetch failed, will retry");
                if matches!(error, ZkillError::Blocked(_)) {
                    if let Err(error) = db
                        .set_state_i64(
                            BLOCK_KEY,
                            now_secs() + i64::try_from(wait.as_secs()).unwrap_or(i64::MAX),
                        )
                        .await
                    {
                        error!(%error, "cannot remember the zkill block");
                    }
                }
                tokio::time::sleep(wait).await;
            }
        }
    }
}

/// 懒加载循环，永不返回。批量和逐封各一条队列，各自串行，共用限速器。
pub async fn run(client: Arc<ZkillClient>, db: Arc<KillsDb>, pacing: ZkbPacing) {
    if let Ok(until) = db.state_i64(BLOCK_KEY).await {
        let left = until.unwrap_or(0) - now_secs();
        if left > 0 {
            info!(
                wait_s = left,
                "zkill asked us to wait before the restart, waiting"
            );
            tokio::time::sleep(Duration::from_secs(left.unsigned_abs())).await;
        }
    }
    client.set_pace(pacing.pace);
    // 待重试的批量查询只在内存里，重启清零
    if let Err(error) = db.set_retry_pending(0).await {
        error!(%error, "cannot reset the zkill retry count");
    }
    let batcher = Mutex::new(Batcher::default());
    tokio::join!(
        drive(Lane::Batch, &client, &db, &batcher, pacing),
        drive(Lane::Single, &client, &db, &batcher, pacing),
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_zkb_and_hash() {
        let body = json!([{
            "killmail_id": 7,
            "zkb": {"hash": "abc", "totalValue": 12.5, "points": 9, "npc": false, "solo": true, "awox": false, "locationID": 5, "labels": ["solo"]}
        }]);
        let ZkbFetched::Found { hash, zkb } = parse_response(7, &body).unwrap() else {
            panic!("found");
        };
        assert_eq!(hash, "abc");
        assert_eq!(zkb.points, 9);
        assert!(zkb.solo);
        assert_eq!(zkb.labels, ["solo"]);
    }

    #[test]
    fn empty_or_other_kill_is_missing() {
        assert!(matches!(
            parse_response(7, &json!([])).unwrap(),
            ZkbFetched::Missing
        ));
        assert!(matches!(
            parse_response(7, &json!([{"killmail_id": 8, "zkb": {}}])).unwrap(),
            ZkbFetched::Missing
        ));
    }

    #[test]
    fn error_field_is_an_error_even_on_200() {
        assert!(parse_response(7, &json!({"error": "nope"})).is_err());
    }
}
