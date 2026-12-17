//! 所有对 ESI 的请求共用的“闸门”：按路由组记令牌余量、遵守 429/420 的冷却、
//! 限制每分钟的错误数和并发数，并把状态存到磁盘，容器重启后接着用，不会一上来就猛冲。
//!
//! 对照 ESI 的限速文档：
//! - 浮动窗口令牌桶，每个路由组一个桶（响应头 `X-Ratelimit-Group/Limit/Remaining`），
//!   2xx 扣 2、3xx 扣 1、4xx 扣 5、5xx 不扣；用光返回 429 和 `Retry-After`；
//! - 老式错误限制：每分钟最多 100 个非 2xx/3xx，超了所有路由都返回 420；
//! - 个别路由还有服务端的限制（如 `/markets/{region}/history/` 每 IP 每分钟 100 次）。

use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::http::HeaderMap;
use serde::{Deserialize, Serialize};
use tokio::sync::{OwnedSemaphorePermit, Semaphore};

/// 令牌低于总量的这个比例时先等，不跑到 0。
const QUOTA_RESERVE: f64 = 0.30;
const ERROR_WINDOW_S: f64 = 60.0;
/// 一分钟内错误数到这个值就停手（ESI 的上限是 100）。
const ERROR_BUDGET: usize = 80;
const MAX_COOLDOWN_S: f64 = 3600.0;
const SAVE_EVERY_S: f64 = 5.0;
/// 同时在途的 ESI 请求上限，防止重启后各处同时开跑。
const MAX_IN_FLIGHT: usize = 6;

fn now_s() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0.0, |elapsed| elapsed.as_secs_f64())
}

/// 把路径里的数字段换成 `{}`、去掉查询串，得到路由键：`/markets/10000002/orders/?page=2` → `/markets/{}/orders/`。
pub fn route_key(path: &str) -> String {
    let path = path.split('?').next().unwrap_or("");
    path.split('/')
        .map(|part| {
            // 数字 id，和击杀邮件的 40 位十六进制 hash，都折成同一个占位，免得每封击杀各占一条路由
            let is_hash = part.len() == 40 && part.bytes().all(|b| b.is_ascii_hexdigit());
            if !part.is_empty() && (is_hash || part.bytes().all(|b| b.is_ascii_digit())) {
                "{}"
            } else {
                part
            }
        })
        .collect::<Vec<_>>()
        .join("/")
}

/// 服务端自己限了频的路由：最短间隔。
fn min_interval(route: &str) -> Duration {
    match route {
        // 每 IP 每分钟 100 次，留余量
        "/markets/{}/history/" => Duration::from_millis(800),
        // SDE 缓存（sde.evetech.net）没有公开配额，但也别一下子打出几百个：每张表最多 20 次/秒
        route if route.starts_with("/sde/") => Duration::from_millis(50),
        _ => Duration::ZERO,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct GroupQuota {
    remaining: f64,
    limit: f64,
    window_s: f64,
    at: f64,
}

impl GroupQuota {
    fn estimate(&self, now: f64) -> f64 {
        let refill = self.limit / self.window_s.max(1.0);
        (self.remaining + (now - self.at).max(0.0) * refill).min(self.limit)
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct State {
    groups: HashMap<String, GroupQuota>,
    routes: HashMap<String, String>,
    cooldown_until: f64,
    errors: VecDeque<f64>,
    /// 老式错误限制：(剩余, 重置时刻)
    error_limit: Option<(u32, f64)>,
    #[serde(skip)]
    last_call: HashMap<String, f64>,
}

/// 一次响应里和限速有关的头。
#[derive(Debug, Default, Clone)]
pub struct ResponseInfo {
    pub group: Option<String>,
    pub remaining: Option<u32>,
    pub limit: Option<u32>,
    pub window_s: Option<f64>,
    pub retry_after: Option<u64>,
    pub error_remain: Option<u32>,
    pub error_reset: Option<u64>,
}

fn header<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers.get(name).and_then(|value| value.to_str().ok())
}

fn parse_window(text: &str) -> Option<f64> {
    let unit = text.trim().chars().last()?;
    let number: f64 = text.trim()[..text.trim().len() - unit.len_utf8()]
        .parse()
        .ok()?;
    Some(match unit {
        's' => number,
        'm' => number * 60.0,
        'h' => number * 3600.0,
        _ => return None,
    })
}

impl ResponseInfo {
    pub fn from_headers(headers: &HeaderMap) -> Self {
        let limit_header = header(headers, "x-ratelimit-limit");
        Self {
            group: header(headers, "x-ratelimit-group").map(str::to_owned),
            remaining: header(headers, "x-ratelimit-remaining").and_then(|v| v.parse().ok()),
            // 形如 `12000/15m`
            limit: limit_header
                .and_then(|v| v.split('/').next())
                .and_then(|v| v.parse().ok()),
            window_s: limit_header
                .and_then(|v| v.split('/').nth(1))
                .and_then(parse_window),
            retry_after: header(headers, "retry-after").and_then(|v| v.trim().parse().ok()),
            error_remain: header(headers, "x-esi-error-limit-remain").and_then(|v| v.parse().ok()),
            error_reset: header(headers, "x-esi-error-limit-reset").and_then(|v| v.parse().ok()),
        }
    }
}

pub struct Permit(#[allow(dead_code)] OwnedSemaphorePermit);

pub struct EsiGate {
    state: Mutex<State>,
    path: Option<PathBuf>,
    last_save: Mutex<f64>,
    flight: Arc<Semaphore>,
    /// 429 没带 `Retry-After` 时的冷却；测试里调小
    default_cooldown_s: f64,
    /// 等待时每次最多睡多久再重新检查
    poll: Duration,
}

static SHARED: OnceLock<Arc<EsiGate>> = OnceLock::new();

impl EsiGate {
    fn build(path: Option<PathBuf>, default_cooldown_s: f64, poll: Duration) -> Arc<Self> {
        let state = path
            .as_ref()
            .and_then(|path| std::fs::read(path).ok())
            .and_then(|bytes| serde_json::from_slice::<State>(&bytes).ok())
            .unwrap_or_default();
        Arc::new(Self {
            state: Mutex::new(state),
            path,
            last_save: Mutex::new(0.0),
            flight: Arc::new(Semaphore::new(MAX_IN_FLIGHT)),
            default_cooldown_s,
            poll,
        })
    }

    /// 进程内共用的闸门：状态存在 `<data_dir>/esi-gate.json`，重启后接着用。
    pub fn shared(data_dir: &str) -> Arc<Self> {
        Arc::clone(SHARED.get_or_init(|| {
            let _ = std::fs::create_dir_all(data_dir);
            Self::build(
                Some(PathBuf::from(data_dir).join("esi-gate.json")),
                60.0,
                Duration::from_secs(5),
            )
        }))
    }

    /// 不落盘的闸门（测试、没配数据目录时）。
    pub fn ephemeral() -> Arc<Self> {
        Self::build(None, 60.0, Duration::from_secs(5))
    }

    /// 测试用：缩短冷却和轮询。
    pub fn fast() -> Arc<Self> {
        Self::build(None, 0.01, Duration::from_millis(5))
    }

    /// 这个路由现在还要等多久才能发请求；0 表示可以发。
    pub fn delay(&self, route: &str) -> Duration {
        let now = now_s();
        let state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let mut wait = (state.cooldown_until - now).max(0.0);
        // 每分钟错误数
        let recent: Vec<f64> = state
            .errors
            .iter()
            .copied()
            .filter(|at| now - at < ERROR_WINDOW_S)
            .collect();
        if recent.len() >= ERROR_BUDGET {
            wait = wait.max(recent[recent.len() - ERROR_BUDGET] + ERROR_WINDOW_S - now);
        }
        if let Some((remain, reset_at)) = state.error_limit {
            if remain < 15 && reset_at > now {
                wait = wait.max(reset_at - now);
            }
        }
        // 路由组的令牌
        if let Some(quota) = state.routes.get(route).and_then(|g| state.groups.get(g)) {
            let floor = quota.limit * QUOTA_RESERVE;
            let estimate = quota.estimate(now);
            if quota.limit > 0.0 && estimate < floor {
                let refill = quota.limit / quota.window_s.max(1.0);
                wait = wait.max(((floor - estimate) / refill).max(1.0));
            }
        }
        // 服务端自己限频的路由
        let interval = min_interval(route).as_secs_f64();
        if interval > 0.0 {
            if let Some(last) = state.last_call.get(route) {
                wait = wait.max(last + interval - now);
            }
        }
        Duration::from_secs_f64(wait.max(0.0))
    }

    fn mark_call(&self, route: &str) {
        self.state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .last_call
            .insert(route.to_owned(), now_s());
    }

    /// 后台任务用：一直等到可以发为止。
    pub async fn acquire(&self, route: &str) -> Permit {
        loop {
            let wait = self.delay(route);
            if wait.is_zero() {
                let permit = Arc::clone(&self.flight)
                    .acquire_owned()
                    .await
                    .expect("semaphore open");
                // 拿到并发名额后再看一眼：等名额的时候别人可能已经占了间隔
                if self.delay(route).is_zero() {
                    self.mark_call(route);
                    return Permit(permit);
                }
                continue;
            }
            tokio::time::sleep(wait.min(self.poll).max(Duration::from_millis(1))).await;
        }
    }

    /// 用户请求用：最多等 `max_wait`，等不到就返回还要等多久，让调用方立刻给客户端一个 503。
    pub async fn try_acquire(&self, route: &str, max_wait: Duration) -> Result<Permit, Duration> {
        let deadline = tokio::time::Instant::now() + max_wait;
        loop {
            let wait = self.delay(route);
            if wait > max_wait {
                return Err(wait);
            }
            if wait.is_zero() {
                if let Ok(permit) = Arc::clone(&self.flight).try_acquire_owned() {
                    if self.delay(route).is_zero() {
                        self.mark_call(route);
                        return Ok(Permit(permit));
                    }
                }
            }
            if tokio::time::Instant::now() >= deadline {
                return Err(wait.max(Duration::from_secs(1)));
            }
            tokio::time::sleep(
                wait.min(Duration::from_millis(200))
                    .max(Duration::from_millis(20)),
            )
            .await;
        }
    }

    /// 记下一次响应：路由组余量、429/420 冷却、错误计数。
    pub fn record(&self, route: &str, status: u16, info: &ResponseInfo) {
        let now = now_s();
        {
            let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
            if let (Some(group), Some(remaining), Some(limit)) =
                (&info.group, info.remaining, info.limit)
            {
                state.routes.insert(route.to_owned(), group.clone());
                state.groups.insert(
                    group.clone(),
                    GroupQuota {
                        remaining: f64::from(remaining),
                        limit: f64::from(limit),
                        window_s: info.window_s.unwrap_or(900.0),
                        at: now,
                    },
                );
            }
            if let (Some(remain), Some(reset)) = (info.error_remain, info.error_reset) {
                state.error_limit = Some((remain, now + reset as f64));
            }
            if status == 429 || status == 420 {
                let seconds = match (status, info.retry_after) {
                    (_, Some(retry)) => retry as f64,
                    (420, None) => info.error_reset.map_or(60.0, |reset| reset as f64),
                    _ => self.default_cooldown_s,
                };
                let until = now + seconds.min(MAX_COOLDOWN_S);
                if until > state.cooldown_until {
                    state.cooldown_until = until;
                }
            }
            // 429 不扣令牌也不算错误；其余 4xx 和 420 算
            if (400..500).contains(&status) && status != 429 {
                state.errors.push_back(now);
            }
            while state
                .errors
                .front()
                .is_some_and(|at| now - at > ERROR_WINDOW_S)
            {
                state.errors.pop_front();
            }
        }
        self.save(status == 429 || status == 420);
    }

    /// 写盘：冷却变化立刻写，其余最多每 5 秒一次；先写临时文件再改名，重启时不会读到半个文件。
    fn save(&self, force: bool) {
        let Some(path) = &self.path else { return };
        let now = now_s();
        {
            let mut last = self.last_save.lock().unwrap_or_else(|e| e.into_inner());
            if !force && now - *last < SAVE_EVERY_S {
                return;
            }
            *last = now;
        }
        let bytes = {
            let state = self.state.lock().unwrap_or_else(|e| e.into_inner());
            serde_json::to_vec(&*state)
        };
        if let Ok(bytes) = bytes {
            let temporary = path.with_extension("tmp");
            if std::fs::write(&temporary, bytes).is_ok() {
                let _ = std::fs::rename(&temporary, path);
            }
        }
    }

    /// 路由所在组的 (剩余估计, 上限)。
    pub fn quota(&self, route: &str) -> Option<(u64, u64)> {
        let state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let quota = state.routes.get(route).and_then(|g| state.groups.get(g))?;
        Some((quota.estimate(now_s()) as u64, quota.limit as u64))
    }

    /// 运维接口用的概况。
    pub fn snapshot(&self) -> serde_json::Value {
        let now = now_s();
        let state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        serde_json::json!({
            "cooldownSeconds": (state.cooldown_until - now).max(0.0).round() as u64,
            "errorsLastMinute": state.errors.iter().filter(|at| now - **at < ERROR_WINDOW_S).count(),
            "groups": state.groups.iter().map(|(name, quota)| {
                (name.clone(), serde_json::json!({
                    "remaining": quota.estimate(now) as u64,
                    "limit": quota.limit as u64,
                }))
            }).collect::<serde_json::Map<_, _>>(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn info(group: &str, remaining: u32, limit: u32) -> ResponseInfo {
        ResponseInfo {
            group: Some(group.to_owned()),
            remaining: Some(remaining),
            limit: Some(limit),
            window_s: Some(900.0),
            ..ResponseInfo::default()
        }
    }

    #[test]
    fn route_keys_drop_ids_and_query() {
        assert_eq!(
            route_key("/markets/10000002/orders/?order_type=all&page=3"),
            "/markets/{}/orders/"
        );
        assert_eq!(route_key("/markets/prices/"), "/markets/prices/");
        assert_eq!(
            route_key("/killmails/139997115/b833aa784b08da8eda0b695d4e76d3786925772e/"),
            "/killmails/{}/{}/"
        );
        assert_eq!(
            route_key("/markets/10000002/history/?type_id=34"),
            "/markets/{}/history/"
        );
    }

    #[test]
    fn quota_is_tracked_per_group() {
        let gate = EsiGate::ephemeral();
        gate.record(
            "/markets/{}/orders/",
            200,
            &info("market-orders", 100, 12_000),
        );
        gate.record(
            "/markets/prices/",
            200,
            &info("market-prices", 4_000, 5_000),
        );
        // 订单组快用光了：要等；价格组还多，不受影响，也不会覆盖订单组
        assert!(gate.delay("/markets/{}/orders/") > Duration::ZERO);
        assert_eq!(gate.delay("/markets/prices/"), Duration::ZERO);
        assert_eq!(gate.quota("/markets/{}/orders/").map(|q| q.1), Some(12_000));
    }

    #[test]
    fn a_429_starts_a_cooldown_that_honors_retry_after() {
        let gate = EsiGate::ephemeral();
        gate.record(
            "/x/",
            429,
            &ResponseInfo {
                retry_after: Some(900),
                ..ResponseInfo::default()
            },
        );
        let wait = gate.delay("/anything/");
        assert!(
            wait > Duration::from_secs(890) && wait <= Duration::from_secs(900),
            "{wait:?}"
        );
    }

    #[test]
    fn too_many_errors_stop_requests_for_everything() {
        let gate = EsiGate::ephemeral();
        for _ in 0..ERROR_BUDGET {
            gate.record("/universe/names/", 404, &ResponseInfo::default());
        }
        assert!(gate.delay("/markets/{}/orders/") > Duration::ZERO);
        // 429 和 5xx 不算错误
        let fresh = EsiGate::ephemeral();
        for _ in 0..200 {
            fresh.record("/x/", 500, &ResponseInfo::default());
        }
        assert_eq!(fresh.delay("/x/"), Duration::ZERO);
    }

    #[test]
    fn history_is_spaced_out() {
        let gate = EsiGate::ephemeral();
        gate.mark_call("/markets/{}/history/");
        assert!(gate.delay("/markets/{}/history/") > Duration::ZERO);
        assert_eq!(gate.delay("/markets/{}/orders/"), Duration::ZERO);
    }

    #[test]
    fn state_survives_a_restart() {
        let dir = std::env::temp_dir().join(format!("esi-gate-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("esi-gate.json");
        {
            let gate = EsiGate::build(Some(path.clone()), 60.0, Duration::from_secs(5));
            gate.record(
                "/markets/{}/orders/",
                200,
                &info("market-orders", 100, 12_000),
            );
            gate.record(
                "/x/",
                429,
                &ResponseInfo {
                    retry_after: Some(600),
                    ..ResponseInfo::default()
                },
            );
        }
        // 重启：读回冷却和令牌余量
        let gate = EsiGate::build(Some(path), 60.0, Duration::from_secs(5));
        assert!(gate.delay("/anything/") > Duration::from_secs(500));
        assert_eq!(gate.quota("/markets/{}/orders/").map(|q| q.1), Some(12_000));
    }

    #[test]
    fn a_corrupt_state_file_is_ignored() {
        let dir = std::env::temp_dir().join(format!("esi-gate-bad-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("esi-gate.json");
        std::fs::write(&path, b"{not json").unwrap();
        let gate = EsiGate::build(Some(path), 60.0, Duration::from_secs(5));
        assert_eq!(gate.delay("/x/"), Duration::ZERO);
    }

    #[tokio::test]
    async fn try_acquire_gives_up_when_the_wait_is_long() {
        let gate = EsiGate::ephemeral();
        gate.record(
            "/x/",
            429,
            &ResponseInfo {
                retry_after: Some(30),
                ..ResponseInfo::default()
            },
        );
        let result = gate.try_acquire("/x/", Duration::from_millis(50)).await;
        assert!(matches!(result, Err(wait) if wait > Duration::from_secs(20)));
    }
}
