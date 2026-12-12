use eve_core::{
    log::{filter_directives, LogFormat},
    Config,
};
use tracing::{error, info};
use tracing_subscriber::EnvFilter;

fn init_logging(config: &Config) {
    // RUST_LOG 优先（可以按模块调，例如 `info,request=debug`）；没设就用 LOG_LEVEL
    let directives =
        filter_directives(std::env::var("RUST_LOG").ok().as_deref(), &config.log_level);
    let filter = EnvFilter::try_new(directives).unwrap_or_else(|_| EnvFilter::new("info"));
    use tracing_subscriber::layer::SubscriberExt;
    use tracing_subscriber::util::SubscriberInitExt;
    // 过滤器放在最外层：缓冲里只会有已经决定要输出的日志
    let buffer = eve_core::logbuf::BufferLayer::new(eve_core::logbuf::global());
    let registry = tracing_subscriber::registry().with(buffer);
    match config.log_format {
        LogFormat::Json => registry
            .with(
                tracing_subscriber::fmt::layer()
                    .json()
                    .flatten_event(true)
                    .with_current_span(false)
                    .with_target(true),
            )
            .with(filter)
            .init(),
        LogFormat::Pretty => registry
            .with(tracing_subscriber::fmt::layer().with_target(true))
            .with(filter)
            .init(),
    }
}

/// 容器健康检查：请求本机 /healthz，200 退出码 0，否则 1。不依赖 shell 或 curl。
fn healthcheck() -> bool {
    use std::io::{Read, Write};
    use std::net::{SocketAddr, TcpStream};
    use std::time::Duration;

    let port = std::env::var("BIND")
        .ok()
        .and_then(|bind| {
            bind.rsplit(':')
                .next()
                .and_then(|port| port.parse::<u16>().ok())
        })
        .unwrap_or(8080);
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&address, Duration::from_secs(3)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    if stream
        .write_all(b"GET /healthz HTTP/1.0\r\nHost: localhost\r\n\r\n")
        .is_err()
    {
        return false;
    }
    let mut head = [0_u8; 32];
    let read = stream.read(&mut head).unwrap_or(0);
    String::from_utf8_lossy(&head[..read])
        .split_whitespace()
        .nth(1)
        == Some("200")
}

#[tokio::main]
async fn main() {
    if std::env::args().any(|arg| arg == "--print-openapi") {
        print!("{}", eve_api::openapi_json());
        return;
    }

    if std::env::args().any(|arg| arg == "--healthcheck") {
        std::process::exit(i32::from(!healthcheck()));
    }

    let config = Config::from_env();
    init_logging(&config);

    let build = std::env::var("BUILD_ID").unwrap_or_else(|_| "dev".to_owned());
    let bind = config.bind.clone();
    let admin_listen = config.admin_listen.clone();
    info!(
        version = %eve_core::app_version(),
        %build,
        %bind,
        tenant = %config.tenant,
        modules = ?config.modules,
        log_level = %config.log_level,
        log_format = ?config.log_format,
        cors_origins = ?config.cors_origins,
        "starting"
    );

    let app = match eve_api::build(config, build) {
        Ok(app) => app,
        Err(error) => {
            error!(%error, "invalid configuration");
            std::process::exit(2);
        }
    };

    for task in app.tasks {
        info!(task = task.name, "starting background task");
        tokio::spawn(task.future);
    }
    let router = app.router;
    if let (Some(admin), Some(listen)) = (app.admin, admin_listen) {
        match tokio::net::TcpListener::bind(&listen).await {
            Ok(listener) => {
                info!(bind = %listen, "admin listening");
                tokio::spawn(async move {
                    if let Err(error) = axum::serve(listener, admin).await {
                        error!(%error, "admin server error");
                    }
                });
            }
            Err(error) => {
                error!(%error, bind = %listen, "cannot listen for admin");
                std::process::exit(1);
            }
        }
    }

    let listener = match tokio::net::TcpListener::bind(&bind).await {
        Ok(listener) => listener,
        Err(error) => {
            error!(%error, %bind, "cannot listen");
            std::process::exit(1);
        }
    };
    info!(%bind, "listening");
    let shutdown = async {
        let ctrl_c = async {
            let _ = tokio::signal::ctrl_c().await;
        };
        // docker stop 发的是 SIGTERM
        #[cfg(unix)]
        let terminate = async {
            match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
                Ok(mut signal) => {
                    signal.recv().await;
                }
                Err(error) => {
                    error!(%error, "cannot listen for SIGTERM");
                    std::future::pending::<()>().await;
                }
            }
        };
        #[cfg(not(unix))]
        let terminate = std::future::pending::<()>();
        tokio::select! {
            () = ctrl_c => {}
            () = terminate => {}
        }
        info!("shutdown signal received");
    };
    if let Err(error) = axum::serve(listener, router)
        .with_graceful_shutdown(shutdown)
        .await
    {
        error!(%error, "server error");
        std::process::exit(1);
    }
    info!("stopped");
}
