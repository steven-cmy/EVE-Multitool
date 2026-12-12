//! 实时房间转发：队员的浏览器/小程序上传每秒聚合桶，服务器按房间合并成汇总，只把汇总（且只发变化量）广播给观看端。
//!
//! - 创建房间 `POST /v1/relay/rooms` → 8 位房间码 + 房主令牌；加入只凭房间码，不要求登录；
//! - 房主令牌只用于踢人（`POST /rooms/{code}/kick`）和关房（`POST /rooms/{code}/close`）；
//! - 上传与观看都走 `GET /v1/relay/rooms/{code}/ws`（上传先发 `hello`，观看发 `sub`）；
//! - 只在内存里：无落库；空闲 30 分钟、最长 6 小时自动关闭；有每连接限速、每 IP 连接数与建房次数上限。

pub mod protocol;
pub mod room;
pub mod service;

pub use service::RelayApi;

use std::sync::Arc;

use axum::Router;
use eve_core::{BackgroundTask, Config, Ctx, Module, StatusFn};

pub struct RelayModule {
    hub: Arc<service::Hub>,
}

impl RelayModule {
    pub const ID: &'static str = "relay";

    pub fn new(_config: &Config) -> Self {
        Self {
            hub: Arc::new(service::Hub::from_env()),
        }
    }
}

impl Module for RelayModule {
    fn id(&self) -> &'static str {
        Self::ID
    }

    fn routes(&self, _ctx: &Ctx) -> Router {
        service::routes(Arc::clone(&self.hub))
    }

    fn tasks(&self, _ctx: &Ctx) -> Vec<BackgroundTask> {
        let hub = Arc::clone(&self.hub);
        vec![BackgroundTask {
            name: "relay-sweeper",
            future: Box::pin(async move { hub.sweep_loop().await }),
        }]
    }

    fn status(&self) -> Option<StatusFn> {
        let hub = Arc::clone(&self.hub);
        Some(Arc::new(move || {
            let hub = Arc::clone(&hub);
            Box::pin(async move { hub.status() })
        }))
    }
}
