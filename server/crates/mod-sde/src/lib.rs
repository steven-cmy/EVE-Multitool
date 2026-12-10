//! SDE 只读缓存（挂在 `/v1/sde/`）。
//!
//! 前端和构建都不该为同一份静态数据反复去打 CCP：这里按需读取（lazy read-through），
//! 本地没有或过期了才向 sde.evetech.net 取一次并存进 SQLite。
//! 只转发白名单里的表和纯数字 id，不是通用代理；对 CCP 的请求都过共用的 ESI 闸门。

pub mod http;
pub mod service;
pub mod store;
pub mod tables;
pub mod upstream;

use std::sync::Arc;

use axum::Router;
use eve_core::{Config, Ctx, Module, StatusFn};

pub use http::SdeApi;

pub struct SdeModule {
    service: Arc<service::SdeService>,
}

impl SdeModule {
    pub const ID: &'static str = "sde";

    pub fn new(config: &Config) -> Self {
        let upstream =
            upstream::SdeUpstream::new(&config.sde_base, &config.tenant, &config.user_agent)
                .with_gate(eve_core::esi_gate::EsiGate::shared(&config.data_dir));
        Self::with_parts(upstream, store::SdeStore::open(&config.data_dir))
    }

    pub fn with_parts(upstream: upstream::SdeUpstream, store: store::SdeStore) -> Self {
        Self {
            service: service::SdeService::new(upstream, store),
        }
    }

    pub fn with_service(service: Arc<service::SdeService>) -> Self {
        Self { service }
    }

    pub fn service(&self) -> Arc<service::SdeService> {
        Arc::clone(&self.service)
    }
}

impl Module for SdeModule {
    fn id(&self) -> &'static str {
        Self::ID
    }

    fn routes(&self, _ctx: &Ctx) -> Router {
        http::routes(Arc::clone(&self.service))
    }

    fn status(&self) -> Option<StatusFn> {
        let service = Arc::clone(&self.service);
        Some(Arc::new(move || {
            let service = Arc::clone(&service);
            Box::pin(async move {
                let (entries, bytes) = service.store().totals().await.unwrap_or((0, 0));
                let index = service.current();
                serde_json::json!({
                    "release": index.as_ref().map(|i| i.release.clone()),
                    "indexAgeSeconds": index.as_ref().map(|i| i.fetched_at.elapsed().as_secs()),
                    "entries": entries,
                    "bytes": bytes,
                    "counters": service.stats.snapshot(),
                    "esiGate": service.upstream().gate().snapshot(),
                })
            })
        }))
    }
}
