//! 对 SDE over HTTP（sde.evetech.net）的最小客户端。
//!
//! 对照官方文档：
//! - `/tranquility/latest/` 返回（302 到）当前 release 的索引，里面有 release 号和每张表的 `version`
//!   （只有这张表的数据变了才会变）；
//! - 记录 `/<release>/<表>/<键>.json`，整表 `/<release>/<表>.jsonl`，都支持 `ETag`；
//! - 只保留当前和上一个 release，所以取记录一定用索引里的具体 release，不用 `latest`。
//!
//! 所有请求都过共用的 ESI 闸门（`eve_core::esi_gate`）：同时在途数、429/Retry-After 冷却、
//! 错误预算都由它管；另外本模块自己再限一次并发。不自己重试。

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use eve_core::esi_gate::{EsiGate, ResponseInfo};
use reqwest::header;
use serde::Deserialize;
use tokio::sync::Semaphore;

/// 用户请求最多等闸门这么久，等不到就让客户端稍后再来。
const USER_GATE_WAIT: Duration = Duration::from_secs(5);
/// 本模块同时在途的上游请求数。
const MAX_IN_FLIGHT: usize = 4;
/// 单个响应体的上限，防止异常大的文件撑爆内存。
pub const MAX_BODY: usize = 8 * 1024 * 1024;

#[derive(Debug)]
pub enum UpstreamError {
    Network(String),
    Status(u16),
    /// 闸门要求再等一会儿（秒）
    Busy(u64),
    /// 返回的内容不是预期的 JSON / 太大
    Invalid(String),
}

impl std::fmt::Display for UpstreamError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Network(message) => write!(f, "network error: {message}"),
            Self::Status(status) => write!(f, "upstream status {status}"),
            Self::Busy(seconds) => write!(f, "rate limit gate is closed for {seconds}s"),
            Self::Invalid(message) => write!(f, "invalid upstream response: {message}"),
        }
    }
}

impl std::error::Error for UpstreamError {}

/// 当前 release 的索引（`/latest/` 的内容里我们用到的部分）。
#[derive(Debug, Clone)]
pub struct Index {
    pub release: String,
    pub build_number: Option<u64>,
    pub release_date: Option<String>,
    /// 表名 → 表的 version
    pub versions: HashMap<String, String>,
    pub fetched_at: std::time::Instant,
}

#[derive(Deserialize)]
struct RawIndex {
    release: String,
    #[serde(rename = "buildNumber")]
    build_number: Option<u64>,
    #[serde(rename = "releaseDate")]
    release_date: Option<String>,
    #[serde(default)]
    tables: HashMap<String, RawTable>,
}

#[derive(Deserialize)]
struct RawTable {
    version: Option<String>,
}

pub enum Fetched {
    Body { body: Vec<u8>, etag: Option<String> },
    NotModified,
    NotFound,
}

/// 等闸门的方式：用户请求有时限，后台刷新可以一直等。
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Wait {
    User,
    Background,
}

pub struct SdeUpstream {
    http: reqwest::Client,
    base: String,
    tenant: String,
    gate: Arc<EsiGate>,
    flight: Arc<Semaphore>,
}

impl SdeUpstream {
    pub fn new(base: &str, tenant: &str, user_agent: &str) -> Self {
        let http = reqwest::Client::builder()
            .user_agent(user_agent)
            .timeout(Duration::from_secs(30))
            .build()
            .expect("http client");
        Self {
            http,
            base: base.trim_end_matches('/').to_owned(),
            tenant: tenant.to_owned(),
            gate: EsiGate::ephemeral(),
            flight: Arc::new(Semaphore::new(MAX_IN_FLIGHT)),
        }
    }

    /// 换成进程共用的闸门（和 ESI 的请求共用冷却、错误预算和并发上限）。
    pub fn with_gate(mut self, gate: Arc<EsiGate>) -> Self {
        self.gate = gate;
        self
    }

    pub fn gate(&self) -> &Arc<EsiGate> {
        &self.gate
    }

    fn url(&self, path: &str) -> String {
        format!("{}/{}{path}", self.base, self.tenant)
    }

    async fn request(
        &self,
        path: &str,
        route: &str,
        if_none_match: Option<&str>,
        wait: Wait,
    ) -> Result<reqwest::Response, UpstreamError> {
        let _local = self
            .flight
            .acquire()
            .await
            .map_err(|error| UpstreamError::Network(error.to_string()))?;
        let _permit = match wait {
            Wait::User => self
                .gate
                .try_acquire(route, USER_GATE_WAIT)
                .await
                .map_err(|wait| UpstreamError::Busy(wait.as_secs().max(1)))?,
            Wait::Background => self.gate.acquire(route).await,
        };
        let mut request = self.http.get(self.url(path));
        if let Some(etag) = if_none_match {
            request = request.header(header::IF_NONE_MATCH, etag);
        }
        let response = request
            .send()
            .await
            .map_err(|error| UpstreamError::Network(error.to_string()))?;
        let status = response.status().as_u16();
        // 取不到的记录（404）是正常结果，不能算进共用的错误预算
        let counted = if status == 404 { 200 } else { status };
        self.gate.record(
            route,
            counted,
            &ResponseInfo::from_headers(response.headers()),
        );
        Ok(response)
    }

    async fn read_body(response: reqwest::Response) -> Result<Vec<u8>, UpstreamError> {
        if response
            .content_length()
            .is_some_and(|length| length > MAX_BODY as u64)
        {
            return Err(UpstreamError::Invalid("body too large".to_owned()));
        }
        let bytes = response
            .bytes()
            .await
            .map_err(|error| UpstreamError::Network(error.to_string()))?;
        if bytes.len() > MAX_BODY {
            return Err(UpstreamError::Invalid("body too large".to_owned()));
        }
        Ok(bytes.to_vec())
    }

    /// 取当前 release 的索引（`latest` 会 302 到具体 release，客户端自动跟随）。
    pub async fn fetch_index(&self, wait: Wait) -> Result<Index, UpstreamError> {
        let response = self.request("/latest/", "/sde/latest", None, wait).await?;
        let status = response.status();
        if !status.is_success() {
            return Err(UpstreamError::Status(status.as_u16()));
        }
        let body = Self::read_body(response).await?;
        let raw: RawIndex = serde_json::from_slice(&body)
            .map_err(|error| UpstreamError::Invalid(format!("index: {error}")))?;
        Ok(Index {
            release: raw.release,
            build_number: raw.build_number,
            release_date: raw.release_date,
            versions: raw
                .tables
                .into_iter()
                .filter_map(|(name, table)| Some((name, table.version?)))
                .collect(),
            fetched_at: std::time::Instant::now(),
        })
    }

    /// 取一条记录或整表。`path` 形如 `/<release>/types/587.json`，`route` 是闸门里的路由键（不含 release）。
    pub async fn fetch(
        &self,
        path: &str,
        route: &str,
        if_none_match: Option<&str>,
        wait: Wait,
        jsonl: bool,
    ) -> Result<Fetched, UpstreamError> {
        let response = self.request(path, route, if_none_match, wait).await?;
        let status = response.status().as_u16();
        match status {
            404 => return Ok(Fetched::NotFound),
            304 => return Ok(Fetched::NotModified),
            200 => {}
            429 => {
                let retry = response
                    .headers()
                    .get(header::RETRY_AFTER)
                    .and_then(|value| value.to_str().ok())
                    .and_then(|value| value.trim().parse::<u64>().ok());
                return Err(UpstreamError::Busy(retry.unwrap_or(60).max(1)));
            }
            other => return Err(UpstreamError::Status(other)),
        }
        let etag = response
            .headers()
            .get(header::ETAG)
            .and_then(|value| value.to_str().ok())
            .map(str::to_owned);
        let body = Self::read_body(response).await?;
        validate(&body, jsonl)?;
        Ok(Fetched::Body { body, etag })
    }
}

/// 只缓存确实是 JSON 的内容：记录整体是一个 JSON，整表每行是一个 JSON。
fn validate(body: &[u8], jsonl: bool) -> Result<(), UpstreamError> {
    let bad = |what: &str| UpstreamError::Invalid(what.to_owned());
    if jsonl {
        let mut lines = 0_usize;
        for line in body.split(|b| *b == b'\n').filter(|l| !l.is_empty()) {
            serde_json::from_slice::<serde::de::IgnoredAny>(line).map_err(|_| bad("jsonl line"))?;
            lines += 1;
        }
        if lines == 0 {
            return Err(bad("empty table"));
        }
        Ok(())
    } else {
        serde_json::from_slice::<serde::de::IgnoredAny>(body)
            .map(|_| ())
            .map_err(|_| bad("record"))
    }
}
