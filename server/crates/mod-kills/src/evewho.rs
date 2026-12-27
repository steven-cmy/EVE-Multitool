//! 军团进出和成员名单：EveWho 公开接口（<https://evewho.com/api/corpjoined/{id}>、`corpdeparted/{id}`、
//! `corplist/{id}/page/{n}`）。
//!
//! EveWho 用 ESI 的 `/characters/affiliation/` 批量轮询全部角色，换军团后再读雇佣记录，所以日期是准确的，
//! 不依赖我们这边看到谁出现在击杀里。接口只给角色 ID 和起止时间（`YYYY/MM/DD HH:mm`，UTC），
//! `end_date` 非空表示已经离开。进出取两个接口的第一页（每页 500 条，按时间倒序）；成员名单每页 500 人、
//! 按名称排列，前端要哪页取哪页。遵守提供方的限额：
//! 每 30 秒 10 次、带描述性 User-Agent、429 按 `Retry-After` 退避。结果放在已有的 `kills_doc` 表里缓存一小时；
//! 上游失败时有旧缓存就带 `stale` 返回旧的。

use std::collections::VecDeque;
use std::future::Future;
use std::time::Duration;

use reqwest::StatusCode;
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use tokio::sync::Mutex;
use tokio::time::Instant;
use tracing::{debug, warn};
use utoipa::ToSchema;

use crate::db::KillsDb;
use crate::time::{format_iso, parse_iso};

/// 提供方的限额：每个窗口最多这么多次请求。
pub const REQUESTS_PER_WINDOW: usize = 10;
pub const WINDOW: Duration = Duration::from_secs(30);
/// 成功结果缓存多久（秒）。
pub const CACHE_TTL_SECS: i64 = 3600;
/// 加入和离开各最多返回多少个。
pub const MAX_MOVES: usize = 50;
/// 成员名单最多能要到第几页（每页 500 人，军团人数上限远低于这个）。
pub const MAX_ROSTER_PAGE: u32 = 100;
/// 429 之后愿意原地等着重试的最长时间；更长就直接报失败，由缓存兜底。
const RETRY_WAIT_MAX: Duration = Duration::from_secs(60);
const BLOCK_MAX: Duration = Duration::from_secs(600);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CorpMove {
    /// 角色 ID
    pub id: i64,
    /// 加入本军团的时间，`YYYY-MM-DDTHH:MM:SSZ`
    pub start: String,
    /// 离开的时间；仍在本军团的没有
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CorpMoves {
    /// 最近加入且仍在军团的角色，新到旧，最多 50 个
    pub joined: Vec<CorpMove>,
    /// 最近离开的角色，新到旧，最多 50 个
    pub departed: Vec<CorpMove>,
    /// 取自 EveWho 的时间（秒）
    pub fetched_at: i64,
    /// 固定为 `evewho`
    pub source: String,
    /// 上游暂时取不到，这是过期的缓存
    #[serde(default)]
    pub stale: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct CorpMember {
    /// 角色 ID
    pub id: i64,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CorpRoster {
    /// 这一页的成员，按名称排列，最多 500 个
    pub members: Vec<CorpMember>,
    /// 第几页，从 1 开始
    pub page: u32,
    /// 一共几页
    pub pages: u32,
    /// EveWho 名单里的总人数
    pub total: u32,
    /// 取自 EveWho 的时间（秒）
    pub fetched_at: i64,
    /// 固定为 `evewho`
    pub source: String,
    /// 上游暂时取不到，这是过期的缓存
    #[serde(default)]
    pub stale: bool,
}

#[derive(Debug)]
pub enum EveWhoError {
    Network(String),
    Status(u16),
    NotFound,
    /// 被限流；带上要等多久
    Blocked(Duration),
    Parse(String),
}

impl std::fmt::Display for EveWhoError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Network(message) => write!(f, "network error: {message}"),
            Self::Status(code) => write!(f, "unexpected status {code}"),
            Self::NotFound => write!(f, "not found"),
            Self::Blocked(wait) => write!(f, "rate limited for {}s", wait.as_secs()),
            Self::Parse(message) => write!(f, "unreadable response: {message}"),
        }
    }
}

impl std::error::Error for EveWhoError {}

/// `2026/12/18 11:49` -> `2026-12-18T11:49:00Z`；格式不对返回 `None`。
pub fn parse_date(text: &str) -> Option<String> {
    let text = text.trim();
    if text.len() < 16 || !text.is_char_boundary(16) {
        return None;
    }
    let fixed = format!("{}:00Z", text[..16].replace('/', "-").replacen(' ', "T", 1));
    parse_iso(&fixed).map(format_iso)
}

#[derive(Debug, Deserialize)]
struct Page {
    #[serde(default)]
    characters: Vec<Row>,
}

#[derive(Debug, Deserialize)]
struct Row {
    id: i64,
    start_date: String,
    #[serde(default)]
    end_date: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RosterPage {
    characters: Vec<RosterRow>,
    pagination: Pagination,
}

#[derive(Debug, Deserialize)]
struct RosterRow {
    character_id: i64,
    name: String,
}

#[derive(Debug, Deserialize)]
struct Pagination {
    total: u32,
    pages: u32,
}

fn rows(body: &[u8]) -> Result<Vec<CorpMove>, EveWhoError> {
    let page: Page =
        serde_json::from_slice(body).map_err(|error| EveWhoError::Parse(error.to_string()))?;
    Ok(page
        .characters
        .into_iter()
        .filter_map(|row| {
            let end = row
                .end_date
                .as_deref()
                .filter(|text| !text.trim().is_empty())
                .map(parse_date);
            // 有结束时间但读不懂的行整个丢掉，免得把已离开的人当成在职
            if matches!(end, Some(None)) {
                return None;
            }
            Some(CorpMove {
                id: row.id,
                start: parse_date(&row.start_date)?,
                end: end.flatten(),
            })
        })
        .collect())
}

/// 最近加入且仍在职的：`end_date` 为空，按加入时间从新到旧。
pub fn still_here(list: Vec<CorpMove>) -> Vec<CorpMove> {
    let mut list: Vec<CorpMove> = list.into_iter().filter(|m| m.end.is_none()).collect();
    list.sort_by(|a, b| b.start.cmp(&a.start).then(a.id.cmp(&b.id)));
    list.truncate(MAX_MOVES);
    list
}

/// 最近离开的：必须有结束时间，按离开时间从新到旧。
pub fn gone(list: Vec<CorpMove>) -> Vec<CorpMove> {
    let mut list: Vec<CorpMove> = list.into_iter().filter(|m| m.end.is_some()).collect();
    list.sort_by(|a, b| b.end.cmp(&a.end).then(a.id.cmp(&b.id)));
    list.truncate(MAX_MOVES);
    list
}

#[derive(Default)]
struct Pacer {
    sent: VecDeque<Instant>,
    blocked_until: Option<Instant>,
}

pub struct EveWhoClient {
    http: reqwest::Client,
    base: String,
    limit: usize,
    window: Duration,
    pacer: Mutex<Pacer>,
}

impl EveWhoClient {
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
            limit: REQUESTS_PER_WINDOW,
            window: WINDOW,
            pacer: Mutex::new(Pacer::default()),
        }
    }

    /// 改限额（测试用，别的值会违反提供方的限额）。
    #[must_use]
    pub fn with_limit(mut self, limit: usize, window: Duration) -> Self {
        self.limit = limit.max(1);
        self.window = window;
        self
    }

    /// 排队等一个名额：窗口里已满就睡到最早那次过期；持锁等待，所以先来先走，不会并发冲出去。
    pub async fn wait_turn(&self) {
        let mut pacer = self.pacer.lock().await;
        loop {
            let now = Instant::now();
            if let Some(until) = pacer.blocked_until {
                if until > now {
                    tokio::time::sleep_until(until).await;
                    continue;
                }
                pacer.blocked_until = None;
            }
            while pacer
                .sent
                .front()
                .is_some_and(|at| now.duration_since(*at) >= self.window)
            {
                pacer.sent.pop_front();
            }
            if pacer.sent.len() < self.limit {
                pacer.sent.push_back(now);
                return;
            }
            let wake = pacer.sent[0] + self.window;
            tokio::time::sleep_until(wake).await;
        }
    }

    async fn block_for(&self, wait: Duration) {
        let until = Instant::now() + wait;
        let mut pacer = self.pacer.lock().await;
        if pacer.blocked_until.is_none_or(|at| at < until) {
            pacer.blocked_until = Some(until);
        }
    }

    async fn get(&self, path: &str) -> Result<Vec<u8>, EveWhoError> {
        let url = format!("{}{path}", self.base);
        for attempt in 0..2 {
            self.wait_turn().await;
            let started = std::time::Instant::now();
            let response = self
                .http
                .get(&url)
                .header(reqwest::header::ACCEPT, "application/json")
                .send()
                .await
                .map_err(|error| EveWhoError::Network(error.to_string()))?;
            debug!(
                url = %url,
                status = response.status().as_u16(),
                latency_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX),
                "evewho request"
            );
            match response.status() {
                StatusCode::NOT_FOUND => return Err(EveWhoError::NotFound),
                StatusCode::TOO_MANY_REQUESTS => {
                    let seconds = response
                        .headers()
                        .get(reqwest::header::RETRY_AFTER)
                        .and_then(|value| value.to_str().ok())
                        .and_then(|value| value.trim().parse::<u64>().ok());
                    let wait = Duration::from_secs(seconds.unwrap_or(30))
                        .clamp(Duration::from_secs(1), BLOCK_MAX);
                    self.block_for(wait).await;
                    if attempt == 0 && wait <= RETRY_WAIT_MAX {
                        continue;
                    }
                    return Err(EveWhoError::Blocked(wait));
                }
                status if !status.is_success() => return Err(EveWhoError::Status(status.as_u16())),
                _ => {}
            }
            let body = response
                .bytes()
                .await
                .map_err(|error| EveWhoError::Network(error.to_string()))?;
            return Ok(body.to_vec());
        }
        Err(EveWhoError::Blocked(RETRY_WAIT_MAX))
    }

    /// 两个接口各取第一页，按规则筛好。
    pub async fn moves(&self, corp: i64, now: i64) -> Result<CorpMoves, EveWhoError> {
        let joined = rows(&self.get(&format!("/api/corpjoined/{corp}")).await?)?;
        let departed = rows(&self.get(&format!("/api/corpdeparted/{corp}")).await?)?;
        Ok(CorpMoves {
            joined: still_here(joined),
            departed: gone(departed),
            fetched_at: now,
            source: "evewho".to_owned(),
            stale: false,
        })
    }

    /// 成员名单的一页。
    pub async fn roster(&self, corp: i64, page: u32, now: i64) -> Result<CorpRoster, EveWhoError> {
        let body = self
            .get(&format!("/api/corplist/{corp}/page/{page}"))
            .await?;
        let found: RosterPage =
            serde_json::from_slice(&body).map_err(|error| EveWhoError::Parse(error.to_string()))?;
        Ok(CorpRoster {
            members: found
                .characters
                .into_iter()
                .map(|row| CorpMember {
                    id: row.character_id,
                    name: row.name,
                })
                .collect(),
            page,
            pages: found.pagination.pages,
            total: found.pagination.total,
            fetched_at: now,
            source: "evewho".to_owned(),
            stale: false,
        })
    }
}

/// 能放进缓存、过期后还能标成旧数据返回的结果。
trait Cached: Clone + Serialize + DeserializeOwned {
    fn mark_stale(&mut self, fetched_at: i64);
}

impl Cached for CorpMoves {
    fn mark_stale(&mut self, fetched_at: i64) {
        self.fetched_at = fetched_at;
        self.stale = true;
    }
}

impl Cached for CorpRoster {
    fn mark_stale(&mut self, fetched_at: i64) {
        self.fetched_at = fetched_at;
        self.stale = true;
    }
}

pub async fn corporation_moves(
    db: &KillsDb,
    client: &EveWhoClient,
    corp: i64,
    now: i64,
) -> Result<CorpMoves, EveWhoError> {
    let key = format!("evewho:moves:{corp}");
    cached(db, &key, now, client.moves(corp, now)).await
}

pub async fn corporation_roster(
    db: &KillsDb,
    client: &EveWhoClient,
    corp: i64,
    page: u32,
    now: i64,
) -> Result<CorpRoster, EveWhoError> {
    let key = format!("evewho:roster:{corp}:{page}");
    cached(db, &key, now, client.roster(corp, page, now)).await
}

/// 缓存命中且没过期就直接用；否则去 EveWho 取并存起来；取不到时有旧缓存就带 `stale` 返回。
async fn cached<T: Cached>(
    db: &KillsDb,
    key: &str,
    now: i64,
    fetch: impl Future<Output = Result<T, EveWhoError>>,
) -> Result<T, EveWhoError> {
    let cached = match db.doc(key).await {
        Ok(found) => found.and_then(|(text, at)| {
            serde_json::from_str::<T>(&text)
                .ok()
                .map(|value| (value, at))
        }),
        Err(error) => {
            warn!(%error, "cannot read evewho cache");
            None
        }
    };
    if let Some((value, at)) = &cached {
        if now - at < CACHE_TTL_SECS {
            return Ok(value.clone());
        }
    }
    match fetch.await {
        Ok(fresh) => {
            if let Ok(text) = serde_json::to_string(&fresh) {
                if let Err(error) = db.set_doc(key, &text, now).await {
                    warn!(%error, "cannot store evewho cache");
                }
            }
            Ok(fresh)
        }
        Err(EveWhoError::NotFound) => Err(EveWhoError::NotFound),
        Err(error) => {
            warn!(%error, key, "evewho request failed");
            match cached {
                Some((mut value, at)) => {
                    value.mark_stale(at);
                    Ok(value)
                }
                None => Err(error),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mv(id: i64, start: &str, end: Option<&str>) -> CorpMove {
        CorpMove {
            id,
            start: start.to_owned(),
            end: end.map(str::to_owned),
        }
    }

    #[test]
    fn parses_the_evewho_date_format() {
        assert_eq!(
            parse_date("2026/12/18 11:49").as_deref(),
            Some("2026-12-18T11:49:00Z")
        );
        assert_eq!(
            parse_date("2010/11/02 11:39:12").as_deref(),
            Some("2010-11-02T11:39:00Z")
        );
        assert_eq!(parse_date("2026-12-18"), None);
        assert_eq!(parse_date("2026/13/18 11:49"), None);
        assert_eq!(parse_date(""), None);
    }

    #[test]
    fn rows_keep_end_dates_and_drop_unreadable_ones() {
        let body = br#"{"characters":[
            {"id":1,"start_date":"2026/12/18 11:49","end_date":null},
            {"id":2,"start_date":"2026/12/17 01:00","end_date":""},
            {"id":3,"start_date":"2026/12/16 01:00","end_date":"2026/12/17 02:30"},
            {"id":4,"start_date":"bogus","end_date":null},
            {"id":5,"start_date":"2026/12/10 01:00","end_date":"bogus"}
        ],"pagination":{"page":1}}"#;
        let list = rows(body).unwrap();
        assert_eq!(
            list,
            [
                mv(1, "2026-12-18T11:49:00Z", None),
                mv(2, "2026-12-17T01:00:00Z", None),
                mv(3, "2026-12-16T01:00:00Z", Some("2026-12-17T02:30:00Z")),
            ]
        );
        assert!(rows(b"not json").is_err());
    }

    #[test]
    fn joined_keeps_only_members_still_in_the_corporation_newest_first() {
        let list = vec![
            mv(1, "2026-12-10T00:00:00Z", None),
            mv(2, "2026-12-12T00:00:00Z", Some("2026-12-13T00:00:00Z")),
            mv(3, "2026-12-14T00:00:00Z", None),
        ];
        let ids: Vec<i64> = still_here(list).iter().map(|m| m.id).collect();
        assert_eq!(ids, [3, 1], "the leaver is dropped, newest join first");

        let many: Vec<CorpMove> = (0..80)
            .map(|i| mv(i, &format!("2026-12-{:02}T00:00:00Z", 1 + i % 28), None))
            .collect();
        assert_eq!(still_here(many).len(), MAX_MOVES);
    }

    #[test]
    fn departed_needs_an_end_and_sorts_by_it() {
        let list = vec![
            mv(1, "2026-12-01T00:00:00Z", Some("2026-12-05T00:00:00Z")),
            mv(2, "2026-12-01T00:00:00Z", None),
            mv(3, "2026-12-02T00:00:00Z", Some("2026-12-09T00:00:00Z")),
        ];
        let ids: Vec<i64> = gone(list).iter().map(|m| m.id).collect();
        assert_eq!(ids, [3, 1]);
    }

    #[tokio::test]
    async fn limiter_queues_requests_instead_of_bursting() {
        let client = EveWhoClient::new("http://unused.invalid", "test")
            .with_limit(3, Duration::from_millis(300));
        let started = std::time::Instant::now();
        for _ in 0..3 {
            client.wait_turn().await;
        }
        assert!(
            started.elapsed() < Duration::from_millis(150),
            "the first three go straight through"
        );
        client.wait_turn().await;
        assert!(
            started.elapsed() >= Duration::from_millis(290),
            "the fourth waits for the window to roll over"
        );
    }
}
