//! 3D 预览要的客户端文件（挂在 `/v1/models/`）。
//!
//! 浏览器读不了 CCP 的资源服务器（请求带 `priority` 头时回应里没有跨域许可），所以由这里转发原始文件：
//! 按目录给出文件清单，按清单里的路径给出文件。只转发预览用得到的目录和文件类型，不是通用代理；
//! 看过的文件存在数据目录的 `models/`，超过上限先删最久没用的。
//! `MODULES` 里去掉 `models`，接口就不存在，前端也不再显示 3D 预览。

pub mod files;
pub mod http;
pub mod index;
pub mod service;
pub mod shrink;
pub mod upstream;

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use eve_core::daily::{self, Outcome, Retry};
use eve_core::{BackgroundTask, Config, Ctx, Module, StatusFn};

pub use http::ModelsApi;

/// 查不到游戏版本、下载不了清单时的重试。
const REFRESH_RETRY: Retry = Retry {
    wait: Duration::from_secs(600),
    max: 6,
};

pub struct ModelsModule {
    service: Arc<service::ModelsService>,
    check_minute: u32,
}

impl ModelsModule {
    pub const ID: &'static str = "models";

    pub fn new(config: &Config) -> Self {
        let root = Path::new(&config.data_dir).join("models");
        Self {
            service: Arc::new(service::ModelsService::new(
                upstream::Upstream::new(
                    &config.icons_client_info_url,
                    &config.client_binaries_base,
                    &config.client_resources_base,
                    &config.user_agent,
                ),
                &root,
                u64::from(config.models_max_mb) * 1024 * 1024,
            )),
            check_minute: config.daily_check_minute,
        }
    }

    pub fn service(&self) -> Arc<service::ModelsService> {
        Arc::clone(&self.service)
    }
}

impl Module for ModelsModule {
    fn id(&self) -> &'static str {
        Self::ID
    }

    fn routes(&self, _ctx: &Ctx) -> Router {
        http::routes(Arc::clone(&self.service))
    }

    fn tasks(&self, _ctx: &Ctx) -> Vec<BackgroundTask> {
        let service = Arc::clone(&self.service);
        let minute = self.check_minute;
        vec![BackgroundTask {
            name: "models-index",
            future: Box::pin(daily::run_forever(
                "models-index",
                minute,
                REFRESH_RETRY,
                move || {
                    let service = Arc::clone(&service);
                    daily::boxed(async move {
                        match service.refresh().await {
                            Ok(()) => Outcome::Done,
                            Err(error) => Outcome::Retry(error),
                        }
                    })
                },
            )),
        }]
    }

    fn status(&self) -> Option<StatusFn> {
        let service = Arc::clone(&self.service);
        Some(Arc::new(move || {
            let service = Arc::clone(&service);
            Box::pin(async move { service.status() })
        }))
    }
}
