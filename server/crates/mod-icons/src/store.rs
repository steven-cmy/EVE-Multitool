//! 运行目录里的图标仓库：只增不删，写入先写临时文件再改名。

use std::collections::HashSet;
use std::io;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone)]
pub struct Store {
    root: PathBuf,
}

impl Store {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into() }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn path(&self, key: &str) -> PathBuf {
        self.root.join(key)
    }

    pub fn exists(&self, key: &str) -> bool {
        self.path(key).is_file()
    }

    pub fn get(&self, key: &str) -> io::Result<Option<Vec<u8>>> {
        match std::fs::read(self.path(key)) {
            Ok(bytes) => Ok(Some(bytes)),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error),
        }
    }

    /// 原子写入：同目录的临时文件写完再改名，读的人看不到写了一半的文件。
    pub fn put(&self, key: &str, bytes: &[u8]) -> io::Result<()> {
        let target = self.path(key);
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let temporary = target.with_extension("tmp-write");
        std::fs::write(&temporary, bytes)?;
        std::fs::rename(&temporary, &target)
    }

    /// 只在内容不同时写；返回是否写了。
    pub fn put_if_changed(&self, key: &str, bytes: &[u8]) -> io::Result<bool> {
        if self.get(key)?.as_deref() == Some(bytes) {
            return Ok(false);
        }
        self.put(key, bytes)?;
        Ok(true)
    }

    /// 某个前缀下已有的文件名。
    pub fn list(&self, prefix: &str) -> HashSet<String> {
        std::fs::read_dir(self.path(prefix))
            .map(|entries| {
                entries
                    .filter_map(Result::ok)
                    .filter_map(|entry| entry.file_name().into_string().ok())
                    .collect()
            })
            .unwrap_or_default()
    }
}
