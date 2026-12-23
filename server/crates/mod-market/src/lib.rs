//! 市场镜像：订单采集、统计、对外接口（挂在 `/v1/market/`）。

pub mod cache;
pub mod collector;
pub mod contract_book;
pub mod contracts;
pub mod esi;
pub mod http;
pub mod loyalty;
pub mod model;
pub mod regional;
pub mod snapshot_orders;
pub mod stats;
pub mod store;
pub mod universe_history;
pub mod walk;

use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use eve_core::{BackgroundTask, Config, Ctx, Module, StatusFn};

pub use contracts::{ContractsApi, ContractsModule};
pub use http::MarketApi;
pub use loyalty::LoyaltyApi;

pub struct MarketModule {
    state: Arc<http::MarketState>,
    /// 各星域错开启动，避免同时开始全量翻页
    stagger: Duration,
    fast_regions: Vec<u32>,
    slow_interval: Duration,
    /// EVE Ref 每日市场历史的导入（星域均价）；没有就不导入，只剩 ESI 补缺
    importer: Option<Arc<regional::EverefClient>>,
    /// NPC 军团忠诚点商店的兑换清单
    loyalty: Arc<loyalty::LoyaltyStore>,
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
        let regional = Arc::new(regional::RegionalStore::open(
            &config.data_dir,
            config.market_regions.clone(),
        ));
        module.state = Arc::new(
            http::MarketState::new(
                Arc::clone(module.state.esi()),
                config.market_regions.clone(),
            )
            .with_regional(regional)
            .with_universe_history(Arc::new(universe_history::UniverseHistoryStore::open(
                &config.data_dir,
            )))
            .with_snapshot(Arc::new(snapshot_orders::SnapshotStore::open(
                &config.data_dir,
            ))),
        );
        module.loyalty = Arc::new(loyalty::LoyaltyStore::open(&config.data_dir));
        module.importer = Some(Arc::new(regional::EverefClient::new(
            &config.everef_base,
            &config.user_agent,
        )));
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
            importer: None,
            loyalty: Arc::new(loyalty::LoyaltyStore::in_memory()),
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
        http::routes(Arc::clone(&self.state)).merge(loyalty::routes(Arc::clone(&self.loyalty)))
    }

    fn status(&self) -> Option<StatusFn> {
        let state = Arc::clone(&self.state);
        let loyalty = Arc::clone(&self.loyalty);
        Some(Arc::new(move || {
            let state = Arc::clone(&state);
            let loyalty = Arc::clone(&loyalty);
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
                serde_json::json!({
                    "regions": regions,
                    "esiQuota": quota,
                    "esiGate": state.esi().gate().snapshot(),
                    "regionalAverage": state.regional().status(),
                    "loyalty": loyalty.status(),
                    "universeSnapshot": state.snapshot().status(),
                    "universeHistory": state.universe_history().status(),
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
        // 星域均价和全宇宙历史：先把库里的数据读进内存，再每小时从 EVE Ref 核对；缺的物品由补缺任务向 ESI 要
        let regional = Arc::clone(self.state.regional());
        if let Some(importer) = &self.importer {
            tasks.push(BackgroundTask {
                name: "market-universe-snapshot",
                future: Box::pin(snapshot_orders::run_puller(
                    Arc::clone(self.state.snapshot()),
                    Arc::clone(importer),
                    self.state.regions().to_vec(),
                )),
            });
            let importer = Arc::clone(importer);
            let store = Arc::clone(&regional);
            let universe = Arc::clone(self.state.universe_history());
            tasks.push(BackgroundTask {
                name: "market-history-import",
                future: Box::pin(
                    async move { regional::run_importer(store, universe, importer).await },
                ),
            });
        }
        let loyalty = Arc::clone(&self.loyalty);
        let esi = Arc::clone(self.state.esi());
        tasks.push(BackgroundTask {
            name: "market-loyalty-puller",
            future: Box::pin(loyalty::run_puller(loyalty, esi)),
        });
        let esi = Arc::clone(self.state.esi());
        tasks.push(BackgroundTask {
            name: "market-regional-gap-fill",
            future: Box::pin(async move { regional.run_gap_fill(esi).await }),
        });
        tasks
    }
}
