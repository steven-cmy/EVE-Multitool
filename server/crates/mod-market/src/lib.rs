//! 市场镜像：订单采集、统计、对外接口（挂在 `/v1/market/`）。

pub mod backfill;
pub mod cache;
pub mod collector;
pub mod esi;
pub mod history;
pub mod http;
pub mod import;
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
    history_store: Arc<history::MarketHistoryStore>,
    importer: import::RefImporter,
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
        let history_store = Arc::new(history::MarketHistoryStore::open(&config.data_dir));
        let backfill = Arc::new(backfill::EsiBackfillQueue::new());
        let state = Arc::new(http::MarketState::with_history(
            Arc::new(esi),
            config.market_regions.clone(),
            Arc::clone(&history_store),
            backfill,
        ));
        Self {
            state,
            stagger: Duration::from_secs(5),
            fast_regions: config.market_fast_regions.clone(),
            slow_interval: Duration::from_secs(config.market_slow_interval_s),
            history_store,
            importer: import::RefImporter::new(&config.everef_base, &config.user_agent),
        }
    }

    pub fn with_client(esi: esi::EsiClient, regions: Vec<u32>, stagger: Duration) -> Self {
        let history_store = Arc::new(history::MarketHistoryStore::in_memory());
        let state = Arc::new(http::MarketState::with_history(
            Arc::new(esi),
            regions,
            Arc::clone(&history_store),
            Arc::new(backfill::EsiBackfillQueue::new()),
        ));
        Self {
            state,
            stagger,
            fast_regions: Vec::new(),
            slow_interval: Duration::ZERO,
            history_store,
            importer: import::RefImporter::new(
                "https://data.everef.net",
                "eve-multitool-backend (+https://github.com/steven-cmy/EVE-Multitool)",
            ),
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
                let today = history::today_utc();
                let coverage = state
                    .history_store()
                    .coverage(state.regions(), &today)
                    .await
                    .unwrap_or_default();
                let import_status = state.history_store().import_status().await.ok();
                let esi_backfill_queue = state.backfill().len().await;
                serde_json::json!({
                    "regions": regions,
                    "esiQuota": quota,
                    "esiGate": state.esi().gate().snapshot(),
                    "history": {
                        "coverage": coverage,
                        "everefLastDay": import_status.as_ref().and_then(|status| status.last_day.clone()),
                        "everefLastImportedAt": import_status.and_then(|status| status.last_imported_at),
                        "esiBackfillQueue": esi_backfill_queue,
                    }
                })
            })
        }))
    }

    fn tasks(&self, _ctx: &Ctx) -> Vec<BackgroundTask> {
        let mut tasks: Vec<BackgroundTask> = self
            .state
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
            .collect();
        tasks.push(BackgroundTask {
            name: "market-history-import",
            future: Box::pin(import::run(
                Arc::clone(&self.history_store),
                self.importer.clone(),
                self.state.regions().to_vec(),
                Duration::from_secs(3600),
            )),
        });
        tasks.push(BackgroundTask {
            name: "market-history-backfill",
            future: Box::pin(backfill::run(
                Arc::clone(self.state.esi()),
                Arc::clone(&self.history_store),
                Arc::clone(self.state.backfill()),
            )),
        });
        tasks
    }
}
