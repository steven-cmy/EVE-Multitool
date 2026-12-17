//! ESI 客户端：描述性 UA、兼容日期、限速余量、429/420/5xx 退避、结构化日志。
//! 地址在日志里一律先过 `redact_url`，不记录任何请求头。

use std::time::{Duration, Instant, SystemTime};

use std::sync::Arc;

use eve_core::esi_gate::{route_key, EsiGate, ResponseInfo};
use eve_core::log::redact_url;
use reqwest::{header, StatusCode};
use serde::de::DeserializeOwned;
use tracing::{debug, error, warn};

const MAX_ATTEMPTS: u32 = 4;
/// 用户请求最多等闸门这么久，等不到就让调用方回 503。
pub const INTERACTIVE_WAIT: Duration = Duration::from_secs(5);

#[derive(Debug, Clone)]
pub enum EsiError {
    /// 连不上或超时
    Network(String),
    /// 上游返回了不能重试的状态码
    Status(u16),
    /// 重试用完仍然被限流或服务端出错
    Exhausted(u16),
    /// 返回内容解析失败
    Parse(String),
    /// 限流闸门要求再等一会儿（秒），用户请求不会为此一直挂着
    Busy(u64),
}

impl std::fmt::Display for EsiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Network(message) => write!(f, "network error: {message}"),
            Self::Status(status) => write!(f, "unexpected status {status}"),
            Self::Exhausted(status) => write!(f, "gave up after retries (last status {status})"),
            Self::Parse(message) => write!(f, "cannot parse response: {message}"),
            Self::Busy(seconds) => write!(f, "esi rate limit gate is closed for {seconds}s"),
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
    /// 令牌桶的补充窗口，例如 `12000/15m` 里的 15 分钟
    pub ratelimit_window: Option<Duration>,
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
        ratelimit_window: header_str(headers, "x-ratelimit-limit")
            .and_then(|value| value.split('/').nth(1))
            .and_then(parse_window),
    }
}

/// `15m`、`1h`、`30s` 这样的窗口写法。
fn parse_window(text: &str) -> Option<Duration> {
    let text = text.trim();
    let unit = text.chars().last()?;
    let number: u64 = text[..text.len() - unit.len_utf8()].parse().ok()?;
    let seconds = match unit {
        's' => number,
        'm' => number * 60,
        'h' => number * 3600,
        _ => return None,
    };
    Some(Duration::from_secs(seconds))
}

pub struct EsiClient {
    http: reqwest::Client,
    base: String,
    compat_date: String,
    /// 重试退避的基准时间；测试里调小
    retry_base: Duration,
    /// 所有 ESI 请求共用的限速闸门（路由组余量、429/420 冷却、错误预算，落盘）
    gate: Arc<EsiGate>,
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
            gate: EsiGate::ephemeral(),
        }
    }

    /// 测试用：缩短等待时间。
    pub fn with_fast_retries(mut self) -> Self {
        self.retry_base = Duration::from_millis(5);
        self.gate = EsiGate::fast();
        self
    }

    /// 换成进程共用的闸门（状态落盘，重启后接着用）。
    pub fn with_gate(mut self, gate: Arc<EsiGate>) -> Self {
        self.gate = gate;
        self
    }

    pub fn gate(&self) -> &Arc<EsiGate> {
        &self.gate
    }

    /// 订单所在路由组当前估计的令牌：(剩余, 上限)。还没见过响应头时为空。
    pub fn quota_estimate(&self) -> Option<(u64, u64)> {
        self.gate.quota("/markets/{}/orders/")
    }

    /// GET 一个 ESI 路径（含查询串，例如 `/markets/10000002/orders/?order_type=all&page=1`）。
    pub async fn get_json<T: DeserializeOwned>(&self, path: &str) -> Result<(T, Meta), EsiError> {
        self.request(path, None).await
    }

    /// 用户请求用：闸门要等太久就直接返回 `Busy`，不让请求一直挂着。
    pub async fn get_json_interactive<T: DeserializeOwned>(
        &self,
        path: &str,
    ) -> Result<(T, Meta), EsiError> {
        self.request(path, Some(INTERACTIVE_WAIT)).await
    }

    async fn request<T: DeserializeOwned>(
        &self,
        path: &str,
        max_wait: Option<Duration>,
    ) -> Result<(T, Meta), EsiError> {
        let route = route_key(path);
        let url = format!("{}{path}", self.base);
        let shown = redact_url(&url);
        let mut last_status = 0_u16;

        for attempt in 1..=MAX_ATTEMPTS {
            let _permit = match max_wait {
                None => self.gate.acquire(&route).await,
                Some(limit) => self
                    .gate
                    .try_acquire(&route, limit)
                    .await
                    .map_err(|wait| EsiError::Busy(wait.as_secs().max(1)))?,
            };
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
            last_status = status.as_u16();
            self.gate.record(
                &route,
                last_status,
                &ResponseInfo::from_headers(response.headers()),
            );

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

            // 429/420 的等待由闸门按 Retry-After 如实执行（下一轮 acquire 时等）；5xx 才用退避。
            let wait = if status.is_server_error() {
                self.retry_base * 2_u32.pow(attempt - 1)
            } else {
                Duration::ZERO
            };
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_rate_limit_windows() {
        assert_eq!(parse_window("15m"), Some(Duration::from_secs(900)));
        assert_eq!(parse_window("1h"), Some(Duration::from_secs(3600)));
        assert_eq!(parse_window("30s"), Some(Duration::from_secs(30)));
        assert_eq!(parse_window("x"), None);
    }
}
