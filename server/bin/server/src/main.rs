use eve_core::Config;

#[tokio::main]
async fn main() {
    if std::env::args().any(|arg| arg == "--print-openapi") {
        print!("{}", eve_api::openapi_json());
        return;
    }

    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()),
        )
        .init();

    let config = Config::from_env();
    let build = std::env::var("BUILD_ID").unwrap_or_else(|_| "dev".to_owned());
    let bind = config.bind.clone();
    let app = match eve_api::build_app(config, build) {
        Ok(app) => app,
        Err(error) => {
            eprintln!("{error}");
            std::process::exit(2);
        }
    };

    let listener = match tokio::net::TcpListener::bind(&bind).await {
        Ok(listener) => listener,
        Err(error) => {
            eprintln!("cannot listen on {bind}: {error}");
            std::process::exit(1);
        }
    };
    tracing::info!("listening on {bind}");
    let shutdown = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    if let Err(error) = axum::serve(listener, app)
        .with_graceful_shutdown(shutdown)
        .await
    {
        eprintln!("server error: {error}");
        std::process::exit(1);
    }
}
