//! 配置、模块接口。各业务模块（market、kills、esi……）只依赖这里，互相不直接依赖。

use std::collections::BTreeSet;
use std::future::Future;
use std::pin::Pin;
use std::time::Instant;

use axum::Router;

pub mod daily;
pub mod esi_gate;
pub mod log;
pub mod logbuf;
pub mod net;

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
    /// ESI 地址，环境变量 `ESI_BASE`（默认官方地址；测试时指向假服务器）。
    pub esi_base: String,
    /// ESI 兼容日期，环境变量 `ESI_COMPAT_DATE`。
    pub esi_compat_date: String,
    /// 访问外部服务时用的 User-Agent，环境变量 `USER_AGENT`；ESI 和 zKill 都要求描述性的 UA。
    pub user_agent: String,
    /// 要镜像的星域，环境变量 `MARKET_REGIONS`（逗号分隔的星域 id）。
    pub market_regions: Vec<u32>,
    /// 刷新最勤的星域（按 ESI 的 Expires 约 5 分钟一次），环境变量 `MARKET_FAST_REGIONS`；
    /// 其余星域按 `MARKET_SLOW_INTERVAL_S` 的间隔刷新，避免用光 ESI 的市场限速。
    pub market_fast_regions: Vec<u32>,
    /// 非重点星域的最短刷新间隔（秒），环境变量 `MARKET_SLOW_INTERVAL_S`，默认 900。
    pub market_slow_interval_s: u64,
    /// SDE over HTTP 地址，环境变量 `SDE_BASE`（默认官方地址；测试时指向假服务器）。
    pub sde_base: String,
    /// 数据目录（SQLite 等），环境变量 `DATA_DIR`，默认 `/data`。
    pub data_dir: String,
    /// R2Z2 地址，环境变量 `R2Z2_BASE`。
    pub r2z2_base: String,
    /// zKillboard 查询接口地址，环境变量 `ZKILL_BASE`（只用来懒加载单封击杀的 zkb 附加信息；测试时指向假服务器）。
    pub zkill_base: String,
    /// EveWho 公开接口地址，环境变量 `EVEWHO_BASE`（军团最近加入/离开；测试时指向假服务器）。
    pub evewho_base: String,
    /// 击杀热库保留天数，环境变量 `KILLS_RETENTION_DAYS`，默认 90。
    pub kills_retention_days: u32,
    /// 用 EVE Ref 的每日归档回填多少天的历史击杀，环境变量 `KILLS_BACKFILL_DAYS`，0 关闭，默认 30。
    pub kills_backfill_days: u32,
    /// EVE Ref 数据站，环境变量 `EVEREF_BASE`。
    pub everef_base: String,
    /// 图标目录，环境变量 `ICONS_DIR`，默认 `<DATA_DIR>/icons`。
    pub icons_dir: Option<String>,
    /// 图标生成器程序，环境变量 `ICONS_GENERATOR`，默认在 PATH 里找 `eveicongenerator`。
    pub icons_generator: String,
    /// 图标服务的独立主机名：请求的 Host 等于它时，图标接口按根路径提供（不带 `/v1/icons`），
    /// 根路径返回接口描述。环境变量 `ICONS_HOST`（`none` 关闭）优先，其次是 `APP_BASE_DOMAIN` 拼出的 `icons.<域名>`；
    /// 都没有或不是合法域名时为 `None`（非法值会被忽略并在日志里只提示变量名）。
    pub icons_host: Option<String>,
    /// 每日维护任务（图标检查、击杀记录清理、EVE Ref 回填）的统一时间（UTC，距 0 点的分钟数），
    /// 环境变量 `DAILY_CHECK_TIME`（`HH:MM`），默认 11:15（EVE 每日停机之后）。
    /// 旧名 `ICONS_CHECK_TIME` 仍然有效（`DAILY_CHECK_TIME` 没设或无效时才用它）。启动时每个任务也会先跑一次。
    pub daily_check_minute: u32,
    /// CCP 客户端版本信息地址，环境变量 `ICONS_CLIENT_INFO_URL`。
    pub icons_client_info_url: String,
    /// 运维接口令牌，环境变量 `ADMIN_TOKEN`；没设置（或太短）时不挂载运维接口。
    pub admin_token: Option<Secret>,
    /// 运维接口单独监听的地址，环境变量 `ADMIN_LISTEN`（例如 `0.0.0.0:8081`）。
    /// 设置后运维接口只在这个端口上提供，公开端口上一律 404；不设置则挂在公开端口上（本地开发用）。
    pub admin_listen: Option<String>,
    /// 分享快照的保存时间（天），环境变量 `SHARE_TTL_DAYS`；不设置（默认）就不按时间过期，
    /// 只在存储超过 `SHARE_MAX_MB` 时按“最久没被打开”的先删（LRU）。
    pub share_ttl_days: Option<u32>,
    /// 分享快照存储总量上限（MB），环境变量 `SHARE_MAX_MB`，默认 256；超出时按 LRU 清除。
    pub share_max_mb: u32,
    /// 同一客户端 IP 每小时最多创建多少个分享快照，环境变量 `SHARE_PER_IP_PER_HOUR`，默认 20。
    pub share_per_ip_per_hour: u32,
    /// CCP 放客户端清单的服务器，环境变量 `CLIENT_BINARIES_BASE`（默认官方地址；测试时指向假服务器）。
    pub client_binaries_base: String,
    /// CCP 的资源服务器，环境变量 `CLIENT_RESOURCES_BASE`（同上）。
    pub client_resources_base: String,
    /// 3D 预览的客户端文件在本机最多存多少（MB），环境变量 `MODELS_MAX_MB`，默认 5120；超出先删最久没用的。
    pub models_max_mb: u32,
}

/// 后台任务（采集、刷新）。由 main 在运行时里启动。
pub struct BackgroundTask {
    pub name: &'static str,
    pub future: Pin<Box<dyn Future<Output = ()> + Send>>,
}

/// 不会被打印出来的字符串（令牌等）：Debug 和 Display 都只显示占位符。
#[derive(Clone, PartialEq, Eq, Default)]
pub struct Secret(String);

impl Secret {
    pub fn new(value: impl Into<String>) -> Self {
        Self(value.into())
    }

    pub fn expose(&self) -> &str {
        &self.0
    }
}

impl std::fmt::Debug for Secret {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Secret(***)")
    }
}

/// 模块的运行状态，由运维接口汇总。
pub type StatusFuture = Pin<Box<dyn Future<Output = serde_json::Value> + Send>>;
pub type StatusFn = std::sync::Arc<dyn Fn() -> StatusFuture + Send + Sync>;

/// 默认镜像的星域：The Forge、Domain、Sinq Laison、Heimatar、Metropolis。
pub const DEFAULT_MARKET_REGIONS: [u32; 5] =
    [10_000_002, 10_000_043, 10_000_032, 10_000_030, 10_000_042];

impl Default for Config {
    fn default() -> Self {
        Self {
            bind: "0.0.0.0:8080".to_owned(),
            modules: BTreeSet::new(),
            cors_origins: vec!["*".to_owned()],
            tenant: DEFAULT_TENANT.to_owned(),
            log_level: "info".to_owned(),
            log_format: log::LogFormat::Json,
            esi_base: "https://esi.evetech.net/latest".to_owned(),
            esi_compat_date: "2026-11-19".to_owned(),
            user_agent: "eve-multitool-backend (+https://github.com/steven-cmy/EVE-Multitool)"
                .to_owned(),
            market_regions: DEFAULT_MARKET_REGIONS.to_vec(),
            market_fast_regions: DEFAULT_MARKET_REGIONS[..2].to_vec(),
            market_slow_interval_s: 900,
            sde_base: "https://sde.evetech.net".to_owned(),
            data_dir: "/data".to_owned(),
            r2z2_base: "https://r2z2.zkillboard.com".to_owned(),
            zkill_base: "https://zkillboard.com".to_owned(),
            evewho_base: "https://evewho.com".to_owned(),
            kills_retention_days: 90,
            kills_backfill_days: 30,
            everef_base: "https://data.everef.net".to_owned(),
            icons_dir: None,
            icons_generator: "eveicongenerator".to_owned(),
            icons_host: None,
            daily_check_minute: 11 * 60 + 15,
            icons_client_info_url: "https://binaries.eveonline.com/eveclient_TQ.json".to_owned(),
            admin_token: None,
            admin_listen: None,
            share_ttl_days: None,
            share_max_mb: 256,
            share_per_ip_per_hour: 20,
            client_binaries_base: "https://binaries.eveonline.com".to_owned(),
            client_resources_base: "https://resources.eveonline.com".to_owned(),
            models_max_mb: 5120,
        }
    }
}

/// 对外显示的版本：镜像构建时注入的 `APP_VERSION`，没有就用 crate 版本。
pub fn app_version() -> String {
    std::env::var("APP_VERSION")
        .ok()
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| env!("CARGO_PKG_VERSION").to_owned())
}

/// `HH:MM` → 距 0 点的分钟数。
pub fn parse_clock(value: &str) -> Option<u32> {
    let (hour, minute) = value.trim().split_once(':')?;
    let (hour, minute) = (
        hour.trim().parse::<u32>().ok()?,
        minute.trim().parse::<u32>().ok()?,
    );
    (hour < 24 && minute < 60).then_some(hour * 60 + minute)
}

fn split_list(value: &str) -> Vec<String> {
    value
        .split(',')
        .map(str::trim)
        .filter(|item| !item.is_empty())
        .map(str::to_owned)
        .collect()
}

/// 合法的域名：小写化后至少两段，每段字母数字加连字符，不以连字符开头或结尾。
pub fn valid_domain(value: &str) -> Option<String> {
    let domain = value.trim().to_ascii_lowercase();
    let ok = domain.len() <= 253
        && domain.split('.').count() >= 2
        && domain.split('.').all(|label| {
            !label.is_empty()
                && label.len() <= 63
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        });
    ok.then_some(domain)
}

/// 图标服务主机名：`ICONS_HOST` 优先（`none` 关闭），其次 `APP_BASE_DOMAIN` 拼成 `icons.<域名>`。
fn icons_host(lookup: &impl Fn(&str) -> Option<String>) -> Option<String> {
    let explicit = lookup("ICONS_HOST")
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty());
    if let Some(value) = explicit {
        if value.eq_ignore_ascii_case("none") {
            return None;
        }
        let host = valid_domain(&value);
        if host.is_none() {
            tracing::warn!("ignoring ICONS_HOST: not a valid domain name");
        }
        return host;
    }
    let base = lookup("APP_BASE_DOMAIN")
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())?;
    let domain = valid_domain(&base);
    if domain.is_none() {
        tracing::warn!("ignoring APP_BASE_DOMAIN: not a valid domain name");
    }
    domain.map(|domain| format!("icons.{domain}"))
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
        if let Some(base) = lookup("ESI_BASE").filter(|value| !value.trim().is_empty()) {
            config.esi_base = base.trim().trim_end_matches('/').to_owned();
        }
        if let Some(date) = lookup("ESI_COMPAT_DATE").filter(|value| !value.trim().is_empty()) {
            config.esi_compat_date = date.trim().to_owned();
        }
        if let Some(base) = lookup("SDE_BASE").filter(|value| !value.trim().is_empty()) {
            config.sde_base = base.trim().trim_end_matches('/').to_owned();
        }
        if let Some(agent) = lookup("USER_AGENT").filter(|value| !value.trim().is_empty()) {
            config.user_agent = agent.trim().to_owned();
        }
        if let Some(regions) = lookup("MARKET_REGIONS") {
            let list: Vec<u32> = split_list(&regions)
                .iter()
                .filter_map(|id| id.parse().ok())
                .collect();
            if !list.is_empty() {
                config.market_regions = list;
            }
        }
        if let Some(fast) = lookup("MARKET_FAST_REGIONS") {
            config.market_fast_regions = split_list(&fast)
                .iter()
                .filter_map(|id| id.parse().ok())
                .collect();
        }
        if let Some(seconds) =
            lookup("MARKET_SLOW_INTERVAL_S").and_then(|value| value.trim().parse::<u64>().ok())
        {
            config.market_slow_interval_s = seconds;
        }
        if let Some(days) =
            lookup("KILLS_BACKFILL_DAYS").and_then(|value| value.trim().parse::<u32>().ok())
        {
            config.kills_backfill_days = days;
        }
        if let Some(base) = lookup("EVEREF_BASE").filter(|value| !value.trim().is_empty()) {
            config.everef_base = base.trim().trim_end_matches('/').to_owned();
        }
        if let Some(dir) = lookup("ICONS_DIR").filter(|value| !value.trim().is_empty()) {
            config.icons_dir = Some(dir.trim().to_owned());
        }
        if let Some(program) = lookup("ICONS_GENERATOR").filter(|value| !value.trim().is_empty()) {
            config.icons_generator = program.trim().to_owned();
        }
        config.icons_host = icons_host(&lookup);
        let daily = lookup("DAILY_CHECK_TIME").and_then(|value| parse_clock(&value));
        let legacy = lookup("ICONS_CHECK_TIME").and_then(|value| parse_clock(&value));
        if let Some(minute) = daily {
            config.daily_check_minute = minute;
        } else if let Some(minute) = legacy {
            tracing::warn!(
                "ICONS_CHECK_TIME has been renamed to DAILY_CHECK_TIME; the old name still works"
            );
            config.daily_check_minute = minute;
        }
        if let Some(url) = lookup("ICONS_CLIENT_INFO_URL").filter(|value| !value.trim().is_empty())
        {
            config.icons_client_info_url = url.trim().to_owned();
        }
        config.admin_listen = lookup("ADMIN_LISTEN")
            .map(|value| value.trim().to_owned())
            .filter(|value| !value.is_empty());
        config.admin_token = lookup("ADMIN_TOKEN")
            .map(|value| value.trim().to_owned())
            .filter(|value| !value.is_empty())
            .map(Secret::new);
        if let Some(dir) = lookup("DATA_DIR").filter(|value| !value.trim().is_empty()) {
            config.data_dir = dir.trim().to_owned();
        }
        if let Some(base) = lookup("R2Z2_BASE").filter(|value| !value.trim().is_empty()) {
            config.r2z2_base = base.trim().trim_end_matches('/').to_owned();
        }
        if let Some(base) = lookup("ZKILL_BASE").filter(|value| !value.trim().is_empty()) {
            config.zkill_base = base.trim().trim_end_matches('/').to_owned();
        }
        if let Some(base) = lookup("EVEWHO_BASE").filter(|value| !value.trim().is_empty()) {
            config.evewho_base = base.trim().trim_end_matches('/').to_owned();
        }
        config.share_ttl_days = lookup("SHARE_TTL_DAYS")
            .and_then(|value| value.trim().parse::<u32>().ok())
            .filter(|days| *days > 0);
        if let Some(mb) = lookup("SHARE_MAX_MB")
            .and_then(|value| value.trim().parse::<u32>().ok())
            .filter(|mb| *mb > 0)
        {
            config.share_max_mb = mb;
        }
        if let Some(limit) = lookup("SHARE_PER_IP_PER_HOUR")
            .and_then(|value| value.trim().parse::<u32>().ok())
            .filter(|limit| *limit > 0)
        {
            config.share_per_ip_per_hour = limit;
        }
        if let Some(base) = lookup("CLIENT_BINARIES_BASE").filter(|value| !value.trim().is_empty())
        {
            config.client_binaries_base = base.trim().trim_end_matches('/').to_owned();
        }
        if let Some(base) = lookup("CLIENT_RESOURCES_BASE").filter(|value| !value.trim().is_empty())
        {
            config.client_resources_base = base.trim().trim_end_matches('/').to_owned();
        }
        if let Some(mb) = lookup("MODELS_MAX_MB")
            .and_then(|value| value.trim().parse::<u32>().ok())
            .filter(|mb| *mb > 0)
        {
            config.models_max_mb = mb;
        }
        if let Some(days) =
            lookup("KILLS_RETENTION_DAYS").and_then(|value| value.trim().parse::<u32>().ok())
        {
            if days > 0 {
                config.kills_retention_days = days;
            }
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
    /// 项目版本（来自 package.json，构建时通过 `APP_VERSION` 注入），没注入时用 crate 版本。
    pub version: String,
    /// 实际挂载的模块 id，由 api 组装完成后填入，供 `/v1/meta` 展示。
    pub mounted: Vec<String>,
}

/// 业务模块：挂在 `/v1/{id}/` 下。关掉模块只是不挂载，不影响别的模块。
pub trait Module: Send + Sync {
    fn id(&self) -> &'static str;
    fn routes(&self, ctx: &Ctx) -> Router;
    /// 后台任务，默认没有。
    fn tasks(&self, _ctx: &Ctx) -> Vec<BackgroundTask> {
        Vec::new()
    }
    /// 运行状态（给运维接口用），默认没有。
    fn status(&self) -> Option<StatusFn> {
        None
    }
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

    fn minute(pairs: &'static [(&'static str, &'static str)]) -> u32 {
        Config::from_lookup(lookup(pairs)).daily_check_minute
    }

    #[test]
    fn daily_check_time_is_configurable() {
        assert_eq!(minute(&[("DAILY_CHECK_TIME", "03:05")]), 3 * 60 + 5);
    }

    #[test]
    fn the_old_icons_name_still_works() {
        assert_eq!(minute(&[("ICONS_CHECK_TIME", "11:20")]), 11 * 60 + 20);
    }

    #[test]
    fn the_new_name_wins_when_both_are_set() {
        assert_eq!(
            minute(&[("DAILY_CHECK_TIME", "04:00"), ("ICONS_CHECK_TIME", "11:20")]),
            4 * 60
        );
    }

    #[test]
    fn invalid_or_empty_values_keep_the_default() {
        for bad in ["25:00", "12:60", "noon", ""] {
            let value: &'static str = bad;
            let config = Config::from_lookup(move |key| {
                (key == "DAILY_CHECK_TIME" || key == "ICONS_CHECK_TIME").then(|| value.to_owned())
            });
            assert_eq!(config.daily_check_minute, 11 * 60 + 15, "{bad}");
        }
        // 新名无效时退回旧名
        assert_eq!(
            minute(&[("DAILY_CHECK_TIME", "noon"), ("ICONS_CHECK_TIME", "06:30")]),
            6 * 60 + 30
        );
    }

    #[test]
    fn defaults_when_nothing_is_set() {
        assert_eq!(Config::from_lookup(lookup(&[])), Config::default());
    }

    #[test]
    fn reads_lists_and_trims() {
        let config = Config::from_lookup(lookup(&[
            ("BIND", "127.0.0.1:9000"),
            ("ADMIN_LISTEN", " 0.0.0.0:8081 "),
            ("MODULES", " market , kills ,,"),
            ("CORS_ORIGINS", "https://a.example, https://b.example"),
            ("TENANT", "tranquility"),
            ("LOG_LEVEL", " DEBUG "),
            ("LOG_FORMAT", "pretty"),
        ]));
        assert_eq!(config.log_level, "debug");
        assert_eq!(config.log_format, log::LogFormat::Pretty);
        assert_eq!(config.bind, "127.0.0.1:9000");
        assert_eq!(config.admin_listen.as_deref(), Some("0.0.0.0:8081"));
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
    fn icons_host_comes_from_the_base_domain_unless_set() {
        let host = |pairs: &'static [(&'static str, &'static str)]| {
            Config::from_lookup(lookup(pairs)).icons_host
        };
        assert_eq!(host(&[]), None);
        assert_eq!(
            host(&[("APP_BASE_DOMAIN", " Example.COM ")]).as_deref(),
            Some("icons.example.com")
        );
        assert_eq!(
            host(&[
                ("APP_BASE_DOMAIN", "example.com"),
                ("ICONS_HOST", "img.other.org")
            ])
            .as_deref(),
            Some("img.other.org")
        );
        assert_eq!(
            host(&[("APP_BASE_DOMAIN", "example.com"), ("ICONS_HOST", "none")]),
            None
        );
        assert_eq!(host(&[("APP_BASE_DOMAIN", "bad_domain/../x")]), None);
        assert_eq!(host(&[("APP_BASE_DOMAIN", "localhost")]), None);
        assert_eq!(host(&[("ICONS_HOST", "a b.example.com")]), None);
    }

    #[test]
    fn share_settings_are_optional_and_ignore_bad_values() {
        let config = Config::from_lookup(lookup(&[]));
        assert_eq!(config.share_ttl_days, None);
        assert_eq!(config.share_max_mb, 256);
        let config = Config::from_lookup(lookup(&[
            ("SHARE_TTL_DAYS", " 30 "),
            ("SHARE_MAX_MB", "64"),
            ("SHARE_PER_IP_PER_HOUR", "5"),
        ]));
        assert_eq!(config.share_ttl_days, Some(30));
        assert_eq!(config.share_max_mb, 64);
        assert_eq!(config.share_per_ip_per_hour, 5);
        let config = Config::from_lookup(lookup(&[
            ("SHARE_TTL_DAYS", "0"),
            ("SHARE_MAX_MB", "x"),
            ("SHARE_PER_IP_PER_HOUR", "-1"),
            ("MODELS_MAX_MB", "0"),
        ]));
        assert_eq!(config, Config::default());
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
