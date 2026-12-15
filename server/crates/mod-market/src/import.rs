//! EVE Ref 每日 Market History 导入任务：每小时取一次 totals.json，只下载最近 3 天里
//! 记录数比本地上次导入时多的日期，流式解压解析；首次启动导入最近 3 天。
//! 失败按指数退避重试，不影响其他模块。

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use bzip2::read::BzDecoder;
use tokio::sync::mpsc;
use tracing::{info, warn};

use crate::history::{parse_history_csv, today_utc, MarketHistoryStore, RegionalAverageRow};
use crate::store::millis;

const RECENT_DAYS: usize = 3;
const BATCH_CHANNEL: usize = 8;
const BASE_RETRY: Duration = Duration::from_secs(60);

#[derive(Clone)]
pub struct RefImporter {
    http: reqwest::Client,
    base: String,
}

impl RefImporter {
    pub fn new(base: &str, user_agent: &str) -> Self {
        let http = reqwest::Client::builder()
            .user_agent(user_agent)
            .timeout(Duration::from_secs(120))
            .build()
            .expect("http client");
        Self {
            http,
            base: base.trim_end_matches('/').to_owned(),
        }
    }

    pub async fn totals(&self) -> Result<HashMap<String, i64>, String> {
        let response = self
            .http
            .get(format!("{}/market-history/totals.json", self.base))
            .send()
            .await
            .map_err(|error| error.to_string())?;
        if !response.status().is_success() {
            return Err(format!("totals status {}", response.status()));
        }
        response.json().await.map_err(|error| error.to_string())
    }

    async fn download_day(&self, day: &str) -> Result<PathBuf, String> {
        let year = day.get(..4).unwrap_or("1970");
        let url = format!(
            "{}/market-history/{year}/market-history-{day}.csv.bz2",
            self.base
        );
        let response = self
            .http
            .get(&url)
            .send()
            .await
            .map_err(|error| error.to_string())?;
        if !response.status().is_success() {
            return Err(format!("history file status {}", response.status()));
        }
        let path = std::env::temp_dir().join(format!(
            "everef-market-history-{day}-{}.csv.bz2",
            std::process::id()
        ));
        let mut file = tokio::fs::File::create(&path)
            .await
            .map_err(|error| error.to_string())?;
        let mut response = response;
        while let Some(chunk) = response.chunk().await.map_err(|error| error.to_string())? {
            use tokio::io::AsyncWriteExt;
            file.write_all(&chunk)
                .await
                .map_err(|error| error.to_string())?;
        }
        use tokio::io::AsyncWriteExt;
        file.flush().await.map_err(|error| error.to_string())?;
        Ok(path)
    }
}

/// 从 totals.json 和本地上次导入记录里挑出要下载的日期：最近 3 个早于 UTC 当天的日期中，
/// 总记录数比本地上次导入时多（或从未导入）的那几天。
pub fn days_to_download(
    totals: &HashMap<String, i64>,
    stored: &HashMap<String, i64>,
    today: &str,
) -> Vec<(String, i64)> {
    let mut days: Vec<(&String, i64)> = totals
        .iter()
        .filter(|(day, _)| day.as_str() < today)
        .map(|(day, count)| (day, *count))
        .collect();
    days.sort_by(|a, b| b.0.cmp(a.0));
    days.into_iter()
        .take(RECENT_DAYS)
        .filter(|(day, count)| {
            *count > 0
                && stored
                    .get(day.as_str())
                    .is_none_or(|previous| count > previous)
        })
        .map(|(day, count)| (day.clone(), count))
        .collect()
}

/// 流式解压一个已下载的 .csv.bz2 文件并按批写入数据库。
pub async fn import_file(
    store: Arc<MarketHistoryStore>,
    path: PathBuf,
    allowed_regions: Vec<u32>,
    today: String,
) -> Result<u64, String> {
    let (tx, mut rx) = mpsc::channel::<Vec<RegionalAverageRow>>(BATCH_CHANNEL);
    let parse_task = tokio::task::spawn_blocking(move || -> Result<u64, String> {
        let file = std::fs::File::open(&path).map_err(|error| error.to_string())?;
        let decoder = BzDecoder::new(file);
        let reader = std::io::BufReader::new(decoder);
        let mut total = 0_u64;
        parse_history_csv(reader, &allowed_regions, &today, |batch| {
            total += batch.len() as u64;
            tx.blocking_send(batch).map_err(|error| error.to_string())
        })?;
        Ok(total)
    });

    let fetched_at = millis(SystemTime::now());
    let mut written = 0_u64;
    while let Some(batch) = rx.recv().await {
        store
            .upsert_rows(&batch, "everef", fetched_at)
            .await
            .map_err(|error| error.to_string())?;
        written += batch.len() as u64;
    }
    let _parsed = parse_task.await.map_err(|error| error.to_string())??;
    Ok(written)
}

pub async fn import_round(
    store: &Arc<MarketHistoryStore>,
    importer: &RefImporter,
    regions: &[u32],
) -> Result<bool, String> {
    let totals = importer.totals().await?;
    let stored = store
        .day_records()
        .await
        .map_err(|error| error.to_string())?;
    let today = today_utc();
    let days = days_to_download(&totals, &stored, &today);
    if days.is_empty() {
        return Ok(false);
    }
    let mut any_failed = false;
    let mut last_error = None;
    for (day, total_records) in days {
        let started = std::time::Instant::now();
        let path = match importer.download_day(&day).await {
            Ok(path) => path,
            Err(error) => {
                warn!(day, %error, "everef market history download failed");
                any_failed = true;
                last_error = Some(error);
                continue;
            }
        };
        let result = import_file(
            Arc::clone(store),
            path.clone(),
            regions.to_vec(),
            today.clone(),
        )
        .await;
        let _ = tokio::fs::remove_file(&path).await;
        match result {
            Ok(rows) => {
                store
                    .record_day(&day, total_records)
                    .await
                    .map_err(|error| error.to_string())?;
                info!(
                    day,
                    rows,
                    total_records,
                    duration_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX),
                    "everef market history day imported"
                );
            }
            Err(error) => {
                warn!(day, %error, "everef market history import failed");
                any_failed = true;
                last_error = Some(error);
            }
        }
    }
    if any_failed {
        Err(last_error.unwrap_or_else(|| "import failed".to_owned()))
    } else {
        Ok(true)
    }
}

/// 后台循环：首次立即导入最近 3 天，之后每小时检查一次；失败指数退避。
pub async fn run(
    store: Arc<MarketHistoryStore>,
    importer: RefImporter,
    regions: Vec<u32>,
    interval: Duration,
) {
    let mut backoff = BASE_RETRY;
    loop {
        let wait = match import_round(&store, &importer, &regions).await {
            Ok(_) => {
                backoff = BASE_RETRY;
                interval
            }
            Err(error) => {
                warn!(%error, retry_in_s = backoff.as_secs(), "everef market history round failed");
                let wait = backoff;
                backoff = (backoff * 2).min(interval.max(BASE_RETRY));
                wait
            }
        };
        tokio::time::sleep(wait).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_recent_days_with_changed_totals_are_downloaded() {
        let totals = HashMap::from([
            ("2026-12-10".to_owned(), 100),
            ("2026-12-12".to_owned(), 504),
            ("2026-12-13".to_owned(), 500),
            ("2026-12-14".to_owned(), 123),
            ("2026-12-15".to_owned(), 1),
        ]);
        let stored = HashMap::from([
            ("2026-12-10".to_owned(), 100),
            ("2026-12-12".to_owned(), 400),
            ("2026-12-13".to_owned(), 500),
            ("2026-12-14".to_owned(), 100),
        ]);
        let days = days_to_download(&totals, &stored, "2026-12-15");
        // 最近 3 个早于 12-15 的日期是 12-14, 12-13, 12-12；12-13 数量没变不重下
        assert_eq!(
            days,
            vec![
                ("2026-12-14".to_owned(), 123),
                ("2026-12-12".to_owned(), 504)
            ]
        );
        // 当天永远不下载
        assert!(days.iter().all(|(day, _)| day != "2026-12-15"));
    }
}
