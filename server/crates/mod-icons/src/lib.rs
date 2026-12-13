//! 图标服务：服务端自己下载、生成、保管图标，不依赖 CI 和对象存储。
//!
//! - 冷启动和每天统一的维护时间（`DAILY_CHECK_TIME`，旧名 `ICONS_CHECK_TIME` 仍有效，UTC，默认 11:15，在每日停机维护之后）
//!   比较 CCP 客户端版本，有变化才生成；
//! - 生成用 TurtleTools 的图标生成器（`server/vendor/turtletools`），结果按内容哈希存在运行目录，只增不删；
//! - 接口见 `http`。

pub mod compose;
pub mod generate;
pub mod host;
pub mod http;
pub mod import;
pub mod layout;
pub mod route;
pub mod run;
pub mod spec;
pub mod store;

use std::path::PathBuf;
use std::sync::Arc;

use axum::Router;
use eve_core::{BackgroundTask, Config, Ctx, Module, StatusFn};
use tokio::sync::Mutex;

pub struct IconsModule {
    runner: run::Runner,
    state_http: Arc<http::IconsState>,
    state: Arc<Mutex<run::RunState>>,
}

impl IconsModule {
    pub const ID: &'static str = "icons";

    pub fn new(config: &Config) -> Self {
        let root: PathBuf = config
            .icons_dir
            .clone()
            .unwrap_or_else(|| format!("{}/icons", config.data_dir.trim_end_matches('/')))
            .into();
        let store = store::Store::new(&root);
        let http_state = Arc::new(http::IconsState::new(store.clone()));
        let state = Arc::new(Mutex::new(run::RunState {
            stored_build: run::stored_build(&store),
            ..run::RunState::default()
        }));
        let runner = run::Runner {
            store: store.clone(),
            generator: generate::Generator {
                program: config.icons_generator.clone(),
                user_agent: config.user_agent.clone(),
                work: generate::work_dir(&root),
            },
            client: reqwest::Client::builder()
                .user_agent(config.user_agent.clone())
                .timeout(std::time::Duration::from_secs(30))
                .build()
                .unwrap_or_default(),
            client_info_url: config.icons_client_info_url.clone(),
            check_minute: config.daily_check_minute,
            state: Arc::clone(&state),
            on_imported: {
                let http_state = Arc::clone(&http_state);
                Arc::new(move || http_state.clear())
            },
            min_types: run::DEFAULT_MIN_TYPES,
        };
        Self {
            runner,
            state_http: http_state,
            state,
        }
    }
}

impl Module for IconsModule {
    fn id(&self) -> &'static str {
        Self::ID
    }

    fn routes(&self, _ctx: &Ctx) -> Router {
        http::routes(Arc::clone(&self.state_http))
    }

    fn tasks(&self, _ctx: &Ctx) -> Vec<BackgroundTask> {
        vec![BackgroundTask {
            name: "icons-update",
            future: Box::pin(self.runner.clone().run_forever()),
        }]
    }

    fn status(&self) -> Option<StatusFn> {
        let state = Arc::clone(&self.state);
        Some(Arc::new(move || {
            let state = Arc::clone(&state);
            Box::pin(async move {
                serde_json::to_value(&*state.lock().await).unwrap_or(serde_json::Value::Null)
            })
        }))
    }
}
