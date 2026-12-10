//! 带过期时间的小缓存；同一时刻只放行一个上游请求，其余的等它结果（合并并发）。

use std::collections::HashMap;
use std::future::Future;
use std::time::{Duration, SystemTime};

use tokio::sync::Mutex;

use crate::esi::EsiError;

/// ESI 没给 Expires 时的缓存时长。
const DEFAULT_TTL: Duration = Duration::from_secs(300);
const MAX_ENTRIES: usize = 20_000;

struct Entry<T> {
    expires: SystemTime,
    value: T,
}

pub struct TtlCache<T> {
    entries: Mutex<HashMap<String, Entry<T>>>,
}

impl<T: Clone> Default for TtlCache<T> {
    fn default() -> Self {
        Self {
            entries: Mutex::new(HashMap::new()),
        }
    }
}

impl<T: Clone> TtlCache<T> {
    pub async fn get_or_fetch<F, Fut>(&self, key: &str, fetch: F) -> Result<T, EsiError>
    where
        F: FnOnce() -> Fut,
        Fut: Future<Output = Result<(T, Option<SystemTime>), EsiError>>,
    {
        let mut entries = self.entries.lock().await;
        let now = SystemTime::now();
        if let Some(entry) = entries.get(key) {
            if entry.expires > now {
                return Ok(entry.value.clone());
            }
        }
        let (value, expires) = fetch().await?;
        if entries.len() >= MAX_ENTRIES {
            entries.retain(|_, entry| entry.expires > now);
            if entries.len() >= MAX_ENTRIES {
                entries.clear();
            }
        }
        let expires = expires
            .filter(|time| *time > now)
            .unwrap_or(now + DEFAULT_TTL);
        entries.insert(
            key.to_owned(),
            Entry {
                expires,
                value: value.clone(),
            },
        );
        Ok(value)
    }
}
