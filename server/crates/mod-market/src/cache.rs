//! 带过期时间的小缓存：按 key 合并并发。锁只在查表 / 写表时持有，
//! 同一个 key 的并发请求等同一个上游结果，不同 key 的慢请求可以同时进行。
//! 使用取消安全的 `OnceCell`：首个请求被取消时单元格保持未初始化，后续请求会重新发起上游请求。

use std::collections::HashMap;
use std::future::Future;
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use tokio::sync::{Mutex, OnceCell};

use crate::esi::EsiError;

/// ESI 没给 Expires 时的缓存时长。
const DEFAULT_TTL: Duration = Duration::from_secs(300);
const MAX_ENTRIES: usize = 20_000;

#[derive(Clone)]
struct Entry<T> {
    expires: SystemTime,
    value: T,
}

type Inflight<T> = Arc<OnceCell<Result<Entry<T>, EsiError>>>;

struct CacheState<T> {
    entries: HashMap<String, Entry<T>>,
    inflight: HashMap<String, Inflight<T>>,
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
        let cell = {
            let mut state = self.state.lock().await;
            if let Some(entry) = state.entries.get(key) {
                if entry.expires > now {
                    return Ok(entry.value.clone());
                }
            }
            Arc::clone(
                state
                    .inflight
                    .entry(key.to_owned())
                    .or_insert_with(|| Arc::new(OnceCell::new())),
            )
        };

        let key_owned = key.to_owned();
        let cell_ref = Arc::clone(&cell);
        let result = cell
            .get_or_init(|| async {
                // `fetch` 只被真正的初始化者调用一次；如果初始化 future 被丢弃，OnceCell 回到未初始化，
                // 后续请求会用自己的 `fetch` 重新初始化，不会让这个 key 永久卡住。
                match fetch().await {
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
                        state.entries.insert(key_owned.clone(), entry.clone());
                        if state
                            .inflight
                            .get(&key_owned)
                            .is_some_and(|current| Arc::ptr_eq(current, &cell_ref))
                        {
                            state.inflight.remove(&key_owned);
                        }
                        Ok(entry)
                    }
                    Err(error) => {
                        let mut state = self.state.lock().await;
                        if state
                            .inflight
                            .get(&key_owned)
                            .is_some_and(|current| Arc::ptr_eq(current, &cell_ref))
                        {
                            state.inflight.remove(&key_owned);
                        }
                        Err(error)
                    }
                }
            })
            .await
            .clone();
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

    #[tokio::test]
    async fn cancelled_leader_does_not_wedge_the_key() {
        let cache = Arc::new(TtlCache::<String>::default());
        let (started_tx, started_rx) = tokio::sync::oneshot::channel();
        let leader = {
            let cache = Arc::clone(&cache);
            tokio::spawn(async move {
                cache
                    .get_or_fetch("key", move || async move {
                        let _ = started_tx.send(());
                        std::future::pending::<Result<(String, Option<SystemTime>), EsiError>>()
                            .await
                    })
                    .await
            })
        };
        started_rx.await.expect("leader started");
        leader.abort();
        let _ = leader.await;
        let fresh = tokio::time::timeout(
            Duration::from_secs(2),
            cache.get_or_fetch("key", || async { ok("fresh") }),
        )
        .await
        .expect("cancelled leader must not wedge the cache key")
        .unwrap();
        assert_eq!(fresh, "fresh");
    }
}
