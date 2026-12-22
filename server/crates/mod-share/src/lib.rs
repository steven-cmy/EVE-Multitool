//! 分享快照（挂在 `/v1/share/`）。
//!
//! 前端把某个工具的结果（目前是估价）存成一份快照，拿回一个随机 id，用 `?share=<id>` 分享给别人。
//! 不要求登录，靠这几条防滥用：只接受白名单里的类型、单份大小上限、每 IP 每小时保存次数上限、
//! 存储总量上限（超出按“最久没被打开”的先删）；可选的保存天数由 `SHARE_TTL_DAYS` 控制，默认不过期。

pub mod http;
pub mod store;

use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use eve_core::{BackgroundTask, Config, Ctx, Module, StatusFn};

pub use http::ShareApi;

/// 清理过期快照的间隔。
const SWEEP_EVERY: Duration = Duration::from_secs(3600);

pub struct ShareModule {
    state: Arc<http::ShareState>,
}

impl ShareModule {
    pub const ID: &'static str = "share";

    pub fn new(config: &Config) -> Self {
        Self::with_store(
            store::ShareStore::open(&config.data_dir, config.share_max_mb, config.share_ttl_days),
            config.share_per_ip_per_hour as usize,
        )
    }

    pub fn with_store(store: store::ShareStore, per_ip_per_hour: usize) -> Self {
        Self {
            state: Arc::new(http::ShareState {
                store,
                limiter: http::Limiter::new(per_ip_per_hour),
            }),
        }
    }
}

impl Module for ShareModule {
    fn id(&self) -> &'static str {
        Self::ID
    }

    fn routes(&self, _ctx: &Ctx) -> Router {
        http::routes(Arc::clone(&self.state))
    }

    fn tasks(&self, _ctx: &Ctx) -> Vec<BackgroundTask> {
        let state = Arc::clone(&self.state);
        // 没配置保存天数就没有可清的：不启动任务
        if state.store.ttl_seconds().is_none() {
            return Vec::new();
        }
        vec![BackgroundTask {
            name: "share-sweeper",
            future: Box::pin(async move {
                loop {
                    match state.store.sweep(store::now_s()).await {
                        Ok(0) => {}
                        Ok(removed) => {
                            tracing::info!(target: "share", removed, "expired snapshots removed");
                        }
                        Err(failure) => {
                            tracing::warn!(target: "share", %failure, "sweep failed");
                        }
                    }
                    tokio::time::sleep(SWEEP_EVERY).await;
                }
            }),
        }]
    }

    fn status(&self) -> Option<StatusFn> {
        let state = Arc::clone(&self.state);
        Some(Arc::new(move || {
            let state = Arc::clone(&state);
            Box::pin(async move {
                let totals = state.store.totals().await.unwrap_or_default();
                serde_json::json!({
                    "snapshots": totals.snapshots,
                    "bytes": totals.bytes,
                    "ttlSeconds": state.store.ttl_seconds(),
                })
            })
        }))
    }
}
