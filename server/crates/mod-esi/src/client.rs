//! 对 ESI 的最小客户端：只做 GET 和 POST 一次，限速和重试交给调用方处理（失败就回退旧数据）。

use std::time::{Duration, SystemTime};

use reqwest::header;

#[derive(Debug)]
pub enum UpstreamError {
    Network(String),
    Status(u16),
}

impl std::fmt::Display for UpstreamError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Network(message) => write!(f, "network error: {message}"),
            Self::Status(status) => write!(f, "upstream status {status}"),
        }
    }
}

impl std::error::Error for UpstreamError {}

pub struct Upstream {
    pub body: Vec<u8>,
    pub expires: Option<SystemTime>,
}

pub struct UpstreamClient {
    http: reqwest::Client,
    base: String,
    compat_date: String,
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
        }
    }

    async fn finish(response: reqwest::Response) -> Result<Upstream, UpstreamError> {
        let status = response.status();
        if !status.is_success() {
            return Err(UpstreamError::Status(status.as_u16()));
        }
        let expires = response
            .headers()
            .get(header::EXPIRES)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| httpdate::parse_http_date(value).ok());
        let body = response
            .bytes()
            .await
            .map_err(|error| UpstreamError::Network(error.to_string()))?
            .to_vec();
        Ok(Upstream { body, expires })
    }

    pub async fn get(&self, path: &str) -> Result<Upstream, UpstreamError> {
        let response = self
            .http
            .get(format!("{}{path}", self.base))
            .header("X-Compatibility-Date", &self.compat_date)
            .header(header::ACCEPT, "application/json")
            .send()
            .await
            .map_err(|error| UpstreamError::Network(error.to_string()))?;
        Self::finish(response).await
    }

    pub async fn post_json(
        &self,
        path: &str,
        body: &serde_json::Value,
    ) -> Result<Upstream, UpstreamError> {
        let response = self
            .http
            .post(format!("{}{path}", self.base))
            .header("X-Compatibility-Date", &self.compat_date)
            .json(body)
            .send()
            .await
            .map_err(|error| UpstreamError::Network(error.to_string()))?;
        Self::finish(response).await
    }
}
