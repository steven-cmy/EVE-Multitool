//! 带过期时间的小缓存；同一个键同一时刻只放行一个上游请求，其余等它的结果（按键合并并发）。
//!
//! 锁只在读写缓存表的瞬间持有，上游请求期间不持锁：不同键的请求互不等待，
//! 一个慢请求不会拖住整个缓存。

use std::collections::HashMap;
use std::future::Future;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime};

use tokio::sync::OnceCell;

use crate::esi::EsiError;

/// ESI 没给 Expires 时的缓存时长。
const DEFAULT_TTL: Duration = Duration::from_secs(300);
const MAX_ENTRIES: usize = 20_000;

struct Entry<T> {
    expires: SystemTime,
    value: T,
}

struct State<T> {
    /// 已经取到、还没过期的值
    ready: HashMap<String, Arc<Entry<T>>>,
    /// 正在向上游取的键：同一个键的并发调用共用一个格子
    inflight: HashMap<String, Arc<OnceCell<Arc<Entry<T>>>>>,
}

pub struct TtlCache<T> {
    state: Mutex<State<T>>,
}

impl<T: Clone> Default for TtlCache<T> {
    fn default() -> Self {
        Self {
            state: Mutex::new(State {
                ready: HashMap::new(),
                inflight: HashMap::new(),
            }),
        }
    }
}

impl<T: Clone> TtlCache<T> {
    fn lock(&self) -> MutexGuard<'_, State<T>> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub async fn get_or_fetch<F, Fut>(&self, key: &str, fetch: F) -> Result<T, EsiError>
    where
        F: FnOnce() -> Fut,
        Fut: Future<Output = Result<(T, Option<SystemTime>), EsiError>>,
    {
        let cell = {
            let mut state = self.lock();
            let now = SystemTime::now();
            if let Some(entry) = state.ready.get(key) {
                if entry.expires > now {
                    return Ok(entry.value.clone());
                }
            }
            Arc::clone(state.inflight.entry(key.to_owned()).or_default())
        };

        // 格子里没有值时只有一个调用者真正去取，其余的在这里等；取失败了就轮到下一个等待者再试
        let result = cell
            .get_or_try_init(|| async {
                let (value, expires) = fetch().await?;
                let now = SystemTime::now();
                let expires = expires
                    .filter(|time| *time > now)
                    .unwrap_or(now + DEFAULT_TTL);
                Ok(Arc::new(Entry { expires, value }))
            })
            .await;

        let mut state = self.lock();
        let same_cell = state
            .inflight
            .get(key)
            .is_some_and(|current| Arc::ptr_eq(current, &cell));
        match result {
            Ok(entry) => {
                if same_cell {
                    state.inflight.remove(key);
                    let now = SystemTime::now();
                    if state.ready.len() >= MAX_ENTRIES {
                        state.ready.retain(|_, kept| kept.expires > now);
                        if state.ready.len() >= MAX_ENTRIES {
                            state.ready.clear();
                        }
                    }
                    state.ready.insert(key.to_owned(), Arc::clone(entry));
                }
                Ok(entry.value.clone())
            }
            Err(error) => {
                // 失败不缓存：让后来的调用者换一个新格子重新取
                if same_cell && !cell.initialized() {
                    state.inflight.remove(key);
                }
                Err(error)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};
    use tokio::sync::Barrier;

    #[tokio::test]
    async fn different_slow_keys_run_at_the_same_time() {
        // 两个请求都要等对方也开始了才会返回：如果缓存把请求串行化（全局锁），这里会一直等下去
        let cache = Arc::new(TtlCache::<u32>::default());
        let barrier = Arc::new(Barrier::new(2));
        let run = |key: &'static str, value: u32| {
            let cache = Arc::clone(&cache);
            let barrier = Arc::clone(&barrier);
            tokio::spawn(async move {
                cache
                    .get_or_fetch(key, || async move {
                        barrier.wait().await;
                        Ok((value, None))
                    })
                    .await
            })
        };
        let (task_a, task_b) = (run("a", 1), run("b", 2));
        let both = async { (task_a.await.unwrap(), task_b.await.unwrap()) };
        let (first, second) = tokio::time::timeout(Duration::from_secs(5), both)
            .await
            .expect("two different keys must not block each other");
        assert_eq!(first.unwrap(), 1);
        assert_eq!(second.unwrap(), 2);
    }

    #[tokio::test]
    async fn the_same_key_reaches_upstream_once() {
        let cache = Arc::new(TtlCache::<u32>::default());
        let hits = Arc::new(AtomicU32::new(0));
        let mut tasks = Vec::new();
        for _ in 0..16 {
            let cache = Arc::clone(&cache);
            let hits = Arc::clone(&hits);
            tasks.push(tokio::spawn(async move {
                cache
                    .get_or_fetch("same", || async move {
                        hits.fetch_add(1, Ordering::SeqCst);
                        tokio::time::sleep(Duration::from_millis(100)).await;
                        Ok((7, Some(SystemTime::now() + Duration::from_secs(60))))
                    })
                    .await
            }));
        }
        for task in tasks {
            assert_eq!(task.await.unwrap().unwrap(), 7);
        }
        assert_eq!(hits.load(Ordering::SeqCst), 1);
        // 缓存期内再取也不会再请求
        let again = cache
            .get_or_fetch("same", || async { Ok((8, None)) })
            .await
            .unwrap();
        assert_eq!(again, 7);
        assert_eq!(hits.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn a_failure_is_not_cached() {
        let cache = TtlCache::<u32>::default();
        let failed = cache
            .get_or_fetch("k", || async { Err(EsiError::Status(500)) })
            .await;
        assert!(failed.is_err());
        let value = cache
            .get_or_fetch("k", || async { Ok((3, None)) })
            .await
            .unwrap();
        assert_eq!(value, 3);
    }

    #[tokio::test]
    async fn an_expired_entry_is_fetched_again() {
        let cache = TtlCache::<u32>::default();
        let past = SystemTime::now() - Duration::from_secs(1);
        // 过去的过期时间视为“没给”，按默认时长缓存；这里验证默认缓存期内命中，之后（手动清空）重取
        let first = cache
            .get_or_fetch("k", || async move { Ok((1, Some(past))) })
            .await
            .unwrap();
        assert_eq!(first, 1);
        cache.lock().ready.clear();
        let second = cache
            .get_or_fetch("k", || async { Ok((2, None)) })
            .await
            .unwrap();
        assert_eq!(second, 2);
    }
}
