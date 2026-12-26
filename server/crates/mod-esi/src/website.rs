//! 从 EVE 官网自己用的接口定时取一份数据（没有公开文档，所以每次都校验格式）。
//!
//! 后台取一份存在内存里给所有人用，用户的请求从不触发取数；取不到或格式变了就保留上次的，
//! 由 `fetchedAt` 说明是什么时候的。

use std::sync::{Arc, RwLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::{
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use eve_core::BackgroundTask;
use serde::Serialize;
use tracing::{info, warn};

/// 官网响应的 s-maxage 是 600 秒：不比它更勤
const MIN_INTERVAL: Duration = Duration::from_secs(600);
const MAX_INTERVAL: Duration = Duration::from_secs(3600);
/// 失败后先等这么久再试（官网的 max-age），之后每次加倍
const FIRST_RETRY: Duration = Duration::from_secs(150);
/// 对方用 Retry-After 要求的等待，最多听这么久
const MAX_RETRY_AFTER: Duration = Duration::from_secs(24 * 3600);
const MAX_BYTES: usize = 1024 * 1024;

/// 官网的一种数据。
pub trait WebsiteData: Serialize + Send + Sync + Sized + 'static {
    /// 日志、后台任务和错误信息里的名字。
    const NAME: &'static str;
    /// 解析并校验。
    fn parse(body: &[u8], fetched_at: u64) -> Result<Self, String>;
    fn fetched_at(&self) -> u64;
    /// 有几条，写进日志和状态。
    fn count(&self) -> usize;
}

/// 连续失败 `failures` 次之后等多久。
fn retry_delay(failures: u32, retry_after: Option<Duration>) -> Duration {
    let backoff = FIRST_RETRY
        .saturating_mul(1 << failures.saturating_sub(1).min(10))
        .min(MAX_INTERVAL);
    backoff.max(retry_after.unwrap_or_default().min(MAX_RETRY_AFTER))
}

/// 成功之后等多久：按响应的 s-maxage，但限制在 10 分钟到 1 小时之间。
fn refresh_delay(cache_control: Option<&str>) -> Duration {
    cache_control
        .and_then(|value| {
            value
                .split(',')
                .find_map(|part| part.trim().strip_prefix("s-maxage="))
        })
        .and_then(|seconds| seconds.parse().ok())
        .map_or(MIN_INTERVAL, Duration::from_secs)
        .clamp(MIN_INTERVAL, MAX_INTERVAL)
}

struct Failure {
    message: String,
    retry_after: Option<Duration>,
}

impl From<String> for Failure {
    fn from(message: String) -> Self {
        Self {
            message,
            retry_after: None,
        }
    }
}

struct Inner<T> {
    data: Option<Arc<T>>,
    failures: u32,
    last_error: Option<String>,
}

pub struct Feed<T> {
    http: reqwest::Client,
    url: String,
    inner: RwLock<Inner<T>>,
}

fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

impl<T: WebsiteData> Feed<T> {
    pub fn new(url: &str, user_agent: &str) -> Self {
        Self {
            http: reqwest::Client::builder()
                .user_agent(user_agent)
                .timeout(Duration::from_secs(30))
                .build()
                .expect("http client"),
            url: url.to_owned(),
            inner: RwLock::new(Inner {
                data: None,
                failures: 0,
                last_error: None,
            }),
        }
    }

    async fn fetch(&self) -> Result<(T, Duration), Failure> {
        let mut response = self
            .http
            .get(&self.url)
            .header(header::ACCEPT, "application/json")
            .send()
            .await
            .map_err(|error| format!("network error: {error}"))?;
        let text = |name| {
            response
                .headers()
                .get(name)
                .and_then(|value| value.to_str().ok())
        };
        if !response.status().is_success() {
            return Err(Failure {
                message: format!("upstream status {}", response.status().as_u16()),
                retry_after: text(header::RETRY_AFTER)
                    .and_then(|value| value.trim().parse().ok())
                    .map(Duration::from_secs),
            });
        }
        let delay = refresh_delay(text(header::CACHE_CONTROL));
        let mut body = Vec::new();
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|error| format!("network error: {error}"))?
        {
            if body.len() + chunk.len() > MAX_BYTES {
                return Err(format!("response is larger than {MAX_BYTES} bytes").into());
            }
            body.extend_from_slice(&chunk);
        }
        Ok((T::parse(&body, unix_now())?, delay))
    }

    /// 取一次；返回多久以后再取。
    pub async fn refresh(&self) -> Duration {
        let result = self.fetch().await;
        let mut inner = self.inner.write().unwrap_or_else(|e| e.into_inner());
        match result {
            Ok((data, delay)) => {
                info!(
                    feed = T::NAME,
                    count = data.count(),
                    "website data refreshed"
                );
                *inner = Inner {
                    data: Some(Arc::new(data)),
                    failures: 0,
                    last_error: None,
                };
                delay
            }
            Err(Failure {
                message,
                retry_after,
            }) => {
                inner.failures += 1;
                let delay = retry_delay(inner.failures, retry_after);
                warn!(
                    feed = T::NAME,
                    error = %message,
                    failures = inner.failures,
                    keeping_data_from = inner.data.as_ref().map(|d| d.fetched_at()),
                    retry_in_s = delay.as_secs(),
                    "website data refresh failed"
                );
                inner.last_error = Some(message);
                delay
            }
        }
    }

    /// 一直定时取。
    pub fn task(self: &Arc<Self>) -> BackgroundTask {
        let feed = Arc::clone(self);
        BackgroundTask {
            name: T::NAME,
            future: Box::pin(async move {
                loop {
                    let delay = feed.refresh().await;
                    tokio::time::sleep(delay).await;
                }
            }),
        }
    }

    /// 最近一次取到的；还没有取到过时是 503。
    pub fn response(&self) -> Response {
        let data = self
            .inner
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .data
            .clone();
        match data {
            Some(data) => (
                [(header::CACHE_CONTROL, "public, max-age=150")],
                Json(data.as_ref()),
            )
                .into_response(),
            None => (
                StatusCode::SERVICE_UNAVAILABLE,
                [(header::CACHE_CONTROL, "no-store")],
                Json(serde_json::json!({ "error": format!("{} data unavailable", T::NAME) })),
            )
                .into_response(),
        }
    }

    pub fn status(&self) -> serde_json::Value {
        let inner = self.inner.read().unwrap_or_else(|e| e.into_inner());
        serde_json::json!({
            "ageSeconds": inner.data.as_ref().map(|d| unix_now().saturating_sub(d.fetched_at())),
            "count": inner.data.as_ref().map(|d| d.count()),
            "failures": inner.failures,
            "lastError": inner.last_error,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refreshes_no_more_often_than_ten_minutes() {
        let seconds = |value| refresh_delay(value).as_secs();
        assert_eq!(seconds(Some("public,max-age=150,s-maxage=600")), 600);
        assert_eq!(seconds(Some("public, s-maxage=1200")), 1200);
        assert_eq!(seconds(Some("s-maxage=5")), 600);
        assert_eq!(seconds(Some("s-maxage=999999")), 3600);
        assert_eq!(seconds(None), 600);
    }

    #[test]
    fn backs_off_after_failures_and_obeys_retry_after() {
        let delays: Vec<u64> = [1, 2, 3, 4, 5, 6, 60]
            .map(|n| retry_delay(n, None).as_secs())
            .to_vec();
        assert_eq!(delays, [150, 300, 600, 1200, 2400, 3600, 3600]);
        assert_eq!(
            retry_delay(1, Some(Duration::from_secs(900))).as_secs(),
            900
        );
        assert_eq!(retry_delay(3, Some(Duration::from_secs(5))).as_secs(), 600);
    }
}
