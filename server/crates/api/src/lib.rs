//! 路由组装、OpenAPI 汇总、CORS。

use std::time::Instant;

use std::time::Instant as Clock;

use axum::{
    extract::Request,
    http::HeaderValue,
    middleware::{self, Next},
    response::Response,
    routing::get,
    Router,
};
use eve_core::{BackgroundTask, Config, Ctx, Module};
use eve_mod_kills::{KillsApi, KillsModule};
use eve_mod_market::{MarketApi, MarketModule};
use eve_mod_meta::{MetaApi, MetaModule};
use tower_http::compression::CompressionLayer;
use tower_http::cors::{AllowOrigin, Any, CorsLayer};
use tracing::{debug, info, warn};
use utoipa::OpenApi;

/// 目前已实现、可以通过 `MODULES` 开关的业务模块。`meta` 始终开启。
/// 后续阶段在这里登记 market、kills、esi。
pub const OPTIONAL_MODULES: &[&str] = &[MarketModule::ID, KillsModule::ID];

#[derive(Debug, PartialEq, Eq)]
pub struct UnknownModules(pub Vec<String>);

impl std::fmt::Display for UnknownModules {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "unknown modules in MODULES: {} (available: {})",
            self.0.join(", "),
            if OPTIONAL_MODULES.is_empty() {
                "none yet".to_owned()
            } else {
                OPTIONAL_MODULES.join(", ")
            }
        )
    }
}

impl std::error::Error for UnknownModules {}

async fn healthz() -> &'static str {
    "ok"
}

fn cors(origins: &[String]) -> CorsLayer {
    let layer = CorsLayer::new().allow_methods(Any).allow_headers(Any);
    if origins.iter().any(|origin| origin == "*") {
        return layer.allow_origin(Any);
    }
    let values: Vec<HeaderValue> = origins
        .iter()
        .filter_map(|origin| origin.parse().ok())
        .collect();
    layer.allow_origin(AllowOrigin::list(values))
}

/// 请求日志：方法、路径、状态码、耗时。不记查询串和请求头，避免把令牌写进日志；
/// 健康检查每 30 秒一次，只在 debug 级别记。
async fn log_requests(request: Request, next: Next) -> Response {
    let method = request.method().clone();
    let path = request.uri().path().to_owned();
    let started = Clock::now();
    let response = next.run(request).await;
    let status = response.status().as_u16();
    let latency_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
    if path == "/healthz" {
        debug!(target: "request", %method, %path, status, latency_ms, "request");
    } else if status >= 500 {
        warn!(target: "request", %method, %path, status, latency_ms, "request failed");
    } else {
        info!(target: "request", %method, %path, status, latency_ms, "request");
    }
    response
}

/// 组装好的服务：路由和后台任务（由 main 在运行时里启动）。
pub struct App {
    pub router: Router,
    pub tasks: Vec<BackgroundTask>,
}

/// 只要路由（测试用）。
pub fn build_app(config: Config, build_id: String) -> Result<Router, UnknownModules> {
    build(config, build_id).map(|app| app.router)
}

/// 按配置组装整个服务。配置里写了不存在的模块就报错，避免拼写错误被悄悄忽略。
pub fn build(config: Config, build: String) -> Result<App, UnknownModules> {
    let unknown: Vec<String> = config
        .modules
        .iter()
        .filter(|id| !OPTIONAL_MODULES.contains(&id.as_str()))
        .cloned()
        .collect();
    if !unknown.is_empty() {
        return Err(UnknownModules(unknown));
    }

    let mut modules: Vec<Box<dyn Module>> = vec![Box::new(MetaModule)];
    if config.modules.contains(MarketModule::ID) {
        modules.push(Box::new(MarketModule::new(&config)));
    }
    if config.modules.contains(KillsModule::ID) {
        modules.push(Box::new(KillsModule::new(&config)));
    }
    let mut ctx = Ctx {
        config: config.clone(),
        started_at: Instant::now(),
        build,
        version: std::env::var("APP_VERSION")
            .ok()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| env!("CARGO_PKG_VERSION").to_owned()),
        mounted: modules
            .iter()
            .map(|module| module.id().to_owned())
            .collect(),
    };
    ctx.mounted.sort();

    let mut app = Router::new().route("/healthz", get(healthz));
    for module in &modules {
        app = app.nest(&format!("/v1/{}", module.id()), module.routes(&ctx));
    }
    info!(modules = ?ctx.mounted, tenant = %config.tenant, "modules mounted");
    let tasks = modules
        .iter()
        .flat_map(|module| module.tasks(&ctx))
        .collect();
    let router = app
        .layer(CompressionLayer::new())
        .layer(cors(&config.cors_origins))
        .layer(middleware::from_fn(log_requests));
    Ok(App { router, tasks })
}

/// 汇总所有模块的 OpenAPI 文档。
pub fn openapi() -> utoipa::openapi::OpenApi {
    let mut doc = utoipa::openapi::OpenApi::default();
    doc.info.title = "EVE Multitool API".to_owned();
    doc.info.version = "1".to_owned();
    doc.merge(MetaApi::openapi());
    doc.merge(MarketApi::openapi());
    doc.merge(KillsApi::openapi());
    doc
}

/// 仓库里 `contracts/openapi.json` 的标准格式。
pub fn openapi_json() -> String {
    let mut text = serde_json::to_string_pretty(&openapi()).expect("openapi serializes");
    text.push('\n');
    text
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, http::Request};
    use tower::ServiceExt;

    async fn get_text(app: Router, path: &str) -> (u16, String) {
        let response = app
            .oneshot(Request::builder().uri(path).body(Body::empty()).unwrap())
            .await
            .unwrap();
        let status = response.status().as_u16();
        let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        (status, String::from_utf8(bytes.to_vec()).unwrap())
    }

    #[tokio::test]
    async fn healthz_is_ok() {
        let app = build_app(Config::default(), "test".into()).unwrap();
        assert_eq!(get_text(app, "/healthz").await, (200, "ok".to_owned()));
    }

    #[tokio::test]
    async fn meta_reports_build_tenant_and_modules() {
        let app = build_app(Config::default(), "abc1234".into()).unwrap();
        let (status, body) = get_text(app, "/v1/meta").await;
        assert_eq!(status, 200);
        let json: serde_json::Value = serde_json::from_str(&body).unwrap();
        assert_eq!(json["build"], "abc1234");
        assert_eq!(json["tenant"], "tranquility");
        assert_eq!(json["api"], "v1");
        assert_eq!(json["modules"][0]["id"], "meta");
    }

    #[tokio::test]
    async fn unknown_route_is_404() {
        let app = build_app(Config::default(), "t".into()).unwrap();
        assert_eq!(get_text(app, "/v1/market/snapshot").await.0, 404);
    }

    #[test]
    fn unknown_module_in_config_is_rejected() {
        let mut config = Config::default();
        config.modules.insert("marketz".to_owned());
        assert_eq!(
            build_app(config, "t".into()).unwrap_err(),
            UnknownModules(vec!["marketz".to_owned()])
        );
    }

    #[tokio::test]
    async fn cors_allows_any_origin_by_default() {
        let app = build_app(Config::default(), "t".into()).unwrap();
        let response = app
            .oneshot(
                Request::builder()
                    .uri("/v1/meta")
                    .header("origin", "https://example.org")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.headers()["access-control-allow-origin"], "*");
    }

    /// 契约漂移检查：改了接口必须重新导出 `contracts/openapi.json`
    /// （`cargo run -p eve-server -- --print-openapi > ../contracts/openapi.json`）。
    #[test]
    fn contract_file_matches_code() {
        let path = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../../contracts/openapi.json"
        );
        let on_disk = std::fs::read_to_string(path).expect("contracts/openapi.json exists");
        assert_eq!(
            on_disk.replace("\r\n", "\n"),
            openapi_json(),
            "contracts/openapi.json is stale"
        );
    }
}
