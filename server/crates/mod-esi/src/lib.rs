//! 公共 ESI 缓存（挂在 `/v1/esi/`）。
//!
//! 只代理**匿名公共**、而且很多用户都会重复取的几条路由，不是通用代理：
//! - `GET /v1/esi/industry/systems`：各星系成本指数（ESI 的 industry 组限流很严，150 次/15 分钟）；
//! - `POST /v1/esi/universe/names`：批量把 id 解析成名称。
//!
//! 另外带一个 `warzone` 模块：海盗入侵（insurgency.rs）和势力战争的优势值（advantage.rs），数据都来自官网；还有自己攒的历史（history.rs）。
//!
//! 严格按上游的 `Expires` 缓存；上游暂时出错时用过期不超过 24 小时的旧数据。

pub mod advantage;
pub mod client;
pub mod history;
pub mod http;
pub mod insurgency;
pub mod names;
pub mod website;

use std::sync::Arc;

use axum::Router;
use eve_core::{Config, Ctx, Module, StatusFn};

pub use http::EsiApi;
pub use insurgency::{WarzoneApi, WarzoneModule};

pub struct EsiModule {
    state: Arc<http::EsiState>,
}

impl EsiModule {
    pub const ID: &'static str = "esi";

    pub fn new(config: &Config) -> Self {
        Self::with_client(
            client::UpstreamClient::new(
                &config.esi_base,
                &config.esi_compat_date,
                &config.user_agent,
            )
            .with_gate(eve_core::esi_gate::EsiGate::shared(&config.data_dir)),
        )
    }

    pub fn with_client(client: client::UpstreamClient) -> Self {
        Self {
            state: Arc::new(http::EsiState::new(client)),
        }
    }
}

impl Module for EsiModule {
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
            Box::pin(async move { state.status().await })
        }))
    }
}
