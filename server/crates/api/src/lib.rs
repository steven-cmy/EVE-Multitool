//! 路由组装、OpenAPI 汇总、CORS。

pub mod admin;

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
use eve_mod_esi::{EsiApi, EsiModule, WarzoneApi, WarzoneModule};
use eve_mod_icons::IconsModule;
use eve_mod_kills::{IntelApi, KillsApi, KillsModule};
use eve_mod_market::{ContractsApi, ContractsModule, LoyaltyApi, MarketApi, MarketModule};
use eve_mod_meta::{MetaApi, MetaModule};
use eve_mod_models::{ModelsApi, ModelsModule};
use eve_mod_relay::{RelayApi, RelayModule};
use eve_mod_sde::{SdeApi, SdeModule};
use eve_mod_share::{ShareApi, ShareModule};
use tower_http::compression::CompressionLayer;
use tower_http::cors::{AllowOrigin, Any, CorsLayer};
use tower_http::timeout::TimeoutLayer;
use tracing::{debug, info, warn};
use utoipa::OpenApi;

/// 目前已实现、可以通过 `MODULES` 开关的业务模块。`meta` 始终开启。
/// 后续阶段在这里登记 market、kills、esi。
pub const OPTIONAL_MODULES: &[&str] = &[
    MarketModule::ID,
    KillsModule::ID,
    EsiModule::ID,
    IconsModule::ID,
    SdeModule::ID,
    RelayModule::ID,
    ShareModule::ID,
    ModelsModule::ID,
];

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
    /// 运维接口的独立路由（配置了 `ADMIN_LISTEN` 且令牌有效时才有）。
    pub admin: Option<Router>,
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
        modules.push(Box::new(ContractsModule::new(&config)));
    }
    if config.modules.contains(KillsModule::ID) {
        let kills = KillsModule::new(&config);
        modules.push(Box::new(kills.intel(&config)));
        modules.push(Box::new(kills));
    }
    if config.modules.contains(IconsModule::ID) {
        modules.push(Box::new(IconsModule::new(&config)));
    }
    if config.modules.contains(SdeModule::ID) {
        modules.push(Box::new(SdeModule::new(&config)));
    }
    if config.modules.contains(RelayModule::ID) {
        modules.push(Box::new(RelayModule::new(&config)));
    }
    if config.modules.contains(ShareModule::ID) {
        modules.push(Box::new(ShareModule::new(&config)));
    }
    if config.modules.contains(ModelsModule::ID) {
        modules.push(Box::new(ModelsModule::new(&config)));
    }
    if config.modules.contains(EsiModule::ID) {
        modules.push(Box::new(EsiModule::new(&config)));
        modules.push(Box::new(WarzoneModule::new(&config)));
    }
    let mut ctx = Ctx {
        config: config.clone(),
        started_at: Instant::now(),
        build,
        version: eve_core::app_version(),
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
    let mut admin_router = None;
    match &config.admin_token {
        Some(token) if token.expose().len() >= admin::MIN_TOKEN_LEN => {
            let statuses = modules
                .iter()
                .filter_map(|module| Some((module.id().to_owned(), module.status()?)))
                .collect();
            let state =
                admin::AdminState::new(token.clone(), eve_core::logbuf::global(), statuses, &ctx);
            let routes = Router::new().nest("/v1/admin", admin::routes(std::sync::Arc::new(state)));
            if config.admin_listen.is_some() {
                // 单独端口：公开路由里不挂，公网上 /v1/admin/* 就是 404
                admin_router = Some(routes.layer(middleware::from_fn(log_requests)));
                info!("admin endpoints enabled on a separate listener");
            } else {
                app = app.merge(routes);
                info!("admin endpoints enabled");
            }
        }
        Some(_) => warn!(
            "ADMIN_TOKEN is shorter than {} characters, admin endpoints disabled",
            admin::MIN_TOKEN_LEN
        ),
        None => {}
    }
    info!(modules = ?ctx.mounted, tenant = %config.tenant, "modules mounted");
    let tasks = modules
        .iter()
        .flat_map(|module| module.tasks(&ctx))
        .collect();
    let router = with_request_timeout(app, REQUEST_TIMEOUT)
        .layer(CompressionLayer::new())
        .layer(cors(&config.cors_origins))
        .layer(middleware::from_fn(allow_any_origin_for_files))
        .layer(middleware::from_fn(log_requests));
    let router = match config.icons_host.as_deref() {
        Some(host) if config.modules.contains(IconsModule::ID) => {
            info!(%host, "icons also served at the root of this host name");
            with_icons_host(router, host.to_owned())
        }
        _ => router,
    };
    Ok(App {
        router,
        admin: admin_router,
        tasks,
    })
}

/// 客户端文件会被 Cloudflare 缓存后给所有网站用，不能带着第一个来源的跨域许可，所以一律放行任何来源。
async fn allow_any_origin_for_files(request: Request, next: Next) -> Response {
    let shared = request.uri().path().starts_with("/v1/models/files/");
    let mut response = next.run(request).await;
    if shared {
        response.headers_mut().insert(
            axum::http::header::ACCESS_CONTROL_ALLOW_ORIGIN,
            HeaderValue::from_static("*"),
        );
    }
    response
}

/// 图标服务的独立主机名：Host 是它的请求按根路径交给图标接口（路径补上 `/v1/icons`），其余照旧。
/// 图标接口的响应一律放行任何来源，不受 `CORS_ORIGINS` 限制（它是公开的图片服务）。
fn with_icons_host(inner: Router, host: String) -> Router {
    use tower::ServiceExt;
    Router::new().fallback(move |request: Request| {
        let inner = inner.clone();
        let host = host.clone();
        async move {
            let request = eve_mod_icons::host::rewrite_for_host(request, &host);
            let icons = eve_mod_icons::host::is_icons_path(request.uri().path());
            let mut response = match inner.oneshot(request).await {
                Ok(response) => response,
                Err(never) => match never {},
            };
            if icons {
                response.headers_mut().insert(
                    axum::http::header::ACCESS_CONTROL_ALLOW_ORIGIN,
                    HeaderValue::from_static("*"),
                );
            }
            response
        }
    })
}

/// 汇总所有模块的 OpenAPI 文档。
pub fn openapi() -> utoipa::openapi::OpenApi {
    let mut doc = utoipa::openapi::OpenApi::default();
    doc.info.title = "EVE Multitool API".to_owned();
    doc.info.version = "1".to_owned();
    doc.merge(MetaApi::openapi());
    doc.merge(MarketApi::openapi());
    doc.merge(LoyaltyApi::openapi());
    doc.merge(ContractsApi::openapi());
    doc.merge(KillsApi::openapi());
    doc.merge(IntelApi::openapi());
    doc.merge(EsiApi::openapi());
    doc.merge(WarzoneApi::openapi());
    doc.merge(SdeApi::openapi());
    doc.merge(RelayApi::openapi());
    doc.merge(ShareApi::openapi());
    doc.merge(ModelsApi::openapi());
    doc.merge(admin::AdminApi::openapi());
    doc
}

/// 仓库里 `contracts/openapi.json` 的标准格式。
pub fn openapi_json() -> String {
    let mut text = serde_json::to_string_pretty(&openapi()).expect("openapi serializes");
    text.push('\n');
    text
}

/// 公开接口的单次请求时限。后端访问上游的客户端超时是 30 秒，市场 ESI 客户端还会退避重试，
/// 所以取 60 秒；时限内没有响应就回 504，不让请求一直挂着。
const REQUEST_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(60);

fn with_request_timeout(router: Router, limit: std::time::Duration) -> Router {
    router.layer(TimeoutLayer::with_status_code(
        axum::http::StatusCode::GATEWAY_TIMEOUT,
        limit,
    ))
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
    async fn a_request_that_outlasts_the_limit_gets_504() {
        let slow = Router::new().route(
            "/slow",
            axum::routing::get(|| async {
                tokio::time::sleep(std::time::Duration::from_secs(5)).await;
                "late"
            }),
        );
        let app = with_request_timeout(slow, std::time::Duration::from_millis(50));
        let (status, _) = get_text(app, "/slow").await;
        assert_eq!(status, 504);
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

    const TOKEN: &str = "0123456789abcdef0123456789abcdef";

    fn admin_app(token: Option<&str>) -> Router {
        let config = Config {
            admin_token: token.map(eve_core::Secret::new),
            ..Config::default()
        };
        build_app(config, "t".into()).unwrap()
    }

    #[tokio::test]
    async fn admin_on_its_own_port_is_absent_from_the_public_router() {
        let config = Config {
            admin_token: Some(eve_core::Secret::new(TOKEN)),
            admin_listen: Some("127.0.0.1:0".to_owned()),
            ..Config::default()
        };
        let app = build(config, "t".into()).unwrap();
        let (status, _) = get_with_token(app.router.clone(), "/v1/admin/status", Some(TOKEN)).await;
        assert_eq!(
            status, 404,
            "the public port never serves admin, even with a valid token"
        );
        assert_eq!(get_text(app.router, "/v1/admin/logs").await.0, 404);
        let admin = app.admin.expect("admin router exists");
        assert_eq!(
            get_with_token(admin.clone(), "/v1/admin/status", None)
                .await
                .0,
            401
        );
        assert_eq!(
            get_with_token(admin, "/v1/admin/status", Some(TOKEN))
                .await
                .0,
            200
        );
    }

    async fn get_with_token(app: Router, path: &str, token: Option<&str>) -> (u16, String) {
        let mut request = Request::builder().uri(path);
        if let Some(token) = token {
            request = request.header("authorization", format!("Bearer {token}"));
        }
        let response = app
            .oneshot(request.body(Body::empty()).unwrap())
            .await
            .unwrap();
        let status = response.status().as_u16();
        let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        (status, String::from_utf8(bytes.to_vec()).unwrap())
    }

    #[tokio::test]
    async fn admin_is_not_mounted_without_a_token() {
        assert_eq!(
            get_with_token(admin_app(None), "/v1/admin/status", None)
                .await
                .0,
            404
        );
    }

    #[tokio::test]
    async fn admin_ignores_a_token_that_is_too_short() {
        assert_eq!(
            get_with_token(admin_app(Some("short")), "/v1/admin/status", Some("short"))
                .await
                .0,
            404
        );
    }

    #[tokio::test]
    async fn admin_requires_the_right_bearer_token() {
        let app = admin_app(Some(TOKEN));
        assert_eq!(
            get_with_token(app.clone(), "/v1/admin/status", None)
                .await
                .0,
            401
        );
        assert_eq!(
            get_with_token(app.clone(), "/v1/admin/status", Some("wrong"))
                .await
                .0,
            401
        );
        // 令牌放在查询串里不算
        assert_eq!(
            get_with_token(
                app.clone(),
                &format!("/v1/admin/status?token={TOKEN}"),
                None
            )
            .await
            .0,
            401
        );
        let (status, body) = get_with_token(app, "/v1/admin/status", Some(TOKEN)).await;
        assert_eq!(status, 200);
        let json: serde_json::Value = serde_json::from_str(&body).unwrap();
        assert_eq!(json["build"], "t");
        assert!(json["logBuffer"]["capacity"].as_u64().unwrap() > 0);
        assert!(!body.contains(TOKEN));
    }

    #[tokio::test]
    async fn admin_logs_are_filterable() {
        eve_core::logbuf::global().push(eve_core::logbuf::LogEntry {
            ts: 1,
            level: "WARN".into(),
            target: "test".into(),
            message: "needle-line".into(),
            fields: serde_json::Map::new(),
        });
        let app = admin_app(Some(TOKEN));
        let (status, body) = get_with_token(
            app,
            "/v1/admin/logs?q=needle-line&level=warn&limit=5",
            Some(TOKEN),
        )
        .await;
        assert_eq!(status, 200);
        let json: serde_json::Value = serde_json::from_str(&body).unwrap();
        assert_eq!(json["entries"][0]["message"], "needle-line");
    }

    #[tokio::test]
    async fn admin_is_rate_limited() {
        let app = admin_app(Some(TOKEN));
        let mut last = 0;
        for _ in 0..70 {
            last = get_with_token(app.clone(), "/v1/admin/status", Some("wrong"))
                .await
                .0;
        }
        assert_eq!(last, 429);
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

    fn icons_app(host: Option<&str>, origins: &[&str]) -> Router {
        let dir = std::env::temp_dir().join(format!("eve-api-icons-host-{}", std::process::id()));
        let mut config = Config {
            icons_host: host.map(str::to_owned),
            icons_dir: Some(dir.to_string_lossy().into_owned()),
            cors_origins: origins.iter().map(|origin| (*origin).to_owned()).collect(),
            ..Config::default()
        };
        config.modules.insert("icons".to_owned());
        build_app(config, "t".into()).unwrap()
    }

    async fn get_with_host(app: Router, path: &str, host: &str) -> axum::response::Response {
        app.oneshot(
            Request::builder()
                .uri(path)
                .header("host", host)
                .header("origin", "https://elsewhere.example")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap()
    }

    #[tokio::test]
    async fn the_icons_host_serves_icons_at_the_root() {
        let app = icons_app(Some("icons.example.com"), &["https://a.example"]);
        // 根路径是接口描述，服务根不带 /v1/icons，任何来源都能用（不受 CORS_ORIGINS 限制）
        let root = get_with_host(app.clone(), "/", "icons.example.com").await;
        assert_eq!(root.status(), 200);
        assert_eq!(root.headers()["access-control-allow-origin"], "*");
        let bytes = axum::body::to_bytes(root.into_body(), usize::MAX)
            .await
            .unwrap();
        let doc: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(doc["openapi"], "3.0.3");
        assert_eq!(doc["servers"][0]["url"], "https://icons.example.com");
        // 主机名大小写和端口不影响；老的根路径地址找不到图时是 404 文本，而不是别的路由
        let missing = get_with_host(app.clone(), "/clean/34_64.png", "Icons.Example.com:443").await;
        assert_eq!(missing.status(), 404);
        assert_eq!(missing.headers()["access-control-allow-origin"], "*");
        let badges = get_with_host(app.clone(), "/badges.json", "icons.example.com").await;
        assert_eq!(badges.status(), 200);
        // 图标主机上只有图标：别的接口不暴露
        assert_eq!(
            get_with_host(app.clone(), "/v1/meta", "icons.example.com")
                .await
                .status(),
            404
        );
        assert_eq!(
            get_with_host(app.clone(), "/healthz", "icons.example.com")
                .await
                .status(),
            404
        );
    }

    #[tokio::test]
    async fn other_hosts_keep_the_prefixed_path_and_their_cors_rules() {
        let app = icons_app(Some("icons.example.com"), &["https://a.example"]);
        let prefixed = get_with_host(app.clone(), "/v1/icons", "api.example.com").await;
        assert_eq!(prefixed.status(), 200);
        // 老路径在别的主机上仍然可用，而且图标响应放行任何来源
        assert_eq!(prefixed.headers()["access-control-allow-origin"], "*");
        let bytes = axum::body::to_bytes(prefixed.into_body(), usize::MAX)
            .await
            .unwrap();
        let doc: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(doc["servers"][0]["url"], "https://api.example.com/v1/icons");
        // 根路径在别的主机上不是图标
        assert_eq!(
            get_with_host(app.clone(), "/34_64.png", "api.example.com")
                .await
                .status(),
            404
        );
        // 其他接口仍按 CORS_ORIGINS：没列出的来源不放行
        let meta = get_with_host(app.clone(), "/v1/meta", "api.example.com").await;
        assert_eq!(meta.status(), 200);
        assert!(meta.headers().get("access-control-allow-origin").is_none());
        // 没有 Host 头的请求（比如内部探测）照常
        let bare = app
            .oneshot(
                Request::builder()
                    .uri("/healthz")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(bare.status(), 200);
    }

    #[tokio::test]
    async fn without_an_icons_host_the_root_is_not_rewritten() {
        let app = icons_app(None, &["*"]);
        assert_eq!(
            get_with_host(app.clone(), "/", "icons.example.com")
                .await
                .status(),
            404
        );
        assert_eq!(
            get_with_host(app, "/v1/icons", "icons.example.com")
                .await
                .status(),
            200
        );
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
