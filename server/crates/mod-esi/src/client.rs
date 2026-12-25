//! 对 ESI 的最小客户端：只做 GET 和 POST 一次，不自己重试（失败就回退旧数据）；
//! 限速、429/420 冷却和错误预算由共用的闸门（`eve_core::esi_gate`）管。

use std::time::{Duration, SystemTime};

use std::sync::Arc;

use eve_core::esi_gate::{route_key, EsiGate, ResponseInfo};
use reqwest::header;

/// 用户请求最多等限流闸门这么久。
const MAX_GATE_WAIT: Duration = Duration::from_secs(5);

#[derive(Debug)]
pub enum UpstreamError {
    Network(String),
    Status(u16),
    /// 限流闸门要求再等一会儿（秒）
    Busy(u64),
}

impl std::fmt::Display for UpstreamError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Network(message) => write!(f, "network error: {message}"),
            Self::Status(status) => write!(f, "upstream status {status}"),
            Self::Busy(seconds) => write!(f, "esi rate limit gate is closed for {seconds}s"),
        }
    }
}

impl std::error::Error for UpstreamError {}

pub struct Upstream {
    pub body: Vec<u8>,
    pub expires: Option<SystemTime>,
    pub last_modified: Option<SystemTime>,
}

pub struct UpstreamClient {
    http: reqwest::Client,
    base: String,
    compat_date: String,
    gate: Arc<EsiGate>,
}

impl UpstreamClient {
    pub fn new(base: &str, compat_date: &str, user_agent: &str) -> Self {
        let http = reqwest::Client::builder()
            .user_agent(user_agent)
            .timeout(Duration::from_secs(30))
            .build()
            .expect("http client");
        Self {
            http,
            base: base.trim_end_matches('/').to_owned(),
            compat_date: compat_date.to_owned(),
            gate: EsiGate::ephemeral(),
        }
    }

    /// 换成进程共用的闸门（状态落盘，重启后接着用）。
    pub fn with_gate(mut self, gate: Arc<EsiGate>) -> Self {
        self.gate = gate;
        self
    }

    async fn finish(
        &self,
        route: &str,
        response: reqwest::Response,
    ) -> Result<Upstream, UpstreamError> {
        let status = response.status();
        self.gate.record(
            route,
            status.as_u16(),
            &ResponseInfo::from_headers(response.headers()),
        );
        if !status.is_success() {
            return Err(UpstreamError::Status(status.as_u16()));
        }
        let time = |name| {
            response
                .headers()
                .get(name)
                .and_then(|value| value.to_str().ok())
                .and_then(|value| httpdate::parse_http_date(value).ok())
        };
        let expires = time(header::EXPIRES);
        let last_modified = time(header::LAST_MODIFIED);
        let body = response
            .bytes()
            .await
            .map_err(|error| UpstreamError::Network(error.to_string()))?
            .to_vec();
        Ok(Upstream {
            body,
            expires,
            last_modified,
        })
    }

    async fn permit(&self, route: &str) -> Result<eve_core::esi_gate::Permit, UpstreamError> {
        self.gate
            .try_acquire(route, MAX_GATE_WAIT)
            .await
            .map_err(|wait| UpstreamError::Busy(wait.as_secs().max(1)))
    }

    pub async fn get(&self, path: &str) -> Result<Upstream, UpstreamError> {
        let route = route_key(path);
        let _permit = self.permit(&route).await?;
        let response = self
            .http
            .get(format!("{}{path}", self.base))
            .header("X-Compatibility-Date", &self.compat_date)
            .header(header::ACCEPT, "application/json")
            .send()
            .await
            .map_err(|error| UpstreamError::Network(error.to_string()))?;
        self.finish(&route, response).await
    }

    pub async fn post_json(
        &self,
        path: &str,
        body: &serde_json::Value,
    ) -> Result<Upstream, UpstreamError> {
        let route = route_key(path);
        let _permit = self.permit(&route).await?;
        let response = self
            .http
            .post(format!("{}{path}", self.base))
            .header("X-Compatibility-Date", &self.compat_date)
            .json(body)
            .send()
            .await
            .map_err(|error| UpstreamError::Network(error.to_string()))?;
        self.finish(&route, response).await
    }
}
