//! 海盗入侵的腐败和镇压（挂在 `/v1/warzone/`，随 `esi` 模块一起启用）。
//!
//! ESI 没有这份数据；来源是 EVE 官网自己用的 `/api/warzone/insurgency`，没有公开文档，
//! 所以每次都校验格式。后台定时取一份存在内存里给所有人用，用户的请求从不触发取数；
//! 取不到或格式变了就保留上次的，由 `fetchedAt` 说明是什么时候的。

use std::future::Future;
use std::sync::{Arc, RwLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::{
    extract::State,
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use eve_core::{BackgroundTask, Config, Ctx, Module, StatusFn};
use serde::{Deserialize, Serialize};
use tracing::{info, warn};
use utoipa::{OpenApi, ToSchema};

use crate::client::UpstreamClient;
use crate::history::{self, History, HistoryDb};

const URL: &str = "https://www.eveonline.com/api/warzone/insurgency";
/// 官网响应的 s-maxage 是 600 秒：不比它更勤
const MIN_INTERVAL: Duration = Duration::from_secs(600);
const MAX_INTERVAL: Duration = Duration::from_secs(3600);
/// 失败后先等这么久再试（官网的 max-age），之后每次加倍
const FIRST_RETRY: Duration = Duration::from_secs(150);
/// 对方用 Retry-After 要求的等待，最多听这么久
const MAX_RETRY_AFTER: Duration = Duration::from_secs(24 * 3600);
const MAX_BYTES: usize = 1024 * 1024;
const MAX_STAGE: u8 = 5;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct InsurgencyLevel {
    /// 等级，0 到 5
    pub stage: u8,
    /// 百分比，0 到 100
    pub percent: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct InsurgencySystem {
    pub system_id: i64,
    pub corruption: InsurgencyLevel,
    pub suppression: InsurgencyLevel,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct InsurgencyCampaign {
    /// 海盗势力
    pub faction_id: i64,
    pub systems: Vec<InsurgencySystem>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct Insurgencies {
    /// 从官网取到这份数据的时间，秒级时间戳
    pub fetched_at: u64,
    pub campaigns: Vec<InsurgencyCampaign>,
}

// ---- 官网的格式：只写用得到的字段，多出来的不管，少了或类型不对就算格式变了 ----

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawCampaign {
    pirate_faction_id: i64,
    state: String,
    insurgencies: Vec<RawSystem>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawSystem {
    solar_system: RawSolarSystem,
    corruption_percentage: f64,
    corruption_state: u8,
    suppression_percentage: f64,
    suppression_state: u8,
}

#[derive(Deserialize)]
struct RawSolarSystem {
    id: i64,
}

fn level(stage: u8, percent: f64) -> Result<InsurgencyLevel, String> {
    if stage > MAX_STAGE {
        return Err(format!("stage {stage} is out of range"));
    }
    if !(0.0..=100.0).contains(&percent) {
        return Err(format!("percentage {percent} is out of range"));
    }
    Ok(InsurgencyLevel { stage, percent })
}

/// 解析并校验；没有进行中的入侵时是空列表，不算错。
pub fn parse(body: &[u8]) -> Result<Vec<InsurgencyCampaign>, String> {
    let raw: Vec<RawCampaign> =
        serde_json::from_slice(body).map_err(|error| format!("unexpected format: {error}"))?;
    let mut campaigns = Vec::new();
    for campaign in raw {
        if campaign.pirate_faction_id <= 0 {
            return Err("invalid faction id".to_owned());
        }
        if !campaign.state.eq_ignore_ascii_case("ACTIVE") {
            info!(state = %campaign.state, "skipping an insurgency that is not active");
            continue;
        }
        let systems = campaign
            .insurgencies
            .into_iter()
            .map(|row| {
                if row.solar_system.id <= 0 {
                    return Err("invalid solar system id".to_owned());
                }
                Ok(InsurgencySystem {
                    system_id: row.solar_system.id,
                    corruption: level(row.corruption_state, row.corruption_percentage)?,
                    suppression: level(row.suppression_state, row.suppression_percentage)?,
                })
            })
            .collect::<Result<_, String>>()?;
        campaigns.push(InsurgencyCampaign {
            faction_id: campaign.pirate_faction_id,
            systems,
        });
    }
    Ok(campaigns)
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

#[derive(Default)]
struct Inner {
    data: Option<Arc<Insurgencies>>,
    failures: u32,
    last_error: Option<String>,
}

pub struct InsurgencyState {
    http: reqwest::Client,
    url: String,
    inner: RwLock<Inner>,
}

fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

impl InsurgencyState {
    pub fn new(url: &str, user_agent: &str) -> Self {
        Self {
            http: reqwest::Client::builder()
                .user_agent(user_agent)
                .timeout(Duration::from_secs(30))
                .build()
                .expect("http client"),
            url: url.to_owned(),
            inner: RwLock::default(),
        }
    }

    async fn fetch(&self) -> Result<(Vec<InsurgencyCampaign>, Duration), Failure> {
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
        Ok((parse(&body)?, delay))
    }

    /// 取一次；返回多久以后再取。
    pub async fn refresh(&self) -> Duration {
        let result = self.fetch().await;
        let mut inner = self.inner.write().unwrap_or_else(|e| e.into_inner());
        match result {
            Ok((campaigns, delay)) => {
                info!(
                    campaigns = campaigns.len(),
                    systems = campaigns.iter().map(|c| c.systems.len()).sum::<usize>(),
                    "insurgencies refreshed"
                );
                *inner = Inner {
                    data: Some(Arc::new(Insurgencies {
                        fetched_at: unix_now(),
                        campaigns,
                    })),
                    ..Inner::default()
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
                    error = %message,
                    failures = inner.failures,
                    keeping_data_from = inner.data.as_ref().map(|d| d.fetched_at),
                    retry_in_s = delay.as_secs(),
                    "insurgencies refresh failed"
                );
                inner.last_error = Some(message);
                delay
            }
        }
    }

    fn status(&self) -> serde_json::Value {
        let inner = self.inner.read().unwrap_or_else(|e| e.into_inner());
        serde_json::json!({
            "ageSeconds": inner.data.as_ref().map(|d| unix_now().saturating_sub(d.fetched_at)),
            "campaigns": inner.data.as_ref().map(|d| d.campaigns.len()),
            "failures": inner.failures,
            "lastError": inner.last_error,
        })
    }
}

/// 进行中的海盗入侵：每个受影响的星系的腐败和镇压。
#[utoipa::path(
    get,
    path = "/v1/warzone/insurgency",
    responses((status = 200, description = "最近一次取到的数据，时间见 fetchedAt", body = Insurgencies), (status = 503, description = "还没有取到过"))
)]
async fn insurgency(State(state): State<Arc<InsurgencyState>>) -> Response {
    let data = state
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
            Json(serde_json::json!({ "error": "insurgency data unavailable" })),
        )
            .into_response(),
    }
}

#[derive(OpenApi)]
#[openapi(
    paths(insurgency, history::npc_kills, history::sovereignty_changes),
    components(schemas(
        Insurgencies,
        InsurgencyCampaign,
        InsurgencySystem,
        InsurgencyLevel,
        history::NpcKills,
        history::NpcKillsSystem,
        history::SovereigntyChanges,
        history::SovereigntyChange
    ))
)]
pub struct WarzoneApi;

pub struct WarzoneModule {
    state: Arc<InsurgencyState>,
    history: Option<Arc<History>>,
}

impl WarzoneModule {
    pub fn new(config: &Config) -> Self {
        let esi = UpstreamClient::new(
            config
                .esi_base
                .trim_end_matches('/')
                .trim_end_matches("/latest"),
            &config.esi_compat_date,
            &config.user_agent,
        )
        .with_gate(eve_core::esi_gate::EsiGate::shared(&config.data_dir));
        Self::with_state(Arc::new(InsurgencyState::new(URL, &config.user_agent)))
            .with_history(History::new(HistoryDb::open(&config.data_dir), esi))
    }

    pub fn with_state(state: Arc<InsurgencyState>) -> Self {
        Self {
            state,
            history: None,
        }
    }

    /// 打开自己攒的历史：NPC 被毁数和主权变更。
    #[must_use]
    pub fn with_history(mut self, history: History) -> Self {
        self.history = Some(Arc::new(history));
        self
    }

    fn poll(&self) -> impl Future<Output = ()> + Send + 'static {
        let state = Arc::clone(&self.state);
        async move {
            loop {
                let delay = state.refresh().await;
                tokio::time::sleep(delay).await;
            }
        }
    }
}

impl Module for WarzoneModule {
    fn id(&self) -> &'static str {
        "warzone"
    }

    fn routes(&self, _ctx: &Ctx) -> Router {
        let router = Router::new()
            .route("/insurgency", get(insurgency))
            .with_state(Arc::clone(&self.state));
        match &self.history {
            Some(history) => router.merge(history::routes(Arc::clone(history))),
            None => router,
        }
    }

    fn tasks(&self, _ctx: &Ctx) -> Vec<BackgroundTask> {
        let mut tasks = vec![BackgroundTask {
            name: "insurgency",
            future: Box::pin(self.poll()),
        }];
        if let Some(history) = &self.history {
            let npc = Arc::clone(history);
            tasks.push(BackgroundTask {
                name: "npc-kills",
                future: Box::pin(async move {
                    loop {
                        let delay = npc.refresh_npc().await;
                        tokio::time::sleep(delay).await;
                    }
                }),
            });
            let sovereignty = Arc::clone(history);
            tasks.push(BackgroundTask {
                name: "sovereignty-changes",
                future: Box::pin(async move {
                    loop {
                        let delay = sovereignty.refresh_sovereignty().await;
                        tokio::time::sleep(delay).await;
                    }
                }),
            });
        }
        tasks
    }

    fn status(&self) -> Option<StatusFn> {
        let state = Arc::clone(&self.state);
        Some(Arc::new(move || {
            let state = Arc::clone(&state);
            Box::pin(async move { state.status() })
        }))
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
