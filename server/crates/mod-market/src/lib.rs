//! 市场镜像：订单采集、统计、对外接口（挂在 `/v1/market/`）。

pub mod cache;
pub mod collector;
pub mod esi;
pub mod http;
pub mod model;
pub mod stats;
pub mod store;

use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use eve_core::{BackgroundTask, Config, Ctx, Module};

pub use http::MarketApi;

pub struct MarketModule {
    state: Arc<http::MarketState>,
    /// 各星域错开启动，避免同时开始全量翻页
    stagger: Duration,
}

impl MarketModule {
    pub const ID: &'static str = "market";

    pub fn new(config: &Config) -> Self {
        let esi = esi::EsiClient::new(
            &config.esi_base,
            &config.esi_compat_date,
            &config.user_agent,
        );
        Self::with_client(esi, config.market_regions.clone(), Duration::from_secs(5))
    }

    pub fn with_client(esi: esi::EsiClient, regions: Vec<u32>, stagger: Duration) -> Self {
        Self {
            state: Arc::new(http::MarketState::new(Arc::new(esi), regions)),
            stagger,
        }
    }

    pub fn state(&self) -> Arc<http::MarketState> {
        Arc::clone(&self.state)
    }
}

impl Module for MarketModule {
    fn id(&self) -> &'static str {
        Self::ID
    }

    fn routes(&self, _ctx: &Ctx) -> Router {
        http::routes(Arc::clone(&self.state))
    }

    fn tasks(&self, _ctx: &Ctx) -> Vec<BackgroundTask> {
        self.state
            .regions()
            .iter()
            .enumerate()
            .map(|(index, region)| {
                let delay = self.stagger * u32::try_from(index).unwrap_or(0);
                BackgroundTask {
                    name: "market-collector",
                    future: Box::pin(collector::run_region(
                        Arc::clone(self.state.esi()),
                        Arc::clone(self.state.store()),
                        *region,
                        delay,
                    )),
                }
            })
            .collect()
    }
}
