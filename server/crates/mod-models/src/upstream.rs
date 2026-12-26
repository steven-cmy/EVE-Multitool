//! 从 CCP 的服务器读游戏版本、资源清单和资源文件。

use std::time::Duration;

use reqwest::header;
use tokio::sync::Semaphore;

/// 同时最多下载几个文件，不给 CCP 的服务器添负担。
const MAX_IN_FLIGHT: usize = 8;
const TIMEOUT: Duration = Duration::from_secs(50);
/// 单个文件的上限；预览用到的文件压缩后都在几十 MB 以内。
const MAX_BODY: u64 = 64 * 1024 * 1024;

/// 一个文件，内容和 CCP 给的一样；多数本来就是 gzip。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Blob {
    pub body: Vec<u8>,
    pub gzip: bool,
}

pub struct Upstream {
    /// 自动解压，读清单用
    text: reqwest::Client,
    /// 不解压，转发文件用
    raw: reqwest::Client,
    info_url: String,
    binaries: String,
    resources: String,
    flight: Semaphore,
}

impl Upstream {
    pub fn new(info_url: &str, binaries: &str, resources: &str, user_agent: &str) -> Self {
        let client = || {
            reqwest::Client::builder()
                .user_agent(user_agent)
                .timeout(TIMEOUT)
        };
        Self {
            text: client().build().expect("http client"),
            raw: client().no_gzip().build().expect("http client"),
            info_url: info_url.to_owned(),
            binaries: binaries.trim_end_matches('/').to_owned(),
            resources: resources.trim_end_matches('/').to_owned(),
            flight: Semaphore::new(MAX_IN_FLIGHT),
        }
    }

    async fn get(client: &reqwest::Client, url: &str) -> Result<reqwest::Response, String> {
        let response = client
            .get(url)
            .send()
            .await
            .map_err(|error| error.to_string())?;
        if !response.status().is_success() {
            return Err(format!("HTTP {} for {url}", response.status().as_u16()));
        }
        Ok(response)
    }

    async fn read_text(&self, url: &str) -> Result<String, String> {
        Self::get(&self.text, url)
            .await?
            .text()
            .await
            .map_err(|error| error.to_string())
    }

    /// 当前的游戏版本号。
    pub async fn build(&self) -> Result<String, String> {
        let text = self.read_text(&self.info_url).await?;
        let info: serde_json::Value =
            serde_json::from_str(&text).map_err(|error| error.to_string())?;
        ["build", "buildNumber"]
            .iter()
            .filter_map(|key| match &info[*key] {
                serde_json::Value::String(text) => Some(text.clone()),
                serde_json::Value::Number(number) => Some(number.to_string()),
                _ => None,
            })
            .find(|build| !build.is_empty() && build.bytes().all(|b| b.is_ascii_digit()))
            .ok_or_else(|| "unexpected client version info".to_owned())
    }

    /// 这个版本的资源清单。
    pub async fn resource_index(&self, build: &str) -> Result<String, String> {
        let manifest = self
            .read_text(&format!("{}/eveonline_{build}.txt", self.binaries))
            .await?;
        let file = manifest
            .lines()
            .find_map(|line| line.trim().strip_prefix("app:/resfileindex.txt,"))
            .and_then(|rest| rest.split(',').next())
            .filter(|file| crate::index::is_download_path(file))
            .ok_or_else(|| "resfileindex.txt is not in the client manifest".to_owned())?;
        self.read_text(&format!("{}/{file}", self.binaries)).await
    }

    pub async fn file(&self, path: &str) -> Result<Blob, String> {
        let _permit = self
            .flight
            .acquire()
            .await
            .map_err(|error| error.to_string())?;
        // 不带 Accept-Encoding，CCP 也按存的样子给，多数是 gzip
        let response = Self::get(&self.raw, &format!("{}/{path}", self.resources)).await?;
        if response
            .content_length()
            .is_some_and(|size| size > MAX_BODY)
        {
            return Err(format!("too large: {path}"));
        }
        let gzip = match response.headers().get(header::CONTENT_ENCODING) {
            None => false,
            Some(value) if value.as_bytes() == b"gzip" => true,
            Some(value) => return Err(format!("unexpected encoding {value:?}: {path}")),
        };
        let body = response.bytes().await.map_err(|error| error.to_string())?;
        if body.len() as u64 > MAX_BODY {
            return Err(format!("too large: {path}"));
        }
        Ok(Blob {
            body: body.to_vec(),
            gzip,
        })
    }
}
