//! 带过期时间的小缓存：按 key 合并并发。锁只在查表 / 写表时持有，
//! 同一个 key 的并发请求等同一个上游结果，不同 key 的慢请求可以同时进行。

use std::collections::HashMap;
use std::future::Future;
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, SystemTime};

use tokio::sync::{Mutex, Notify};

use crate::esi::EsiError;

/// ESI 没给 Expires 时的缓存时长。
const DEFAULT_TTL: Duration = Duration::from_secs(300);
const MAX_ENTRIES: usize = 20_000;

#[derive(Clone)]
struct Entry<T> {
    expires: SystemTime,
    value: T,
}

struct Inflight<T> {
    result: StdMutex<Option<Result<Entry<T>, EsiError>>>,
    notify: Notify,
}

impl<T> Inflight<T> {
    fn new() -> Self {
        Self {
            result: StdMutex::new(None),
            notify: Notify::new(),
        }
    }
}

struct CacheState<T> {
    entries: HashMap<String, Entry<T>>,
    inflight: HashMap<String, Arc<Inflight<T>>>,
}

pub struct TtlCache<T> {
    state: Mutex<CacheState<T>>,
}

impl<T: Clone> Default for TtlCache<T> {
    fn default() -> Self {
        Self {
            state: Mutex::new(CacheState {
                entries: HashMap::new(),
                inflight: HashMap::new(),
            }),
        }
    }
}

impl<T: Clone> TtlCache<T> {
    pub async fn get_or_fetch<F, Fut>(&self, key: &str, fetch: F) -> Result<T, EsiError>
    where
        F: FnOnce() -> Fut,
        Fut: Future<Output = Result<(T, Option<SystemTime>), EsiError>>,
    {
        let now = SystemTime::now();
        let (inflight, waiter) = {
            let mut state = self.state.lock().await;
            if let Some(entry) = state.entries.get(key) {
                if entry.expires > now {
                    return Ok(entry.value.clone());
                }
            }
            if let Some(existing) = state.inflight.get(key) {
                (Arc::clone(existing), true)
            } else {
                let created = Arc::new(Inflight::new());
                state.inflight.insert(key.to_owned(), Arc::clone(&created));
                (created, false)
            }
        };

        if waiter {
            loop {
                let notified = inflight.notify.notified();
                tokio::pin!(notified);
                // 先注册再检查，避免检查与通知之间的竞态
                notified.as_mut().enable();
                if let Some(result) = inflight.result.lock().expect("inflight result").clone() {
                    return result.map(|entry| entry.value);
                }
                notified.await;
            }
        }

        let result = match fetch().await {
            Ok((value, expires)) => {
                let now = SystemTime::now();
                let expires = expires
                    .filter(|time| *time > now)
                    .unwrap_or(now + DEFAULT_TTL);
                let entry = Entry {
                    expires,
                    value: value.clone(),
                };
                let mut state = self.state.lock().await;
                if state.entries.len() >= MAX_ENTRIES {
                    state.entries.retain(|_, item| item.expires > now);
                    if state.entries.len() >= MAX_ENTRIES {
                        state.entries.clear();
                    }
                }
                state.entries.insert(key.to_owned(), entry.clone());
                state.inflight.remove(key);
                Ok(entry)
            }
            Err(error) => {
                self.state.lock().await.inflight.remove(key);
                Err(error)
            }
        };
        *inflight.result.lock().expect("inflight result") = Some(result.clone());
        inflight.notify.notify_waiters();
        result.map(|entry| entry.value)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    fn ok(value: &str) -> Result<(String, Option<SystemTime>), EsiError> {
        Ok((value.to_owned(), None))
    }

    #[tokio::test]
    async fn different_keys_fetch_concurrently() {
        let cache = Arc::new(TtlCache::<String>::default());
        let started = Arc::new(AtomicUsize::new(0));
        let barrier = Arc::new(tokio::sync::Barrier::new(2));
        let a = {
            let cache = Arc::clone(&cache);
            let started = Arc::clone(&started);
            let barrier = Arc::clone(&barrier);
            tokio::spawn(async move {
                cache
                    .get_or_fetch("a", move || async move {
                        started.fetch_add(1, Ordering::SeqCst);
                        barrier.wait().await;
                        ok("A")
                    })
                    .await
            })
        };
        let b = {
            let cache = Arc::clone(&cache);
            let started = Arc::clone(&started);
            let barrier = Arc::clone(&barrier);
            tokio::spawn(async move {
                cache
                    .get_or_fetch("b", move || async move {
                        started.fetch_add(1, Ordering::SeqCst);
                        barrier.wait().await;
                        ok("B")
                    })
                    .await
            })
        };
        let (ra, rb) = tokio::time::timeout(Duration::from_secs(2), async {
            (a.await.unwrap(), b.await.unwrap())
        })
        .await
        .expect("different keys must not be serialized");
        assert_eq!(ra.unwrap(), "A");
        assert_eq!(rb.unwrap(), "B");
        assert_eq!(started.load(Ordering::SeqCst), 2);
    }

    #[tokio::test]
    async fn same_key_fetches_once() {
        let cache = Arc::new(TtlCache::<String>::default());
        let calls = Arc::new(AtomicUsize::new(0));
        let mut tasks = Vec::new();
        for _ in 0..8 {
            let cache = Arc::clone(&cache);
            let calls = Arc::clone(&calls);
            tasks.push(tokio::spawn(async move {
                cache
                    .get_or_fetch("same", move || async move {
                        calls.fetch_add(1, Ordering::SeqCst);
                        tokio::time::sleep(Duration::from_millis(30)).await;
                        ok("V")
                    })
                    .await
            }));
        }
        for task in tasks {
            assert_eq!(task.await.unwrap().unwrap(), "V");
        }
        assert_eq!(calls.load(Ordering::SeqCst), 1);
    }
}
