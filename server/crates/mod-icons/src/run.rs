//! 更新检查：冷启动一次，之后每天在设定的时间（UTC）检查一次 CCP 客户端版本，
//! 有变化才下载、生成、导入。失败就按间隔重试几次，不会一直打 CCP 的服务器。

use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use tokio::sync::Mutex;

use crate::generate::Generator;
use crate::import::{import, MIN_TYPES};
use crate::layout::{BuildInfo, BUILD_KEY};
use crate::store::Store;

pub const CHECK_RETRIES: u32 = 6;
pub const CHECK_RETRY_WAIT: Duration = Duration::from_secs(10 * 60);
pub const GENERATE_RETRIES: u32 = 3;
pub const GENERATE_RETRY_WAIT: Duration = Duration::from_secs(3600);

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunState {
    /// 仓库里图标对应的客户端版本。
    pub stored_build: Option<u64>,
    /// 最近一次看到的 CCP 当前版本。
    pub current_build: Option<u64>,
    pub last_check_at: Option<u64>,
    pub running: bool,
    pub last_error: Option<String>,
    pub last_imported_at: Option<u64>,
    pub new_blobs: usize,
}

#[derive(Clone)]
pub struct Runner {
    pub store: Store,
    pub generator: Generator,
    pub client: reqwest::Client,
    pub client_info_url: String,
    pub check_minute: u32,
    pub state: Arc<Mutex<RunState>>,
    /// 导入完成后通知服务端清掉索引缓存。
    pub on_imported: Arc<dyn Fn() + Send + Sync>,
    pub min_types: usize,
}

pub fn unix_now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or(0)
}

/// 距离下一个“每天 minute 分钟（UTC）”还有多少秒；正好在点上时算下一天。
pub fn seconds_until(now_unix: u64, minute_of_day: u32) -> u64 {
    let day = 86_400;
    let target = u64::from(minute_of_day) * 60;
    let today = now_unix % day;
    if target > today {
        target - today
    } else {
        day - today + target
    }
}

pub fn stored_build(store: &Store) -> Option<u64> {
    let bytes = store.get(BUILD_KEY).ok().flatten()?;
    serde_json::from_slice::<BuildInfo>(&bytes)
        .ok()
        .map(|info| info.build)
}

/// ISO 时间（UTC，到秒）。
fn iso(now_unix: u64) -> String {
    let days = (now_unix / 86_400) as i64;
    let rest = now_unix % 86_400;
    // civil from days（Howard Hinnant）
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let year = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if month <= 2 { year + 1 } else { year };
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z",
        rest / 3600,
        rest % 3600 / 60,
        rest % 60
    )
}

impl Runner {
    async fn current_build(&self) -> Result<u64, String> {
        let response = self
            .client
            .get(&self.client_info_url)
            .send()
            .await
            .map_err(|error| error.to_string())?;
        if !response.status().is_success() {
            return Err(format!(
                "{}: HTTP {}",
                self.client_info_url,
                response.status()
            ));
        }
        let value: serde_json::Value = response.json().await.map_err(|error| error.to_string())?;
        let raw = &value["buildNumber"];
        raw.as_u64()
            .or_else(|| raw.as_str().and_then(|text| text.parse().ok()))
            .filter(|build| *build > 0)
            .ok_or_else(|| format!("unexpected build number: {raw}"))
    }

    async fn set_error(&self, message: Option<String>) {
        self.state.lock().await.last_error = message;
    }

    /// 生成并导入；成功后清理。
    pub async fn generate_and_import(&self, build: u64) -> Result<(), String> {
        self.state.lock().await.running = true;
        let result = async {
            let bundles = self.generator.run().await?;
            let store = self.store.clone();
            let min_types = self.min_types;
            let report = tokio::task::spawn_blocking(move || {
                import(&store, &bundles, build, min_types, &iso(unix_now()))
            })
            .await
            .map_err(|error| error.to_string())??;
            self.generator.clean_up().await;
            (self.on_imported)();
            let mut state = self.state.lock().await;
            state.stored_build = Some(build);
            state.last_imported_at = Some(unix_now());
            state.new_blobs = report.new_blobs;
            tracing::info!(
                build,
                new_blobs = report.new_blobs,
                shards = report.shards_written,
                "icons imported"
            );
            Ok::<(), String>(())
        }
        .await;
        self.state.lock().await.running = false;
        result
    }

    /// 一轮检查：版本没变什么都不做；变了（或仓库是空的）就生成导入。
    pub async fn cycle(
        &self,
        sleep: impl Fn(Duration) -> std::pin::Pin<Box<dyn std::future::Future<Output = ()> + Send>>,
    ) {
        let mut current = None;
        for attempt in 0..CHECK_RETRIES {
            match self.current_build().await {
                Ok(build) => {
                    current = Some(build);
                    break;
                }
                Err(error) => {
                    tracing::warn!(attempt, %error, "cannot read the client build");
                    self.set_error(Some(error)).await;
                    sleep(CHECK_RETRY_WAIT).await;
                }
            }
        }
        let Some(current) = current else { return };
        let stored = stored_build(&self.store);
        {
            let mut state = self.state.lock().await;
            state.current_build = Some(current);
            state.stored_build = stored;
            state.last_check_at = Some(unix_now());
            state.last_error = None;
        }
        if stored == Some(current) {
            tracing::info!(build = current, "icons are up to date");
            return;
        }
        tracing::info!(current, ?stored, "icon update needed");
        for attempt in 0..GENERATE_RETRIES {
            match self.generate_and_import(current).await {
                Ok(()) => {
                    self.set_error(None).await;
                    return;
                }
                Err(error) => {
                    tracing::warn!(attempt, %error, "icon generation failed");
                    self.set_error(Some(error)).await;
                    sleep(GENERATE_RETRY_WAIT).await;
                }
            }
        }
    }

    pub async fn run_forever(self) {
        let sleep = |duration: Duration| -> std::pin::Pin<Box<dyn std::future::Future<Output = ()> + Send>> {
            Box::pin(tokio::time::sleep(duration))
        };
        self.cycle(sleep).await;
        loop {
            let wait = seconds_until(unix_now(), self.check_minute);
            tokio::time::sleep(Duration::from_secs(wait)).await;
            self.cycle(sleep).await;
        }
    }
}

pub const DEFAULT_MIN_TYPES: usize = MIN_TYPES;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn next_check_is_today_or_tomorrow() {
        let day = 1_800_000_000 / 86_400 * 86_400;
        // 10:00 → 今天 11:15，75 分钟后
        assert_eq!(seconds_until(day + 10 * 3600, 11 * 60 + 15), 75 * 60);
        // 11:15 整 → 明天
        assert_eq!(
            seconds_until(day + 11 * 3600 + 15 * 60, 11 * 60 + 15),
            86_400
        );
        // 12:00 → 明天 11:15
        assert_eq!(
            seconds_until(day + 12 * 3600, 11 * 60 + 15),
            23 * 3600 + 15 * 60
        );
    }

    #[test]
    fn iso_formats_utc() {
        assert_eq!(iso(0), "1970-01-01T00:00:00Z");
        assert_eq!(iso(1_796_000_000), "2026-11-30T00:53:20Z");
    }
}
