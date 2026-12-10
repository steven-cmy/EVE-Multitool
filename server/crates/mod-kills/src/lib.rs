//! 击杀流：R2Z2 采集、SQLite 存储、窗口/实体查询（挂在 `/v1/kills/`）。

pub mod collector;
pub mod db;
pub mod http;
pub mod model;
pub mod time;

use std::sync::Arc;

use axum::Router;
use eve_core::{BackgroundTask, Config, Ctx, Module, StatusFn};

pub use http::KillsApi;

pub struct KillsModule {
    state: Arc<http::KillsState>,
    client: Arc<collector::R2z2Client>,
    pacing: collector::Pacing,
}

impl KillsModule {
    pub const ID: &'static str = "kills";

    pub fn new(config: &Config) -> Self {
        Self::with_parts(
            Arc::new(db::KillsDb::open(&config.data_dir)),
            collector::R2z2Client::new(&config.r2z2_base, &config.user_agent),
            config.kills_retention_days,
            collector::Pacing::default(),
        )
    }

    pub fn with_parts(
        db: Arc<db::KillsDb>,
        client: collector::R2z2Client,
        retention_days: u32,
        pacing: collector::Pacing,
    ) -> Self {
        Self {
            state: Arc::new(http::KillsState { db, retention_days }),
            client: Arc::new(client),
            pacing,
        }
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

    fn tasks(&self, _ctx: &Ctx) -> Vec<BackgroundTask> {
        vec![BackgroundTask {
            name: "kills-collector",
            future: Box::pin(collector::run(
                Arc::clone(&self.client),
                Arc::clone(&self.state.db),
                self.state.retention_days,
                self.pacing,
            )),
        }]
    }
}
