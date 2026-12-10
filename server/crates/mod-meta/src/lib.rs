//! `/v1/meta`：服务版本、租户和模块状态。前端用它探测后端是否可用。

use std::sync::Arc;

use axum::{extract::State, routing::get, Json, Router};
use eve_core::{Ctx, Module};
use serde::Serialize;
use utoipa::{OpenApi, ToSchema};

#[derive(Debug, Serialize, ToSchema)]
pub struct ModuleStatus {
    /// 模块 id，对应路径前缀 `/v1/{id}/`
    pub id: String,
    pub enabled: bool,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct Meta {
    /// 服务名
    pub name: String,
    /// 接口版本（路径前缀）
    pub api: String,
    /// 服务版本
    pub version: String,
    /// 构建标识（提交短号），未注入时为 `dev`
    pub build: String,
    /// 租户（服务器）
    pub tenant: String,
    /// 已挂载的模块
    pub modules: Vec<ModuleStatus>,
    /// 进程已运行的秒数
    pub uptime_seconds: u64,
}

#[utoipa::path(
    get,
    path = "/v1/meta",
    responses((status = 200, description = "服务信息", body = Meta))
)]
async fn meta(State(ctx): State<Arc<Ctx>>) -> Json<Meta> {
    Json(Meta {
        name: "eve-multitool".to_owned(),
        api: "v1".to_owned(),
        version: env!("CARGO_PKG_VERSION").to_owned(),
        build: ctx.build.clone(),
        tenant: ctx.config.tenant.clone(),
        modules: ctx
            .mounted
            .iter()
            .map(|id| ModuleStatus {
                id: id.clone(),
                enabled: true,
            })
            .collect(),
        uptime_seconds: ctx.started_at.elapsed().as_secs(),
    })
}

#[derive(OpenApi)]
#[openapi(paths(meta), components(schemas(Meta, ModuleStatus)))]
pub struct MetaApi;

pub struct MetaModule;

impl Module for MetaModule {
    fn id(&self) -> &'static str {
        "meta"
    }

    fn routes(&self, ctx: &Ctx) -> Router {
        Router::new()
            .route("/", get(meta))
            .with_state(Arc::new(ctx.clone()))
    }
}
