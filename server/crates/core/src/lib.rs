//! 配置、模块接口。各业务模块（market、kills、esi……）只依赖这里，互相不直接依赖。

use std::collections::BTreeSet;
use std::time::Instant;

use axum::Router;

pub mod log;

/// 目前支持的租户。接口里预留 tenant，现阶段只做 Tranquility。
pub const DEFAULT_TENANT: &str = "tranquility";

/// 服务配置，来自环境变量。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Config {
    /// 监听地址，环境变量 `BIND`。
    pub bind: String,
    /// 启用的业务模块，环境变量 `MODULES`（逗号分隔）。`meta` 始终开启，不需要写。
    pub modules: BTreeSet<String>,
    /// 允许跨域的来源，环境变量 `CORS_ORIGINS`（逗号分隔，默认 `*`）。
    pub cors_origins: Vec<String>,
    /// 租户，环境变量 `TENANT`。
    pub tenant: String,
    /// 日志级别，环境变量 `LOG_LEVEL`（error/warn/info/debug/trace，默认 info）；
    /// 设置了 `RUST_LOG` 时以它为准，可以按模块单独调。
    pub log_level: String,
    /// 日志格式，环境变量 `LOG_FORMAT`：`json`（默认，一行一条，方便检索）或 `pretty`（本地调试）。
    pub log_format: log::LogFormat,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            bind: "0.0.0.0:8080".to_owned(),
            modules: BTreeSet::new(),
            cors_origins: vec!["*".to_owned()],
            tenant: DEFAULT_TENANT.to_owned(),
            log_level: "info".to_owned(),
            log_format: log::LogFormat::Json,
        }
    }
}

fn split_list(value: &str) -> Vec<String> {
    value
        .split(',')
        .map(str::trim)
        .filter(|item| !item.is_empty())
        .map(str::to_owned)
        .collect()
}

impl Config {
    /// 从“取变量”的函数构造，方便测试时不碰进程环境。
    pub fn from_lookup(lookup: impl Fn(&str) -> Option<String>) -> Self {
        let mut config = Self::default();
        if let Some(bind) = lookup("BIND").filter(|value| !value.trim().is_empty()) {
            config.bind = bind.trim().to_owned();
        }
        if let Some(modules) = lookup("MODULES") {
            config.modules = split_list(&modules).into_iter().collect();
        }
        if let Some(origins) = lookup("CORS_ORIGINS") {
            let list = split_list(&origins);
            if !list.is_empty() {
                config.cors_origins = list;
            }
        }
        if let Some(tenant) = lookup("TENANT").filter(|value| !value.trim().is_empty()) {
            config.tenant = tenant.trim().to_owned();
        }
        if let Some(level) = lookup("LOG_LEVEL").filter(|value| !value.trim().is_empty()) {
            config.log_level = level.trim().to_ascii_lowercase();
        }
        if let Some(format) = lookup("LOG_FORMAT") {
            config.log_format = log::LogFormat::parse(&format);
        }
        config
    }

    pub fn from_env() -> Self {
        Self::from_lookup(|key| std::env::var(key).ok())
    }
}

/// 模块运行时共享的上下文。
#[derive(Debug, Clone)]
pub struct Ctx {
    pub config: Config,
    pub started_at: Instant,
    /// 构建版本（提交短号等），由构建环境注入。
    pub build: String,
    /// 实际挂载的模块 id，由 api 组装完成后填入，供 `/v1/meta` 展示。
    pub mounted: Vec<String>,
}

/// 业务模块：挂在 `/v1/{id}/` 下。关掉模块只是不挂载，不影响别的模块。
pub trait Module: Send + Sync {
    fn id(&self) -> &'static str;
    fn routes(&self, ctx: &Ctx) -> Router;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lookup(pairs: &'static [(&'static str, &'static str)]) -> impl Fn(&str) -> Option<String> {
        move |key| {
            pairs
                .iter()
                .find(|(name, _)| *name == key)
                .map(|(_, value)| (*value).to_owned())
        }
    }

    #[test]
    fn defaults_when_nothing_is_set() {
        assert_eq!(Config::from_lookup(lookup(&[])), Config::default());
    }

    #[test]
    fn reads_lists_and_trims() {
        let config = Config::from_lookup(lookup(&[
            ("BIND", "127.0.0.1:9000"),
            ("MODULES", " market , kills ,,"),
            ("CORS_ORIGINS", "https://a.example, https://b.example"),
            ("TENANT", "tranquility"),
            ("LOG_LEVEL", " DEBUG "),
            ("LOG_FORMAT", "pretty"),
        ]));
        assert_eq!(config.log_level, "debug");
        assert_eq!(config.log_format, log::LogFormat::Pretty);
        assert_eq!(config.bind, "127.0.0.1:9000");
        assert_eq!(
            config
                .modules
                .iter()
                .map(String::as_str)
                .collect::<Vec<_>>(),
            ["kills", "market"]
        );
        assert_eq!(
            config.cors_origins,
            ["https://a.example", "https://b.example"]
        );
    }

    #[test]
    fn blank_values_fall_back_to_defaults() {
        let config = Config::from_lookup(lookup(&[
            ("BIND", " "),
            ("CORS_ORIGINS", ","),
            ("TENANT", ""),
        ]));
        assert_eq!(config, Config::default());
    }
}
