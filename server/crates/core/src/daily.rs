//! 每日维护任务的统一调度：所有“每天一次”的活（图标检查、击杀记录清理、EVE Ref 历史回填）
//! 都在同一个时间点（`DAILY_CHECK_TIME`，UTC，在每日停机维护之后）运行，而不是各自“启动后每 N 小时”，
//! 时间点不会跟着重启漂移。
//!
//! 每个任务单独 spawn，互不阻塞；启动时先跑一次，之后每天到点跑一次。任务返回 [`Outcome::Retry`]
//! 时按间隔重试，次数用完就等到第二天。每个任务的上次开始 / 结束 / 结果和下次时间记在全局表里，
//! 由运维接口读取（[`snapshot`]）。

use std::collections::BTreeMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use serde::Serialize;

type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// 一次执行的结果。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Outcome {
    /// 做完了（包括“没有需要做的”）。
    Done,
    /// 暂时做不完（例如上游还没发布），按间隔重试；理由会进状态。
    Retry(String),
}

/// 任务的重试策略。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Retry {
    /// 重试间隔。
    pub wait: Duration,
    /// 首次执行之外最多再试几次；0 表示不重试。
    pub max: u32,
}

impl Retry {
    pub const NONE: Self = Self {
        wait: Duration::ZERO,
        max: 0,
    };
}

/// 时钟，测试里换成假的。
pub trait Clock: Send + Sync {
    fn now_unix(&self) -> u64;
    fn sleep(&self, duration: Duration) -> BoxFuture<'_, ()>;
}

/// 系统时钟。
#[derive(Debug, Clone, Copy, Default)]
pub struct SystemClock;

impl Clock for SystemClock {
    fn now_unix(&self) -> u64 {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|elapsed| elapsed.as_secs())
            .unwrap_or(0)
    }

    fn sleep(&self, duration: Duration) -> BoxFuture<'_, ()> {
        Box::pin(tokio::time::sleep(duration))
    }
}

/// 距离下一个“每天 minute 分钟（UTC）”还有多少秒；正好在点上时算下一天。
pub fn seconds_until(now_unix: u64, minute_of_day: u32) -> u64 {
    let day = 86_400;
    let target = u64::from(minute_of_day) * 60;
    let today = now_unix % day;
    if target > today {
        target - today
    } else {
        day - today + target
    }
}

/// 一个任务的运行记录（给运维接口）。
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskState {
    pub running: bool,
    /// 上次开始 / 结束时间（unix 秒）。
    pub last_started_at: Option<u64>,
    pub last_finished_at: Option<u64>,
    /// `ok`、`retrying`（等下一次重试）、`gave-up`（重试用完，等明天）。
    pub last_result: Option<String>,
    pub last_detail: Option<String>,
    /// 本轮已经执行的次数（含重试）。
    pub attempts: u32,
    /// 下一次计划执行的时间（unix 秒）。
    pub next_run_at: Option<u64>,
}

fn registry() -> &'static Mutex<BTreeMap<&'static str, TaskState>> {
    static REGISTRY: OnceLock<Mutex<BTreeMap<&'static str, TaskState>>> = OnceLock::new();
    REGISTRY.get_or_init(|| Mutex::new(BTreeMap::new()))
}

fn update(name: &'static str, change: impl FnOnce(&mut TaskState)) {
    if let Ok(mut tasks) = registry().lock() {
        change(tasks.entry(name).or_default());
    }
}

/// 所有每日任务当前的状态。
pub fn snapshot() -> BTreeMap<&'static str, TaskState> {
    registry()
        .lock()
        .map(|tasks| tasks.clone())
        .unwrap_or_default()
}

/// 运维接口用的状态：配置的时间加每个任务的记录。
pub fn status_json(check_minute: u32) -> serde_json::Value {
    serde_json::json!({
        "checkTime": format!("{:02}:{:02}", check_minute / 60, check_minute % 60),
        "tasks": snapshot(),
    })
}

/// 跑一轮（含重试）。
async fn run_cycle<F>(name: &'static str, retry: Retry, clock: &dyn Clock, task: &F)
where
    F: Fn() -> BoxFuture<'static, Outcome> + Send + Sync,
{
    let mut attempt = 0_u32;
    loop {
        attempt += 1;
        update(name, |state| {
            state.running = true;
            state.attempts = attempt;
            state.last_started_at = Some(clock.now_unix());
            state.next_run_at = None;
        });
        let outcome = task().await;
        let finished = clock.now_unix();
        match outcome {
            Outcome::Done => {
                update(name, |state| {
                    state.running = false;
                    state.last_finished_at = Some(finished);
                    state.last_result = Some("ok".to_owned());
                    state.last_detail = None;
                });
                return;
            }
            Outcome::Retry(reason) if attempt <= retry.max => {
                tracing::info!(task = name, attempt, %reason, wait_s = retry.wait.as_secs(), "daily task will retry");
                update(name, |state| {
                    state.running = false;
                    state.last_finished_at = Some(finished);
                    state.last_result = Some("retrying".to_owned());
                    state.last_detail = Some(reason);
                    state.next_run_at = Some(finished + retry.wait.as_secs());
                });
                clock.sleep(retry.wait).await;
            }
            Outcome::Retry(reason) => {
                tracing::warn!(task = name, attempt, %reason, "daily task gave up until tomorrow");
                update(name, |state| {
                    state.running = false;
                    state.last_finished_at = Some(finished);
                    state.last_result = Some("gave-up".to_owned());
                    state.last_detail = Some(reason);
                });
                return;
            }
        }
    }
}

/// 驱动一个任务：启动时跑一次，之后每天到点跑一次。`days` 为 `Some(n)` 时到点的那几次跑完 n 次就返回（测试用）。
pub async fn drive<F>(
    name: &'static str,
    check_minute: u32,
    retry: Retry,
    clock: &dyn Clock,
    days: Option<u32>,
    task: F,
) where
    F: Fn() -> BoxFuture<'static, Outcome> + Send + Sync,
{
    run_cycle(name, retry, clock, &task).await;
    let mut done = 0_u32;
    loop {
        if days.is_some_and(|limit| done >= limit) {
            return;
        }
        let now = clock.now_unix();
        let wait = seconds_until(now, check_minute);
        update(name, |state| state.next_run_at = Some(now + wait));
        clock.sleep(Duration::from_secs(wait)).await;
        run_cycle(name, retry, clock, &task).await;
        done += 1;
    }
}

/// 永不返回的每日任务，用系统时钟。
pub async fn run_forever<F>(name: &'static str, check_minute: u32, retry: Retry, task: F)
where
    F: Fn() -> BoxFuture<'static, Outcome> + Send + Sync,
{
    drive(name, check_minute, retry, &SystemClock, None, task).await;
}

/// 把 async 块装箱成任务需要的形状。
pub fn boxed<Fut>(future: Fut) -> BoxFuture<'static, Outcome>
where
    Fut: Future<Output = Outcome> + Send + 'static,
{
    Box::pin(future)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
    use std::sync::{Arc, Mutex as StdMutex};

    /// 假时钟：sleep 不真的等，只把时间往前拨。
    struct FakeClock {
        now: AtomicU64,
        sleeps: StdMutex<Vec<u64>>,
    }

    impl FakeClock {
        fn at(now: u64) -> Self {
            Self {
                now: AtomicU64::new(now),
                sleeps: StdMutex::new(Vec::new()),
            }
        }
    }

    impl Clock for FakeClock {
        fn now_unix(&self) -> u64 {
            self.now.load(Ordering::SeqCst)
        }
        fn sleep(&self, duration: Duration) -> BoxFuture<'_, ()> {
            self.now.fetch_add(duration.as_secs(), Ordering::SeqCst);
            self.sleeps.lock().unwrap().push(duration.as_secs());
            Box::pin(async {})
        }
    }

    const DAY: u64 = 1_800_000_000 / 86_400 * 86_400;
    const MINUTE: u32 = 11 * 60 + 15;

    #[test]
    fn next_check_is_today_or_tomorrow() {
        // 10:00 → 今天 11:15，75 分钟后
        assert_eq!(seconds_until(DAY + 10 * 3600, MINUTE), 75 * 60);
        // 11:15 整 → 明天
        assert_eq!(seconds_until(DAY + 11 * 3600 + 15 * 60, MINUTE), 86_400);
        // 12:00 → 明天 11:15
        assert_eq!(seconds_until(DAY + 12 * 3600, MINUTE), 23 * 3600 + 15 * 60);
    }

    #[tokio::test]
    async fn runs_at_start_then_at_the_daily_time() {
        let clock = FakeClock::at(DAY + 10 * 3600);
        let runs = Arc::new(AtomicU32::new(0));
        let counter = Arc::clone(&runs);
        drive(
            "test-daily-times",
            MINUTE,
            Retry::NONE,
            &clock,
            Some(2),
            move || {
                let counter = Arc::clone(&counter);
                boxed(async move {
                    counter.fetch_add(1, Ordering::SeqCst);
                    Outcome::Done
                })
            },
        )
        .await;
        // 启动一次 + 到点两次
        assert_eq!(runs.load(Ordering::SeqCst), 3);
        // 第一次等到当天 11:15，之后每次整整一天
        assert_eq!(*clock.sleeps.lock().unwrap(), vec![75 * 60, 86_400]);
        let state = snapshot()["test-daily-times"].clone();
        assert_eq!(state.last_result.as_deref(), Some("ok"));
        assert!(!state.running);
    }

    #[tokio::test]
    async fn retries_on_the_interval_then_gives_up_until_tomorrow() {
        let clock = FakeClock::at(DAY + 11 * 3600 + 15 * 60 + 5);
        let runs = Arc::new(AtomicU32::new(0));
        let counter = Arc::clone(&runs);
        let retry = Retry {
            wait: Duration::from_secs(3600),
            max: 2,
        };
        drive(
            "test-daily-retry",
            MINUTE,
            retry,
            &clock,
            Some(0),
            move || {
                let counter = Arc::clone(&counter);
                boxed(async move {
                    counter.fetch_add(1, Ordering::SeqCst);
                    Outcome::Retry("not published".to_owned())
                })
            },
        )
        .await;
        // 首次 + 2 次重试，之后不再试（days = 0：不等到明天）
        assert_eq!(runs.load(Ordering::SeqCst), 3);
        assert_eq!(*clock.sleeps.lock().unwrap(), vec![3600, 3600]);
        let state = snapshot()["test-daily-retry"].clone();
        assert_eq!(state.last_result.as_deref(), Some("gave-up"));
        assert_eq!(state.last_detail.as_deref(), Some("not published"));
        assert_eq!(state.attempts, 3);
    }

    #[tokio::test]
    async fn a_retry_that_succeeds_stops_retrying() {
        let clock = FakeClock::at(DAY);
        let runs = Arc::new(AtomicU32::new(0));
        let counter = Arc::clone(&runs);
        let retry = Retry {
            wait: Duration::from_secs(60),
            max: 5,
        };
        drive(
            "test-daily-recover",
            MINUTE,
            retry,
            &clock,
            Some(0),
            move || {
                let counter = Arc::clone(&counter);
                boxed(async move {
                    if counter.fetch_add(1, Ordering::SeqCst) < 1 {
                        Outcome::Retry("later".to_owned())
                    } else {
                        Outcome::Done
                    }
                })
            },
        )
        .await;
        assert_eq!(runs.load(Ordering::SeqCst), 2);
        assert_eq!(
            snapshot()["test-daily-recover"].last_result.as_deref(),
            Some("ok")
        );
    }

    #[tokio::test]
    async fn one_failing_task_does_not_hold_back_another() {
        let clock_a = FakeClock::at(DAY);
        let clock_b = FakeClock::at(DAY);
        let retry = Retry {
            wait: Duration::from_secs(60),
            max: 3,
        };
        let failing = drive("test-daily-a", MINUTE, retry, &clock_a, Some(0), || {
            boxed(async { Outcome::Retry("down".to_owned()) })
        });
        let healthy = drive("test-daily-b", MINUTE, retry, &clock_b, Some(0), || {
            boxed(async { Outcome::Done })
        });
        tokio::join!(failing, healthy);
        let tasks = snapshot();
        assert_eq!(
            tasks["test-daily-a"].last_result.as_deref(),
            Some("gave-up")
        );
        assert_eq!(tasks["test-daily-b"].last_result.as_deref(), Some("ok"));
    }

    #[test]
    fn status_shows_the_configured_time() {
        assert_eq!(status_json(MINUTE)["checkTime"], "11:15");
        assert_eq!(status_json(3 * 60 + 5)["checkTime"], "03:05");
    }
}
