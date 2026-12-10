//! ESI 客户端：描述性 UA、兼容日期、限速余量、429/420/5xx 退避、结构化日志。
//! 地址在日志里一律先过 `redact_url`，不记录任何请求头。

use std::time::{Duration, Instant, SystemTime};

use eve_core::log::redact_url;
use reqwest::{header, StatusCode};
use serde::de::DeserializeOwned;
use tracing::{debug, error, warn};

/// 限速令牌低于总量的这个比例时，先停一会儿再发请求。
const QUOTA_RESERVE: f64 = 0.30;
const QUOTA_PAUSE: Duration = Duration::from_secs(20);
const MAX_ATTEMPTS: u32 = 4;
/// `Retry-After` 的上限，防止上游给出离谱的等待时间。
const MAX_RETRY_AFTER: Duration = Duration::from_secs(120);

#[derive(Debug)]
pub enum EsiError {
    /// 连不上或超时
    Network(String),
    /// 上游返回了不能重试的状态码
    Status(u16),
    /// 重试用完仍然被限流或服务端出错
    Exhausted(u16),
    /// 返回内容解析失败
    Parse(String),
}

impl std::fmt::Display for EsiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Network(message) => write!(f, "network error: {message}"),
            Self::Status(status) => write!(f, "unexpected status {status}"),
            Self::Exhausted(status) => write!(f, "gave up after retries (last status {status})"),
            Self::Parse(message) => write!(f, "cannot parse response: {message}"),
        }
    }
}

impl std::error::Error for EsiError {}

/// 一次响应附带的元信息。
#[derive(Debug, Clone, Default)]
pub struct Meta {
    pub expires: Option<SystemTime>,
    pub last_modified: Option<String>,
    pub pages: u32,
    pub ratelimit_remaining: Option<u32>,
    pub ratelimit_limit: Option<u32>,
}

fn header_str<'a>(headers: &'a header::HeaderMap, name: &str) -> Option<&'a str> {
    headers.get(name).and_then(|value| value.to_str().ok())
}

fn parse_meta(headers: &header::HeaderMap) -> Meta {
    Meta {
        expires: header_str(headers, "expires")
            .and_then(|value| httpdate::parse_http_date(value).ok()),
        last_modified: header_str(headers, "last-modified").map(str::to_owned),
        pages: header_str(headers, "x-pages")
            .and_then(|value| value.parse().ok())
            .unwrap_or(1),
        ratelimit_remaining: header_str(headers, "x-ratelimit-remaining")
            .and_then(|value| value.parse().ok()),
        // 形如 `12000/15m`
        ratelimit_limit: header_str(headers, "x-ratelimit-limit")
            .and_then(|value| value.split('/').next())
            .and_then(|value| value.parse().ok()),
    }
}

pub struct EsiClient {
    http: reqwest::Client,
    base: String,
    compat_date: String,
    /// 重试退避的基准时间；测试里调小
    retry_base: Duration,
    quota_pause: Duration,
    /// 最近一次响应里的限速余量
    quota: std::sync::Mutex<(Option<u32>, Option<u32>)>,
}

impl EsiClient {
    pub fn new(base: &str, compat_date: &str, user_agent: &str) -> Self {
        let http = reqwest::Client::builder()
            .user_agent(user_agent)
            .timeout(Duration::from_secs(30))
            .gzip(true)
            .build()
            .expect("http client builds");
        Self {
            http,
            base: base.trim_end_matches('/').to_owned(),
            compat_date: compat_date.to_owned(),
            retry_base: Duration::from_secs(1),
            quota_pause: QUOTA_PAUSE,
            quota: std::sync::Mutex::new((None, None)),
        }
    }

    /// 测试用：缩短等待时间。
    pub fn with_fast_retries(mut self) -> Self {
        self.retry_base = Duration::from_millis(5);
        self.quota_pause = Duration::from_millis(5);
        self
    }

    async fn wait_for_quota(&self) {
        let (remaining, limit) = *self.quota.lock().expect("quota lock");
        if let (Some(remaining), Some(limit)) = (remaining, limit) {
            if limit > 0 && f64::from(remaining) < f64::from(limit) * QUOTA_RESERVE {
                warn!(
                    remaining,
                    limit,
                    pause_ms = self.quota_pause.as_millis() as u64,
                    "esi rate limit reserve low, pausing"
                );
                tokio::time::sleep(self.quota_pause).await;
            }
        }
    }

    /// GET 一个 ESI 路径（含查询串，例如 `/markets/10000002/orders/?order_type=all&page=1`）。
    pub async fn get_json<T: DeserializeOwned>(&self, path: &str) -> Result<(T, Meta), EsiError> {
        let url = format!("{}{path}", self.base);
        let shown = redact_url(&url);
        let mut last_status = 0_u16;

        for attempt in 1..=MAX_ATTEMPTS {
            self.wait_for_quota().await;
            let started = Instant::now();
            let response = self
                .http
                .get(&url)
                .header("X-Compatibility-Date", &self.compat_date)
                .header(header::ACCEPT, "application/json")
                .send()
                .await;
            let latency_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);

            let response = match response {
                Ok(response) => response,
                Err(error) => {
                    warn!(url = %shown, attempt, latency_ms, %error, "esi request failed");
                    if attempt == MAX_ATTEMPTS {
                        return Err(EsiError::Network(error.to_string()));
                    }
                    tokio::time::sleep(self.retry_base * 2_u32.pow(attempt - 1)).await;
                    continue;
                }
            };

            let status = response.status();
            let meta = parse_meta(response.headers());
            *self.quota.lock().expect("quota lock") =
                (meta.ratelimit_remaining, meta.ratelimit_limit);
            last_status = status.as_u16();

            if status.is_success() {
                debug!(
                    url = %shown,
                    status = last_status,
                    latency_ms,
                    pages = meta.pages,
                    ratelimit_remaining = ?meta.ratelimit_remaining,
                    "esi request"
                );
                let bytes = response
                    .bytes()
                    .await
                    .map_err(|error| EsiError::Network(error.to_string()))?;
                let value = serde_json::from_slice(&bytes)
                    .map_err(|error| EsiError::Parse(error.to_string()))?;
                return Ok((value, meta));
            }

            let retryable = status == StatusCode::TOO_MANY_REQUESTS
                || last_status == 420
                || status.is_server_error();
            if !retryable {
                warn!(url = %shown, status = last_status, latency_ms, "esi request rejected");
                return Err(EsiError::Status(last_status));
            }

            let retry_after = header_str(response.headers(), "retry-after")
                .and_then(|value| value.parse::<u64>().ok())
                .map(Duration::from_secs);
            let wait = retry_after
                .unwrap_or(self.retry_base * 2_u32.pow(attempt - 1))
                .min(MAX_RETRY_AFTER);
            warn!(
                url = %shown,
                status = last_status,
                attempt,
                wait_ms = u64::try_from(wait.as_millis()).unwrap_or(u64::MAX),
                "esi request throttled or failed, retrying"
            );
            if attempt < MAX_ATTEMPTS {
                tokio::time::sleep(wait).await;
            }
        }

        error!(url = %shown, status = last_status, "esi request gave up");
        Err(EsiError::Exhausted(last_status))
    }
}
