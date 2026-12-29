//! 清单和文件的读取：清单每天看一次游戏版本，文件用到才下载，同一个文件同时只下载一次。

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, PoisonError, RwLock};
use std::time::{Duration, Instant};

use crate::files::FileStore;
use crate::index::Index;
use crate::shrink::shrink;
use crate::upstream::{Blob, Upstream};

/// `index.rs` 收的目录变了就换个名字：同一个游戏版本存下的旧清单缺新目录，不能接着用。
const INDEX_FILE: &str = "index-v2-";
const OLD_INDEX_FILE: &str = "index-";
/// 读清单失败后，用户的请求多久内不再触发下载。
const INDEX_RETRY: Duration = Duration::from_secs(30);
/// 下载失败的文件多久内不再重试。
const FILE_RETRY: Duration = Duration::from_secs(15);

#[derive(Debug, PartialEq, Eq)]
pub enum FileError {
    /// 不在清单里
    NotFound,
    /// 这个客户端短时间内要下载的太多
    Limited,
    Unavailable,
}

#[derive(Default)]
struct Stats {
    hits: AtomicU64,
    downloads: AtomicU64,
    downloaded_bytes: AtomicU64,
    errors: AtomicU64,
}

type Lock = Arc<tokio::sync::Mutex<()>>;

pub struct ModelsService {
    upstream: Upstream,
    root: PathBuf,
    files: Arc<FileStore>,
    index: RwLock<Option<Arc<Index>>>,
    /// 上一个版本的清单：游戏刚更新时，开着的页面还在要旧文件
    previous: RwLock<Option<Arc<Index>>>,
    index_lock: tokio::sync::Mutex<()>,
    index_failed: Mutex<Option<Instant>>,
    shrink_lock: tokio::sync::Mutex<()>,
    locks: Mutex<HashMap<String, Lock>>,
    failed: Mutex<HashMap<String, Instant>>,
    pub limiter: Limiter,
    stats: Stats,
}

fn lock<T>(value: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    value.lock().unwrap_or_else(PoisonError::into_inner)
}

/// 每个客户端每分钟最多触发多少次下载；已经存在本机的不算。
pub struct Limiter {
    per_minute: u32,
    hits: Mutex<HashMap<String, (Instant, u32)>>,
}

impl Limiter {
    pub fn new(per_minute: u32) -> Self {
        Self {
            per_minute,
            hits: Mutex::new(HashMap::new()),
        }
    }

    pub fn allow(&self, client: &str) -> bool {
        const MINUTE: Duration = Duration::from_secs(60);
        let mut hits = lock(&self.hits);
        if hits.len() > 10_000 {
            hits.retain(|_, (since, _)| since.elapsed() < MINUTE);
        }
        let entry = hits
            .entry(client.to_owned())
            .or_insert_with(|| (Instant::now(), 0));
        if entry.0.elapsed() >= MINUTE {
            *entry = (Instant::now(), 0);
        }
        entry.1 += 1;
        entry.1 <= self.per_minute
    }
}

/// 一艘大船约一百多个文件，一分钟内连看几艘也够用。
const DOWNLOADS_PER_MINUTE: u32 = 1200;

/// 上次存下的清单。
fn saved_index(root: &Path) -> Option<Index> {
    let build = std::fs::read_dir(root)
        .ok()?
        .flatten()
        .filter_map(|entry| {
            entry
                .file_name()
                .to_str()?
                .strip_prefix(INDEX_FILE)?
                .strip_suffix(".txt")?
                .parse::<u64>()
                .ok()
        })
        .max()?
        .to_string();
    let text = std::fs::read_to_string(root.join(format!("{INDEX_FILE}{build}.txt"))).ok()?;
    let index = Index::parse(&build, &text);
    (!index.is_empty()).then_some(index)
}

impl ModelsService {
    pub fn new(upstream: Upstream, root: &Path, max_bytes: u64) -> Self {
        Self {
            upstream,
            root: root.to_owned(),
            files: Arc::new(FileStore::open(root.join("files"), max_bytes)),
            index: RwLock::new(saved_index(root).map(Arc::new)),
            previous: RwLock::new(None),
            index_lock: tokio::sync::Mutex::new(()),
            index_failed: Mutex::new(None),
            shrink_lock: tokio::sync::Mutex::new(()),
            locks: Mutex::new(HashMap::new()),
            failed: Mutex::new(HashMap::new()),
            limiter: Limiter::new(DOWNLOADS_PER_MINUTE),
            stats: Stats::default(),
        }
    }

    pub fn current(&self) -> Option<Arc<Index>> {
        self.index
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    /// 看一次游戏版本，变了就换清单。失败时旧的照用。
    pub async fn refresh(&self) -> Result<(), String> {
        let _guard = self.index_lock.lock().await;
        self.update().await
    }

    /// 要先拿着 `index_lock`
    async fn update(&self) -> Result<(), String> {
        let build = self.upstream.build().await?;
        let old = self.current();
        if old.as_ref().is_some_and(|index| index.build == build) {
            return Ok(());
        }
        let text = self.upstream.resource_index(&build).await?;
        let index = Index::parse(&build, &text);
        if index.is_empty() {
            return Err("the resource list has no model files".to_owned());
        }
        if let Err(error) = self.save(&index, old.as_deref()) {
            tracing::warn!(target: "models", %error, "cannot save the resource list");
        }
        tracing::info!(target: "models", build, files = index.len(), "resource list updated");
        *self.index.write().unwrap_or_else(PoisonError::into_inner) = Some(Arc::new(index));
        *self
            .previous
            .write()
            .unwrap_or_else(PoisonError::into_inner) = old;
        Ok(())
    }

    fn save(&self, index: &Index, old: Option<&Index>) -> std::io::Result<()> {
        let path = |build: &str| self.root.join(format!("{INDEX_FILE}{build}.txt"));
        std::fs::create_dir_all(&self.root)?;
        let part = self.root.join("index.part");
        std::fs::write(&part, index.to_text())?;
        std::fs::rename(&part, path(&index.build))?;
        if let Some(old) = old {
            let _ = std::fs::remove_file(path(&old.build));
        }
        // 上一种名字的留着没用
        for entry in std::fs::read_dir(&self.root)?.flatten() {
            let name = entry.file_name();
            let outdated = name.to_str().is_some_and(|name| {
                name.starts_with(OLD_INDEX_FILE) && !name.starts_with(INDEX_FILE)
            });
            if outdated {
                let _ = std::fs::remove_file(entry.path());
            }
        }
        Ok(())
    }

    /// 清单；还没有时现在就读一次。
    pub async fn index(&self) -> Option<Arc<Index>> {
        if let Some(index) = self.current() {
            return Some(index);
        }
        let _guard = self.index_lock.lock().await;
        if let Some(index) = self.current() {
            return Some(index);
        }
        if lock(&self.index_failed).is_some_and(|at| at.elapsed() < INDEX_RETRY) {
            return None;
        }
        if let Err(error) = self.update().await {
            tracing::warn!(target: "models", %error, "cannot read the resource list");
            *lock(&self.index_failed) = Some(Instant::now());
        }
        self.current()
    }

    async fn kept(&self, path: &str) -> Option<Blob> {
        let files = Arc::clone(&self.files);
        let key = path.to_owned();
        tokio::task::spawn_blocking(move || files.get(&key))
            .await
            .ok()
            .flatten()
    }

    fn listed(&self, index: Option<&Index>, path: &str) -> bool {
        index.is_some_and(|index| index.has(path))
            || self
                .previous
                .read()
                .unwrap_or_else(PoisonError::into_inner)
                .as_ref()
                .is_some_and(|index| index.has(path))
    }

    /// 按下载路径取一个文件；`path` 要先过 `is_download_path`。
    pub async fn file(&self, path: &str, client: &str) -> Result<Blob, FileError> {
        if let Some(blob) = self.kept(path).await {
            self.stats.hits.fetch_add(1, Ordering::Relaxed);
            return Ok(blob);
        }
        let index = self.index().await;
        if !self.listed(index.as_deref(), path) {
            return Err(if index.is_some() {
                FileError::NotFound
            } else {
                FileError::Unavailable
            });
        }
        if !self.limiter.allow(client) {
            return Err(FileError::Limited);
        }
        let own = Arc::clone(lock(&self.locks).entry(path.to_owned()).or_default());
        let result = {
            let _guard = own.lock().await;
            self.download(path).await
        };
        // 没有别人在等才去掉：表里一份，这里一份
        let mut locks = lock(&self.locks);
        if Arc::strong_count(&own) <= 2 {
            locks.remove(path);
        }
        result
    }

    /// 贴图去掉比 `max` 大的几级；缩好的也存在本机。不是贴图、本来就不大的和 `file` 一样。
    pub async fn small(&self, path: &str, max: u32, client: &str) -> Result<Blob, FileError> {
        let key = format!("{path}-{max}");
        if let Some(blob) = self.kept(&key).await {
            self.stats.hits.fetch_add(1, Ordering::Relaxed);
            return Ok(blob);
        }
        let whole = self.file(path, client).await?;
        // 解压再压缩要占不少内存，一次只做一张
        let _guard = self.shrink_lock.lock().await;
        if let Some(blob) = self.kept(&key).await {
            return Ok(blob);
        }
        let files = Arc::clone(&self.files);
        tokio::task::spawn_blocking(move || {
            let Some(small) = shrink(&whole, max) else {
                return whole;
            };
            if let Err(error) = files.put(&key, &small) {
                tracing::warn!(target: "models", %error, "cannot keep a smaller texture");
            }
            small
        })
        .await
        .map_err(|_| FileError::Unavailable)
    }

    async fn download(&self, path: &str) -> Result<Blob, FileError> {
        // 等锁的时候可能别人已经下载好了，或刚刚失败过
        if let Some(blob) = self.kept(path).await {
            self.stats.hits.fetch_add(1, Ordering::Relaxed);
            return Ok(blob);
        }
        {
            let mut failed = lock(&self.failed);
            failed.retain(|_, at| at.elapsed() < FILE_RETRY);
            if failed.contains_key(path) {
                return Err(FileError::Unavailable);
            }
        }
        let blob = match self.upstream.file(path).await {
            Ok(blob) => blob,
            Err(error) => {
                self.stats.errors.fetch_add(1, Ordering::Relaxed);
                tracing::warn!(target: "models", %error, "cannot download a client file");
                lock(&self.failed).insert(path.to_owned(), Instant::now());
                return Err(FileError::Unavailable);
            }
        };
        self.stats.downloads.fetch_add(1, Ordering::Relaxed);
        self.stats
            .downloaded_bytes
            .fetch_add(blob.body.len() as u64, Ordering::Relaxed);
        let files = Arc::clone(&self.files);
        let key = path.to_owned();
        let (blob, saved) = tokio::task::spawn_blocking(move || {
            let saved = files.put(&key, &blob);
            (blob, saved)
        })
        .await
        .map_err(|_| FileError::Unavailable)?;
        // 存不下来（磁盘满）也照样给
        if let Err(error) = saved {
            tracing::warn!(target: "models", %error, "cannot keep a client file");
        }
        Ok(blob)
    }

    pub fn status(&self) -> serde_json::Value {
        let index = self.current();
        let (files, bytes) = self.files.totals();
        let load = |counter: &AtomicU64| counter.load(Ordering::Relaxed);
        serde_json::json!({
            "build": index.as_ref().map(|index| index.build.clone()),
            "listed": index.as_ref().map(|index| index.len()),
            "files": files,
            "bytes": bytes,
            "hits": load(&self.stats.hits),
            "downloads": load(&self.stats.downloads),
            "downloadedBytes": load(&self.stats.downloaded_bytes),
            "errors": load(&self.stats.errors),
        })
    }
}
