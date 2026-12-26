//! 海盗入侵的腐败和镇压（挂在 `/v1/warzone/`，随 `esi` 模块一起启用），和这个模块的其他几条路由。
//!
//! ESI 没有这份数据；来源是 EVE 官网自己用的 `/api/warzone/insurgency`（见 website.rs）。

use std::sync::Arc;

use axum::{extract::State, response::Response, routing::get, Router};
use eve_core::{BackgroundTask, Config, Ctx, Module, StatusFn};
use serde::{Deserialize, Serialize};
use tracing::info;
use utoipa::{OpenApi, ToSchema};

use crate::advantage::{self, Advantages};
use crate::client::UpstreamClient;
use crate::history::{self, History, HistoryDb};
use crate::website::{Feed, WebsiteData};

const URL: &str = "https://www.eveonline.com/api/warzone/insurgency";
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

impl WebsiteData for Insurgencies {
    const NAME: &'static str = "insurgency";

    fn parse(body: &[u8], fetched_at: u64) -> Result<Self, String> {
        Ok(Self {
            fetched_at,
            campaigns: parse(body)?,
        })
    }

    fn fetched_at(&self) -> u64 {
        self.fetched_at
    }

    fn count(&self) -> usize {
        self.campaigns.iter().map(|c| c.systems.len()).sum()
    }
}

pub type InsurgencyState = Feed<Insurgencies>;

/// 进行中的海盗入侵：每个受影响的星系的腐败和镇压。
#[utoipa::path(
    get,
    path = "/v1/warzone/insurgency",
    responses((status = 200, description = "最近一次取到的数据，时间见 fetchedAt", body = Insurgencies), (status = 503, description = "还没有取到过"))
)]
async fn insurgency(State(state): State<Arc<InsurgencyState>>) -> Response {
    state.response()
}

#[derive(OpenApi)]
#[openapi(
    paths(
        insurgency,
        advantage::advantage,
        history::npc_kills,
        history::sovereignty_changes
    ),
    components(schemas(
        Insurgencies,
        InsurgencyCampaign,
        InsurgencySystem,
        InsurgencyLevel,
        Advantages,
        advantage::SystemAdvantage,
        advantage::FactionAdvantage,
        history::NpcKills,
        history::NpcKillsSystem,
        history::SovereigntyChanges,
        history::SovereigntyChange
    ))
)]
pub struct WarzoneApi;

pub struct WarzoneModule {
    state: Arc<InsurgencyState>,
    advantage: Option<Arc<Feed<Advantages>>>,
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
            .with_advantage(Arc::new(Feed::new(advantage::URL, &config.user_agent)))
            .with_history(History::new(HistoryDb::open(&config.data_dir), esi))
    }

    pub fn with_state(state: Arc<InsurgencyState>) -> Self {
        Self {
            state,
            advantage: None,
            history: None,
        }
    }

    /// 势力战争双方的优势值。
    #[must_use]
    pub fn with_advantage(mut self, feed: Arc<Feed<Advantages>>) -> Self {
        self.advantage = Some(feed);
        self
    }

    /// 打开自己攒的历史：NPC 被毁数和主权变更。
    #[must_use]
    pub fn with_history(mut self, history: History) -> Self {
        self.history = Some(Arc::new(history));
        self
    }
}

impl Module for WarzoneModule {
    fn id(&self) -> &'static str {
        "warzone"
    }

    fn routes(&self, _ctx: &Ctx) -> Router {
        let mut router = Router::new()
            .route("/insurgency", get(insurgency))
            .with_state(Arc::clone(&self.state));
        if let Some(feed) = &self.advantage {
            router = router.merge(advantage::routes(Arc::clone(feed)));
        }
        match &self.history {
            Some(history) => router.merge(history::routes(Arc::clone(history))),
            None => router,
        }
    }

    fn tasks(&self, _ctx: &Ctx) -> Vec<BackgroundTask> {
        let mut tasks = vec![self.state.task()];
        tasks.extend(self.advantage.as_ref().map(|feed| feed.task()));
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
        let insurgency = Arc::clone(&self.state);
        let advantage = self.advantage.clone();
        Some(Arc::new(move || {
            let mut status = insurgency.status();
            if let Some(feed) = &advantage {
                status["advantage"] = feed.status();
            }
            Box::pin(async move { status })
        }))
    }
}
