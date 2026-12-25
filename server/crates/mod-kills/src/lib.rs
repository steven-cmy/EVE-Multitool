//! 击杀流：R2Z2 采集、SQLite 存储、窗口/实体查询（挂在 `/v1/kills/`）。

pub mod archive;
pub mod batch;
pub mod camps;
pub mod collector;
pub mod copresence;
pub mod db;
pub mod drops;
pub mod evewho;
pub mod fw;
pub mod http;
pub mod intel;
pub mod model;
pub mod names;
pub mod raw;
pub mod raw_fill;
pub mod time;
pub mod zkb;

use std::sync::Arc;

use axum::Router;
use eve_core::{BackgroundTask, Config, Ctx, Module, StatusFn};
use eve_mod_esi::client::UpstreamClient;
use eve_mod_sde::service::SdeService;

pub use http::KillsApi;
pub use intel::IntelApi;

/// 角色情报的后端接口（挂在 `/v1/intel/`）：和击杀模块共用同一个库，跟它一起启用。
pub struct IntelModule {
    state: Arc<intel::IntelState>,
}

impl Module for IntelModule {
    fn id(&self) -> &'static str {
        "intel"
    }

    fn routes(&self, _ctx: &Ctx) -> Router {
        intel::routes(Arc::clone(&self.state))
    }

    fn tasks(&self, _ctx: &Ctx) -> Vec<BackgroundTask> {
        vec![BackgroundTask {
            name: "intel-changes",
            future: Box::pin(intel::run(Arc::clone(&self.state))),
        }]
    }
}

const FW_RETRY: eve_core::daily::Retry = eve_core::daily::Retry {
    wait: std::time::Duration::from_secs(600),
    max: 6,
};

pub struct KillsModule {
    state: Arc<http::KillsState>,
    client: Arc<collector::R2z2Client>,
    pacing: collector::Pacing,
    backfill: Option<(Arc<archive::ArchiveClient>, u32)>,
    zkill: Option<(Arc<zkb::ZkillClient>, zkb::ZkbPacing)>,
    names: Option<(Arc<UpstreamClient>, names::NamePacing)>,
    raw: Option<(Arc<UpstreamClient>, raw_fill::RawPacing)>,
    fw: Option<(Arc<UpstreamClient>, Arc<SdeService>)>,
}

impl KillsModule {
    pub const ID: &'static str = "kills";

    pub fn new(config: &Config) -> Self {
        let esi = || {
            UpstreamClient::new(
                &config.esi_base,
                &config.esi_compat_date,
                &config.user_agent,
            )
            .with_gate(eve_core::esi_gate::EsiGate::shared(&config.data_dir))
        };
        Self::with_parts(
            Arc::new(db::KillsDb::open(&config.data_dir)),
            collector::R2z2Client::new(&config.r2z2_base, &config.user_agent),
            config.kills_retention_days,
            collector::Pacing::default(),
        )
        .with_backfill(
            archive::ArchiveClient::new(&config.everef_base, &config.user_agent).with_reconcile(
                collector::R2z2Client::new(&config.r2z2_base, &config.user_agent),
                UpstreamClient::new(
                    &config.esi_base,
                    &config.esi_compat_date,
                    &config.user_agent,
                )
                .with_gate(eve_core::esi_gate::EsiGate::shared(&config.data_dir)),
                config.kills_retention_days,
            ),
            config.kills_backfill_days,
        )
        .with_zkill(
            zkb::ZkillClient::new(&config.zkill_base, &config.user_agent),
            zkb::ZkbPacing::default(),
        )
        .with_names(esi(), names::NamePacing::default())
        .with_raw_fill(esi(), raw_fill::RawPacing::default())
        .with_faction_warfare(esi(), eve_mod_sde::SdeModule::new(config).service())
    }

    pub fn intel(&self, config: &Config) -> IntelModule {
        let esi = UpstreamClient::new(
            &config.esi_base,
            &config.esi_compat_date,
            &config.user_agent,
        )
        .with_gate(eve_core::esi_gate::EsiGate::shared(&config.data_dir));
        IntelModule {
            state: Arc::new(
                intel::IntelState::new(Arc::clone(&self.state.db), esi).with_evewho(
                    evewho::EveWhoClient::new(&config.evewho_base, &config.user_agent),
                ),
            ),
        }
    }

    pub fn with_parts(
        db: Arc<db::KillsDb>,
        client: collector::R2z2Client,
        retention_days: u32,
        pacing: collector::Pacing,
    ) -> Self {
        Self {
            state: Arc::new(http::KillsState::new(db, retention_days)),
            client: Arc::new(client),
            pacing,
            backfill: None,
            zkill: None,
            names: None,
            raw: None,
            fw: None,
        }
    }

    /// 打开懒加载 zkb：后台向 zKillboard 逐封取登记过的击杀的点数、价值等。
    #[must_use]
    pub fn with_zkill(mut self, client: zkb::ZkillClient, pacing: zkb::ZkbPacing) -> Self {
        self.zkill = Some((Arc::new(client), pacing));
        self
    }

    /// 打开名称补全：后台向 ESI 批量解析击杀里出现过的角色、军团、联盟名称。
    #[must_use]
    pub fn with_names(mut self, client: UpstreamClient, pacing: names::NamePacing) -> Self {
        self.names = Some((Arc::new(client), pacing));
        self
    }

    /// 打开补原文：缺原文又有 hash 的击杀向 ESI 逐封取。
    #[must_use]
    pub fn with_raw_fill(mut self, client: UpstreamClient, pacing: raw_fill::RawPacing) -> Self {
        self.raw = Some((Arc::new(client), pacing));
        self
    }

    /// 打开势力战争数据的每日刷新。
    #[must_use]
    pub fn with_faction_warfare(mut self, esi: UpstreamClient, sde: Arc<SdeService>) -> Self {
        self.fw = Some((Arc::new(esi), sde));
        self
    }

    /// 用 EVE Ref 的每日归档回填历史；`days` 为 0 时不回填。
    #[must_use]
    pub fn with_backfill(mut self, client: archive::ArchiveClient, days: u32) -> Self {
        self.backfill = (days > 0).then(|| (Arc::new(client), days));
        self
    }
}

impl Module for KillsModule {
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
                match state.db.status(state.retention_days).await {
                    Ok(status) => serde_json::to_value(status).unwrap_or_default(),
                    Err(error) => serde_json::json!({ "error": error.to_string() }),
                }
            })
        }))
    }

    fn tasks(&self, ctx: &Ctx) -> Vec<BackgroundTask> {
        let check_minute = ctx.config.daily_check_minute;
        let mut tasks = vec![BackgroundTask {
            name: "kills-collector",
            future: Box::pin(collector::run(
                Arc::clone(&self.client),
                Arc::clone(&self.state.db),
                self.pacing,
            )),
        }];
        // 保留期清理：每日调度（启动一次、之后每天在统一的维护时间），不再塞在采集循环里
        let (db, retention_days) = (Arc::clone(&self.state.db), self.state.retention_days);
        tasks.push(BackgroundTask {
            name: "kills-purge",
            future: Box::pin(eve_core::daily::run_forever(
                "kills-purge",
                check_minute,
                eve_core::daily::Retry::NONE,
                move || {
                    let db = Arc::clone(&db);
                    eve_core::daily::boxed(async move {
                        collector::purge(&db, retention_days).await;
                        eve_core::daily::Outcome::Done
                    })
                },
            )),
        });
        if let Some((client, days)) = &self.backfill {
            tasks.push(BackgroundTask {
                name: "kills-backfill",
                future: Box::pin(archive::run(
                    Arc::clone(client),
                    Arc::clone(&self.state.db),
                    *days,
                    check_minute,
                )),
            });
        }
        if let Some((client, pacing)) = &self.zkill {
            tasks.push(BackgroundTask {
                name: "kills-zkb",
                future: Box::pin(zkb::run(
                    Arc::clone(client),
                    Arc::clone(&self.state.db),
                    *pacing,
                )),
            });
        }
        if let Some((client, pacing)) = &self.names {
            tasks.push(BackgroundTask {
                name: "kills-names",
                future: Box::pin(names::run(
                    Arc::clone(client),
                    Arc::clone(&self.state.db),
                    *pacing,
                )),
            });
        }
        if let Some((client, pacing)) = &self.raw {
            tasks.push(BackgroundTask {
                name: "kills-raw",
                future: Box::pin(raw_fill::run(
                    Arc::clone(client),
                    Arc::clone(&self.state.db),
                    *pacing,
                    self.backfill.is_some(),
                )),
            });
        }
        if let Some((_, sde)) = &self.fw {
            tasks.push(BackgroundTask {
                name: "kills-camps",
                future: Box::pin(camps::run(
                    camps::CampFinder::new(Arc::clone(&self.state.db), Arc::clone(sde)),
                    Arc::clone(&self.state.camps),
                )),
            });
            tasks.push(BackgroundTask {
                name: "kills-drops",
                future: Box::pin(drops::run(
                    drops::DropFinder::new(Arc::clone(&self.state.db), Arc::clone(sde)),
                    Arc::clone(&self.state.drops),
                )),
            });
        }
        if let Some((esi, sde)) = &self.fw {
            let (esi, sde) = (Arc::clone(esi), Arc::clone(sde));
            let db = Arc::clone(&self.state.db);
            tasks.push(BackgroundTask {
                name: "kills-fw",
                future: Box::pin(eve_core::daily::run_forever(
                    "kills-fw",
                    check_minute,
                    FW_RETRY,
                    move || {
                        let (esi, sde, db) = (Arc::clone(&esi), Arc::clone(&sde), Arc::clone(&db));
                        eve_core::daily::boxed(async move {
                            let now = std::time::SystemTime::now()
                                .duration_since(std::time::UNIX_EPOCH)
                                .map_or(0, |elapsed| {
                                    i64::try_from(elapsed.as_secs()).unwrap_or(i64::MAX)
                                });
                            if fw::refresh(&esi, &sde, &db, now).await {
                                eve_core::daily::Outcome::Done
                            } else {
                                eve_core::daily::Outcome::Retry(
                                    "faction warfare data unavailable".to_owned(),
                                )
                            }
                        })
                    },
                )),
            });
        }
        tasks
    }
}
