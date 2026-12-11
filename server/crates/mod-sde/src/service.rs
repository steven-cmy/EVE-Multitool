//! 按需读取、过期再取的缓存逻辑。
//!
//! - 新鲜度：条目记着取它时那张表的 `version`；索引里这张表的 version 没变就一直有效
//!   （release 换了但这张表没变，不用重新取）。索引本身最多每 5 分钟（CCP 给 `latest` 的缓存时间）刷新一次；
//! - 过期的条目先原样返回，同时在后台带 `If-None-Match` 重新校验（304 就只更新版本号）；
//! - 上游出错、被限流时继续用旧数据；没有旧数据才报错；
//! - 同一个 key 的并发请求合并成一次上游请求；取不到的 id（404）短期记在内存里，不进库；
//! - 上游失败后同一个 key 短时间内不再重试。

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant};

use tracing::{debug, info, warn};

use crate::store::{Entry, SdeStore};
use crate::upstream::{Fetched, Index, SdeUpstream, UpstreamError, Wait};

/// 索引的缓存时间：CCP 给 `latest` 的 `max-age=300`。
const INDEX_TTL: Duration = Duration::from_secs(300);
/// 刷新索引失败后多久再试。
const INDEX_RETRY: Duration = Duration::from_secs(30);
/// 取不到（404）的缓存时间：CCP 给 404 的 `max-age=60`。
const NEGATIVE_TTL: Duration = Duration::from_secs(60);
const NEGATIVE_MAX: usize = 10_000;
/// 上游失败后同一个 key 不再重试的时间。
const FAILURE_BACKOFF: Duration = Duration::from_secs(15);
/// 404 时索引至少过了这么久才重新取一次，用来发现“release 已经换了”。
const RECHECK_INDEX_AFTER: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum Key {
    Record { table: &'static str, id: u32 },
    Table { table: &'static str },
}

impl Key {
    pub fn table(&self) -> &'static str {
        match self {
            Self::Record { table, .. } | Self::Table { table } => table,
        }
    }

    fn storage(&self) -> String {
        match self {
            Self::Record { table, id } => format!("{table}/{id}"),
            Self::Table { table } => (*table).to_owned(),
        }
    }

    /// 闸门里的路由键（不含 release），同一张表的记录共用一个。
    fn route(&self) -> String {
        match self {
            Self::Record { table, .. } => format!("/sde/{table}/{{}}"),
            Self::Table { table } => format!("/sde/{table}"),
        }
    }

    fn path(&self, release: &str) -> String {
        match self {
            Self::Record { table, id } => format!("/{release}/{table}/{id}.json"),
            Self::Table { table } => format!("/{release}/{table}.jsonl"),
        }
    }

    fn jsonl(&self) -> bool {
        matches!(self, Self::Table { .. })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Freshness {
    Hit,
    /// 版本落后了，先给旧的，后台在更新
    Stale,
    Miss,
}

pub struct Served {
    pub body: Arc<Vec<u8>>,
    pub etag: Option<String>,
    pub release: String,
    pub freshness: Freshness,
}

#[derive(Debug)]
pub enum ServeError {
    NotFound,
    /// 上游暂时不可用，建议客户端等这么多秒
    Busy(u64),
    Unavailable,
}

#[derive(Default)]
pub struct Stats {
    pub requests: AtomicU64,
    pub hits: AtomicU64,
    pub stale: AtomicU64,
    pub misses: AtomicU64,
    pub not_found: AtomicU64,
    pub errors: AtomicU64,
    pub upstream_ok: AtomicU64,
    pub upstream_not_modified: AtomicU64,
    pub upstream_not_found: AtomicU64,
    pub upstream_errors: AtomicU64,
    per_table: Mutex<HashMap<&'static str, [u64; 2]>>,
}

impl Stats {
    fn request(&self, table: &'static str) {
        self.requests.fetch_add(1, Ordering::Relaxed);
        self.per_table
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .entry(table)
            .or_default()[0] += 1;
    }

    fn upstream(&self, table: &'static str) {
        self.per_table
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .entry(table)
            .or_default()[1] += 1;
    }

    pub fn snapshot(&self) -> serde_json::Value {
        let load = |counter: &AtomicU64| counter.load(Ordering::Relaxed);
        let mut tables: Vec<(&str, [u64; 2])> = self
            .per_table
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .map(|(name, counts)| (*name, *counts))
            .collect();
        tables.sort_by(|a, b| b.1[0].cmp(&a.1[0]).then(a.0.cmp(b.0)));
        serde_json::json!({
            "requests": load(&self.requests),
            "hits": load(&self.hits),
            "stale": load(&self.stale),
            "misses": load(&self.misses),
            "notFound": load(&self.not_found),
            "errors": load(&self.errors),
            "upstream": {
                "ok": load(&self.upstream_ok),
                "notModified": load(&self.upstream_not_modified),
                "notFound": load(&self.upstream_not_found),
                "errors": load(&self.upstream_errors),
            },
            "byTable": tables.into_iter().map(|(name, counts)| {
                (name.to_owned(), serde_json::json!({ "requests": counts[0], "upstream": counts[1] }))
            }).collect::<serde_json::Map<_, _>>(),
        })
    }
}

pub struct SdeService {
    upstream: SdeUpstream,
    store: SdeStore,
    index: RwLock<Option<Arc<Index>>>,
    index_lock: tokio::sync::Mutex<()>,
    index_ttl: Duration,
    index_failed_at: Mutex<Option<Instant>>,
    index_refreshing: std::sync::atomic::AtomicBool,
    locks: Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>,
    negative: Mutex<HashMap<String, Instant>>,
    failing: Mutex<HashMap<String, (Instant, u64)>>,
    pub stats: Stats,
}

impl SdeService {
    pub fn new(upstream: SdeUpstream, store: SdeStore) -> Arc<Self> {
        Self::with_index_ttl(upstream, store, INDEX_TTL)
    }

    /// 测试里把索引的缓存时间调短。
    pub fn with_index_ttl(
        upstream: SdeUpstream,
        store: SdeStore,
        index_ttl: Duration,
    ) -> Arc<Self> {
        Arc::new(Self {
            index_ttl,
            upstream,
            store,
            index: RwLock::new(None),
            index_lock: tokio::sync::Mutex::new(()),
            index_failed_at: Mutex::new(None),
            index_refreshing: std::sync::atomic::AtomicBool::new(false),
            locks: Mutex::new(HashMap::new()),
            negative: Mutex::new(HashMap::new()),
            failing: Mutex::new(HashMap::new()),
            stats: Stats::default(),
        })
    }

    pub fn upstream(&self) -> &SdeUpstream {
        &self.upstream
    }

    pub fn store(&self) -> &SdeStore {
        &self.store
    }

    pub fn current(&self) -> Option<Arc<Index>> {
        self.index.read().unwrap_or_else(|e| e.into_inner()).clone()
    }

    /// 刷新索引（同一时刻只有一个在取）。失败时保留旧索引。
    async fn refresh_index(&self, wait: Wait, force: bool) -> Option<Arc<Index>> {
        let _guard = self.index_lock.lock().await;
        if let Some(current) = self.current() {
            if !force && current.fetched_at.elapsed() < self.index_ttl {
                return Some(current);
            }
        }
        let failed = *self
            .index_failed_at
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if failed.is_some_and(|at| at.elapsed() < INDEX_RETRY) {
            return self.current();
        }
        self.stats.upstream("(index)");
        match self.upstream.fetch_index(wait).await {
            Ok(index) => {
                self.stats.upstream_ok.fetch_add(1, Ordering::Relaxed);
                let previous = self.current();
                if previous.as_ref().map(|p| p.release.as_str()) != Some(index.release.as_str()) {
                    info!(release = %index.release, "sde release");
                }
                let index = Arc::new(index);
                *self.index.write().unwrap_or_else(|e| e.into_inner()) = Some(Arc::clone(&index));
                *self
                    .index_failed_at
                    .lock()
                    .unwrap_or_else(|e| e.into_inner()) = None;
                Some(index)
            }
            Err(error) => {
                self.stats.upstream_errors.fetch_add(1, Ordering::Relaxed);
                warn!(%error, "sde index refresh failed");
                *self
                    .index_failed_at
                    .lock()
                    .unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
                self.current()
            }
        }
    }

    /// 当前索引：没有就等着取；有但过了 5 分钟就先用着、后台刷新。
    pub async fn index(self: &Arc<Self>) -> Option<Arc<Index>> {
        match self.current() {
            Some(index) => {
                if index.fetched_at.elapsed() >= self.index_ttl
                    && !self.index_refreshing.swap(true, Ordering::AcqRel)
                {
                    let service = Arc::clone(self);
                    tokio::spawn(async move {
                        service.refresh_index(Wait::Background, false).await;
                        service.index_refreshing.store(false, Ordering::Release);
                    });
                }
                Some(index)
            }
            None => self.refresh_index(Wait::User, false).await,
        }
    }

    fn is_fresh(index: Option<&Index>, key: &Key, entry: &Entry) -> bool {
        index.is_none_or(|index| {
            index
                .versions
                .get(key.table())
                .is_none_or(|version| *version == entry.table_version)
        })
    }

    fn negative_hit(&self, storage: &str) -> bool {
        let mut negative = self.negative.lock().unwrap_or_else(|e| e.into_inner());
        match negative.get(storage) {
            Some(at) if at.elapsed() < NEGATIVE_TTL => true,
            Some(_) => {
                negative.remove(storage);
                false
            }
            None => false,
        }
    }

    fn remember_missing(&self, storage: &str) {
        let mut negative = self.negative.lock().unwrap_or_else(|e| e.into_inner());
        if negative.len() >= NEGATIVE_MAX {
            negative.retain(|_, at| at.elapsed() < NEGATIVE_TTL);
            if negative.len() >= NEGATIVE_MAX {
                negative.clear();
            }
        }
        negative.insert(storage.to_owned(), Instant::now());
    }

    fn failure_wait(&self, storage: &str) -> Option<u64> {
        let mut failing = self.failing.lock().unwrap_or_else(|e| e.into_inner());
        match failing.get(storage) {
            Some((at, seconds)) if at.elapsed() < Duration::from_secs(*seconds) => {
                Some(seconds.saturating_sub(at.elapsed().as_secs()).max(1))
            }
            Some(_) => {
                failing.remove(storage);
                None
            }
            None => None,
        }
    }

    fn remember_failure(&self, storage: &str, error: &UpstreamError) {
        let seconds = match error {
            UpstreamError::Busy(seconds) => (*seconds).max(1),
            _ => FAILURE_BACKOFF.as_secs(),
        };
        let mut failing = self.failing.lock().unwrap_or_else(|e| e.into_inner());
        if failing.len() >= NEGATIVE_MAX {
            failing.clear();
        }
        failing.insert(storage.to_owned(), (Instant::now(), seconds));
    }

    fn lock_for(&self, storage: &str) -> Arc<tokio::sync::Mutex<()>> {
        let mut locks = self.locks.lock().unwrap_or_else(|e| e.into_inner());
        if locks.len() > 1024 {
            locks.retain(|_, lock| Arc::strong_count(lock) > 1);
        }
        Arc::clone(locks.entry(storage.to_owned()).or_default())
    }

    async fn load(&self, storage: &str) -> Option<Entry> {
        match self.store.get(storage).await {
            Ok(entry) => entry,
            Err(error) => {
                warn!(%error, "sde cache read failed");
                None
            }
        }
    }

    /// 对外入口。
    pub async fn get(self: &Arc<Self>, key: &Key) -> Result<Served, ServeError> {
        self.stats.request(key.table());
        let result = self.get_inner(key).await;
        let counter = match &result {
            Ok(served) => match served.freshness {
                Freshness::Hit => &self.stats.hits,
                Freshness::Stale => &self.stats.stale,
                Freshness::Miss => &self.stats.misses,
            },
            Err(ServeError::NotFound) => &self.stats.not_found,
            Err(_) => &self.stats.errors,
        };
        counter.fetch_add(1, Ordering::Relaxed);
        result
    }

    async fn get_inner(self: &Arc<Self>, key: &Key) -> Result<Served, ServeError> {
        let storage = key.storage();
        let index = self.index().await;
        let release = |index: &Option<Arc<Index>>| {
            index
                .as_ref()
                .map(|i| i.release.clone())
                .unwrap_or_default()
        };
        if let Some(entry) = self.load(&storage).await {
            if Self::is_fresh(index.as_deref(), key, &entry) {
                return Ok(Served {
                    body: entry.body,
                    etag: entry.etag,
                    release: release(&index),
                    freshness: Freshness::Hit,
                });
            }
            self.spawn_revalidate(key.clone(), entry.clone());
            return Ok(Served {
                body: entry.body,
                etag: entry.etag,
                release: release(&index),
                freshness: Freshness::Stale,
            });
        }
        if self.negative_hit(&storage) {
            return Err(ServeError::NotFound);
        }
        if let Some(seconds) = self.failure_wait(&storage) {
            return Err(ServeError::Busy(seconds));
        }
        let served = self.fetch_and_store(key, Wait::User, None).await?;
        Ok(served)
    }

    fn spawn_revalidate(self: &Arc<Self>, key: Key, entry: Entry) {
        let storage = key.storage();
        let lock = self.lock_for(&storage);
        // 已经有人在取了就不再排队
        if lock.try_lock().is_err() || self.failure_wait(&storage).is_some() {
            return;
        }
        let service = Arc::clone(self);
        tokio::spawn(async move {
            if let Err(error) = service
                .fetch_and_store(&key, Wait::Background, Some(entry))
                .await
            {
                debug!(?error, key = %key.storage(), "sde background refresh did not finish");
            }
        });
    }

    /// 向上游取一次并存库。同一个 key 同时只有一个在取，其余等它取完后直接读库。
    async fn fetch_and_store(
        &self,
        key: &Key,
        wait: Wait,
        existing: Option<Entry>,
    ) -> Result<Served, ServeError> {
        let storage = key.storage();
        let lock = self.lock_for(&storage);
        let _guard = lock.lock().await;
        let index = self.current();

        // 等锁的时候别人可能已经取好了
        if let Some(entry) = self.load(&storage).await {
            if Self::is_fresh(index.as_deref(), key, &entry) {
                return Ok(Served {
                    release: index
                        .as_ref()
                        .map(|i| i.release.clone())
                        .unwrap_or_default(),
                    body: entry.body,
                    etag: entry.etag,
                    freshness: Freshness::Miss,
                });
            }
        }
        if self.negative_hit(&storage) {
            return Err(ServeError::NotFound);
        }
        if let Some(seconds) = self.failure_wait(&storage) {
            return Err(ServeError::Busy(seconds));
        }

        let mut index = match index {
            Some(index) => index,
            None => self
                .refresh_index(wait, false)
                .await
                .ok_or(ServeError::Unavailable)?,
        };
        let etag = existing.as_ref().and_then(|entry| entry.etag.clone());
        for attempt in 0..2 {
            self.stats.upstream(key.table());
            let result = self
                .upstream
                .fetch(
                    &key.path(&index.release),
                    &key.route(),
                    etag.as_deref(),
                    wait,
                    key.jsonl(),
                )
                .await;
            let version = index.versions.get(key.table()).cloned().unwrap_or_default();
            match result {
                Ok(Fetched::Body { body, etag }) => {
                    self.stats.upstream_ok.fetch_add(1, Ordering::Relaxed);
                    if let Err(error) = self
                        .store
                        .put(&storage, &version, etag.as_deref(), &body)
                        .await
                    {
                        warn!(%error, "sde cache write failed");
                    }
                    return Ok(Served {
                        body: Arc::new(body),
                        etag,
                        release: index.release.clone(),
                        freshness: Freshness::Miss,
                    });
                }
                Ok(Fetched::NotModified) => {
                    self.stats
                        .upstream_not_modified
                        .fetch_add(1, Ordering::Relaxed);
                    let Some(entry) = existing else {
                        return Err(ServeError::Unavailable);
                    };
                    if let Err(error) = self.store.revalidate(&storage, &version).await {
                        warn!(%error, "sde cache write failed");
                    }
                    return Ok(Served {
                        body: entry.body,
                        etag: entry.etag,
                        release: index.release.clone(),
                        freshness: Freshness::Hit,
                    });
                }
                Ok(Fetched::NotFound) => {
                    self.stats
                        .upstream_not_found
                        .fetch_add(1, Ordering::Relaxed);
                    // 也可能是 release 已经换了、旧的不再保留：索引不新鲜的话重新取一次再试
                    if attempt == 0 && index.fetched_at.elapsed() >= RECHECK_INDEX_AFTER {
                        if let Some(fresh) = self.refresh_index(wait, true).await {
                            if fresh.release != index.release {
                                index = fresh;
                                continue;
                            }
                        }
                    }
                    self.remember_missing(&storage);
                    return Err(ServeError::NotFound);
                }
                Err(error) => {
                    self.stats.upstream_errors.fetch_add(1, Ordering::Relaxed);
                    warn!(%error, key = %storage, "sde upstream request failed");
                    self.remember_failure(&storage, &error);
                    // 上游有问题时有旧数据就用旧的
                    if let Some(entry) = existing {
                        return Ok(Served {
                            body: entry.body,
                            etag: entry.etag,
                            release: index.release.clone(),
                            freshness: Freshness::Stale,
                        });
                    }
                    return Err(match error {
                        UpstreamError::Busy(seconds) => ServeError::Busy(seconds),
                        _ => ServeError::Unavailable,
                    });
                }
            }
        }
        Err(ServeError::NotFound)
    }
}
