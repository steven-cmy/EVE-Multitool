//! 调用图标生成器（TurtleTools `eveicongenerator`，源码在 `server/vendor/turtletools`）。
//!
//! 一次完整生成：四个风格各跑一遍，共用同一份下载缓存（约 360 MB，只下图标相关的文件和静态数据表）；
//! 后几个风格不再下载。生成的服务包放在工作目录，导入图标仓库之后清掉。

use std::path::{Path, PathBuf};
use std::time::Duration;

use tokio::process::Command;

const UTILITY_LIST: &str = include_str!("utility-list.txt");
/// 单个风格最长跑多久。
const RUN_TIMEOUT: Duration = Duration::from_secs(2 * 3600);

/// (风格, 生成器参数, 是否同时导出蓝图图层)
const RECIPES: [(&str, &[&str], bool); 4] = [
    ("new", &[], false),
    ("old", &["--old_overlays"], false),
    ("bonus", &["--module_overlays", "--clone_overlays"], false),
    ("clean", &["--external_overlays"], true),
];

#[derive(Clone)]
pub struct Generator {
    pub program: String,
    pub user_agent: String,
    /// 下载缓存和中间文件。
    pub work: PathBuf,
}

impl Generator {
    pub fn bundles_dir(&self) -> PathBuf {
        self.work.join("bundles")
    }

    /// 某个风格的命令行参数（测试用）。
    pub fn args(&self, style: &str, flags: &[&str], utility: bool) -> Vec<String> {
        let mut args: Vec<String> = vec![
            "--silent".into(),
            "-l".into(),
            self.work
                .join(format!("log-{style}.txt"))
                .display()
                .to_string(),
            "--user_agent".into(),
            self.user_agent.clone(),
            "--no_purge".into(),
            "-c".into(),
            self.work.join("cache").display().to_string(),
            "-i".into(),
            self.work.join("icons").display().to_string(),
        ];
        args.extend(flags.iter().map(|flag| (*flag).to_owned()));
        args.extend([
            "multi".into(),
            "--service_bundle".into(),
            self.bundles_dir()
                .join(format!("{style}.zip"))
                .display()
                .to_string(),
        ]);
        if utility {
            args.extend([
                "--utility_icons".into(),
                self.bundles_dir()
                    .join("blueprint-assets.zip")
                    .display()
                    .to_string(),
                "--utility_listfile".into(),
                self.work.join("utility-list.txt").display().to_string(),
            ]);
        }
        args
    }

    /// 生成四个风格的服务包和蓝图图层包，放在 `bundles_dir()`。
    pub async fn run(&self) -> Result<PathBuf, String> {
        tokio::fs::create_dir_all(self.bundles_dir())
            .await
            .map_err(|error| error.to_string())?;
        tokio::fs::write(self.work.join("utility-list.txt"), UTILITY_LIST)
            .await
            .map_err(|error| error.to_string())?;
        for (style, flags, utility) in RECIPES {
            tracing::info!(style, "generating icon style");
            let mut command = Command::new(&self.program);
            command
                .args(self.args(style, flags, utility))
                // 生成器把静态数据表缓存在相对路径 ./cache/sde 下，所以必须在工作目录里运行
                .current_dir(&self.work)
                .kill_on_drop(true)
                .stdin(std::process::Stdio::null());
            let output = tokio::time::timeout(RUN_TIMEOUT, command.output())
                .await
                .map_err(|_| format!("{style}: generator timed out"))?
                .map_err(|error| format!("{style}: cannot start {}: {error}", self.program))?;
            if !output.status.success() {
                let tail: String = String::from_utf8_lossy(&output.stderr)
                    .lines()
                    .rev()
                    .take(5)
                    .collect::<Vec<_>>()
                    .into_iter()
                    .rev()
                    .collect::<Vec<_>>()
                    .join(" | ");
                return Err(format!(
                    "{style}: generator exited with {}: {tail}",
                    output.status
                ));
            }
        }
        Ok(self.bundles_dir())
    }

    /// 导入之后清理：服务包和生成器自己的图标缓存可以删（图标已按哈希存进仓库），
    /// 下载缓存保留，下一个版本只需要补下变了的文件。
    pub async fn clean_up(&self) {
        let _ = tokio::fs::remove_dir_all(self.bundles_dir()).await;
        let _ = tokio::fs::remove_dir_all(self.work.join("icons")).await;
    }
}

pub fn work_dir(root: &Path) -> PathBuf {
    root.join("work")
}
