//! 存在本机的文件。总大小有上限，超过就先删最久没用的。
//!
//! 文件名就是内容哈希，不会过期；gzip 的加后缀 `.gz`。最近使用时间记在内存里，
//! 每天最多写一次到文件的修改时间，重启后按它排。

use std::collections::HashMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime};

use crate::upstream::Blob;

const GZIP: &str = ".gz";
const PART: &str = ".part";
/// 最近使用时间过了这么久才写回文件。
const TOUCH_AFTER: Duration = Duration::from_secs(24 * 3600);

struct Entry {
    size: u64,
    gzip: bool,
    used: SystemTime,
    /// 文件上记的时间
    touched: SystemTime,
}

#[derive(Default)]
struct Kept {
    entries: HashMap<String, Entry>,
    bytes: u64,
}

pub struct FileStore {
    root: PathBuf,
    max_bytes: u64,
    kept: Mutex<Kept>,
}

fn scan(root: &Path) -> Kept {
    let mut kept = Kept::default();
    let folders = std::fs::read_dir(root).into_iter().flatten().flatten();
    for folder in folders.filter(|entry| entry.path().is_dir()) {
        let files = std::fs::read_dir(folder.path())
            .into_iter()
            .flatten()
            .flatten();
        for file in files {
            let name = file.file_name().to_string_lossy().into_owned();
            if name.ends_with(PART) {
                // 上次没写完的
                let _ = std::fs::remove_file(file.path());
                continue;
            }
            let Ok(info) = file.metadata() else { continue };
            let used = info.modified().unwrap_or(SystemTime::UNIX_EPOCH);
            let key = format!(
                "{}/{}",
                folder.file_name().to_string_lossy(),
                name.trim_end_matches(GZIP)
            );
            kept.bytes += info.len();
            kept.entries.insert(
                key,
                Entry {
                    size: info.len(),
                    gzip: name.ends_with(GZIP),
                    used,
                    touched: used,
                },
            );
        }
    }
    kept
}

impl FileStore {
    pub fn open(root: PathBuf, max_bytes: u64) -> Self {
        let kept = Mutex::new(scan(&root));
        Self {
            root,
            max_bytes,
            kept,
        }
    }

    fn kept(&self) -> MutexGuard<'_, Kept> {
        self.kept.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn path(&self, key: &str, gzip: bool) -> PathBuf {
        self.root
            .join(format!("{key}{}", if gzip { GZIP } else { "" }))
    }

    /// 文件数和总字节数。
    pub fn totals(&self) -> (usize, u64) {
        let kept = self.kept();
        (kept.entries.len(), kept.bytes)
    }

    pub fn get(&self, key: &str) -> Option<Blob> {
        let now = SystemTime::now();
        let (gzip, touch) = {
            let mut kept = self.kept();
            let entry = kept.entries.get_mut(key)?;
            entry.used = now;
            let touch = now
                .duration_since(entry.touched)
                .is_ok_and(|age| age > TOUCH_AFTER);
            if touch {
                entry.touched = now;
            }
            (entry.gzip, touch)
        };
        let path = self.path(key, gzip);
        match std::fs::read(&path) {
            Ok(body) => {
                if touch {
                    let _ = std::fs::File::options()
                        .write(true)
                        .open(&path)
                        .and_then(|file| file.set_modified(now));
                }
                Some(Blob { body, gzip })
            }
            Err(error) => {
                // 被人手动删了：当作没有，重新下载
                tracing::warn!(target: "models", key, %error, "cannot read a kept file");
                let mut kept = self.kept();
                if let Some(entry) = kept.entries.remove(key) {
                    kept.bytes -= entry.size;
                }
                None
            }
        }
    }

    /// 先写临时文件再改名，读的人看不到写了一半的。
    pub fn put(&self, key: &str, blob: &Blob) -> io::Result<()> {
        let path = self.path(key, blob.gzip);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let part = self.root.join(format!("{key}{PART}"));
        std::fs::write(&part, &blob.body)?;
        std::fs::rename(&part, &path)?;
        let now = SystemTime::now();
        let size = blob.body.len() as u64;
        let dropped = {
            let mut kept = self.kept();
            let entry = Entry {
                size,
                gzip: blob.gzip,
                used: now,
                touched: now,
            };
            if let Some(old) = kept.entries.insert(key.to_owned(), entry) {
                kept.bytes -= old.size;
            }
            kept.bytes += size;
            self.oldest(&mut kept, key)
        };
        for (key, gzip) in dropped {
            if let Err(error) = std::fs::remove_file(self.path(&key, gzip)) {
                tracing::warn!(target: "models", key, %error, "cannot remove a kept file");
            }
        }
        Ok(())
    }

    /// 超过上限时挑出要删的，一次腾出一成，免得每存一个就排一次。
    fn oldest(&self, kept: &mut Kept, newest: &str) -> Vec<(String, bool)> {
        if kept.bytes <= self.max_bytes {
            return Vec::new();
        }
        let mut order: Vec<(SystemTime, String)> = kept
            .entries
            .iter()
            .filter(|(key, _)| *key != newest)
            .map(|(key, entry)| (entry.used, key.clone()))
            .collect();
        order.sort();
        let goal = self.max_bytes / 10 * 9;
        let mut dropped = Vec::new();
        for (_, key) in order {
            if kept.bytes <= goal {
                break;
            }
            if let Some(entry) = kept.entries.remove(&key) {
                kept.bytes -= entry.size;
                dropped.push((key, entry.gzip));
            }
        }
        dropped
    }
}
