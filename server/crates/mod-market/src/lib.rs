//! 市场镜像：订单采集、统计、对外接口（挂在 `/v1/market/`）。

pub mod cache;
pub mod collector;
pub mod esi;
pub mod http;
pub mod model;
pub mod stats;
pub mod store;
pub mod walk;

use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use eve_core::{BackgroundTask, Config, Ctx, Module, StatusFn};

pub use http::MarketApi;

pub struct MarketModule {
    state: Arc<http::MarketState>,
    /// 各星域错开启动，避免同时开始全量翻页
    stagger: Duration,
    fast_regions: Vec<u32>,
    slow_interval: Duration,
}

impl MarketModule {
    pub const ID: &'static str = "market";

    pub fn new(config: &Config) -> Self {
        let esi = esi::EsiClient::new(
            &config.esi_base,
            &config.esi_compat_date,
            &config.user_agent,
        )
        .with_gate(eve_core::esi_gate::EsiGate::shared(&config.data_dir));
        let mut module =
            Self::with_client(esi, config.market_regions.clone(), Duration::from_secs(5));
        module.fast_regions.clone_from(&config.market_fast_regions);
        module.slow_interval = Duration::from_secs(config.market_slow_interval_s);
        module
    }

    pub fn with_client(esi: esi::EsiClient, regions: Vec<u32>, stagger: Duration) -> Self {
        Self {
            state: Arc::new(http::MarketState::new(Arc::new(esi), regions)),
            stagger,
            fast_regions: Vec::new(),
            slow_interval: Duration::ZERO,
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

    fn status(&self) -> Option<StatusFn> {
        let state = Arc::clone(&self.state);
        Some(Arc::new(move || {
            let state = Arc::clone(&state);
            Box::pin(async move {
                let now = std::time::SystemTime::now();
                let regions: Vec<serde_json::Value> = state
                    .regions()
                    .iter()
                    .map(|region| match state.store().get(*region) {
                        Some(book) => serde_json::json!({
                            "region": region,
                            "loaded": true,
                            "orders": book.order_count,
                            "types": book.by_type.len(),
                            "ageSeconds": now.duration_since(book.fetched_at).map_or(0, |d| d.as_secs()),
                            "version": book.version,
                        }),
                        None => serde_json::json!({ "region": region, "loaded": false }),
                    })
                    .collect();
                let quota = state.esi().quota_estimate().map(|(remaining, limit)| {
                    serde_json::json!({ "remaining": remaining, "limit": limit })
                });
                serde_json::json!({ "regions": regions, "esiQuota": quota, "esiGate": state.esi().gate().snapshot() })
            })
        }))
    }

    fn tasks(&self, _ctx: &Ctx) -> Vec<BackgroundTask> {
        self.state
            .regions()
            .iter()
            .enumerate()
            .map(|(index, region)| {
                let delay = self.stagger * u32::try_from(index).unwrap_or(0);
                let min_delay = if self.fast_regions.contains(region) {
                    Duration::ZERO
                } else {
                    self.slow_interval
                };
                BackgroundTask {
                    name: "market-collector",
                    future: Box::pin(collector::run_region(
                        Arc::clone(self.state.esi()),
                        Arc::clone(self.state.store()),
                        *region,
                        delay,
                        min_delay,
                    )),
                }
            })
            .collect()
    }
}
