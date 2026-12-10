//! 星域订单采集：翻页拉全量、去重、按物品分组；按 ESI 的 `Expires` 对齐刷新时间。

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use tokio::sync::Semaphore;
use tokio::task::JoinSet;
use tracing::{error, info, warn};

use crate::esi::{EsiClient, EsiError, Meta};
use crate::model::EsiOrder;
use crate::store::MarketStore;

/// 同时在飞的翻页请求数（计划：并发 ≤ 4）
const PAGE_CONCURRENCY: usize = 4;
/// 各页 Last-Modified 不一致时，整轮最多重拉几次
const MAX_ROUND_ATTEMPTS: u32 = 3;
const MIN_DELAY: Duration = Duration::from_secs(30);
const MAX_DELAY: Duration = Duration::from_secs(3600);
const MAX_ERROR_DELAY: Duration = Duration::from_secs(300);
/// 比 Expires 稍晚一点再拉，避免拿到上一轮缓存
const EXPIRES_SLACK: Duration = Duration::from_secs(2);

pub struct RoundResult {
    pub by_type: HashMap<u32, Vec<EsiOrder>>,
    pub meta: Meta,
    pub pages: u32,
    pub duplicates: usize,
    pub consistent: bool,
}

fn orders_path(region: u32, page: u32) -> String {
    format!("/markets/{region}/orders/?order_type=all&page={page}")
}

async fn fetch_round(esi: &Arc<EsiClient>, region: u32) -> Result<RoundResult, EsiError> {
    let (first, meta): (Vec<EsiOrder>, Meta) = esi.get_json(&orders_path(region, 1)).await?;
    let pages = meta.pages.max(1);

    let semaphore = Arc::new(Semaphore::new(PAGE_CONCURRENCY));
    let mut tasks = JoinSet::new();
    for page in 2..=pages {
        let esi = Arc::clone(esi);
        let semaphore = Arc::clone(&semaphore);
        tasks.spawn(async move {
            let _permit = semaphore.acquire_owned().await.expect("semaphore open");
            let result: Result<(Vec<EsiOrder>, Meta), EsiError> =
                esi.get_json(&orders_path(region, page)).await;
            (page, result)
        });
    }

    let mut collected: Vec<(u32, Vec<EsiOrder>)> = vec![(1, first)];
    let mut consistent = true;
    while let Some(joined) = tasks.join_next().await {
        let (page, result) = joined.map_err(|error| EsiError::Network(error.to_string()))?;
        let (orders, page_meta) = result?;
        if page_meta.last_modified != meta.last_modified {
            consistent = false;
        }
        collected.push((page, orders));
    }
    collected.sort_by_key(|(page, _)| *page);

    let mut seen: HashSet<i64> = HashSet::new();
    let mut duplicates = 0;
    let mut by_type: HashMap<u32, Vec<EsiOrder>> = HashMap::new();
    for (_, orders) in collected {
        for order in orders {
            if seen.insert(order.order_id) {
                by_type.entry(order.type_id).or_default().push(order);
            } else {
                duplicates += 1;
            }
        }
    }
    Ok(RoundResult {
        by_type,
        meta,
        pages,
        duplicates,
        consistent,
    })
}

/// 拉一整轮；各页来自不同时刻时整轮重拉，几次之后还不一致就带着警告接受。
pub async fn fetch_region(esi: &Arc<EsiClient>, region: u32) -> Result<RoundResult, EsiError> {
    let mut attempt = 1;
    loop {
        let round = fetch_round(esi, region).await?;
        if round.consistent || attempt >= MAX_ROUND_ATTEMPTS {
            if !round.consistent {
                warn!(
                    region,
                    attempt, "market pages came from different snapshots, accepting anyway"
                );
            }
            return Ok(round);
        }
        warn!(
            region,
            attempt, "market pages came from different snapshots, refetching the round"
        );
        attempt += 1;
    }
}

/// 下一轮多久之后开始：按 Expires 对齐，限制在 [30 秒, 1 小时]。
pub fn next_delay(expires: Option<SystemTime>, now: SystemTime, min_delay: Duration) -> Duration {
    let until = expires
        .and_then(|time| time.duration_since(now).ok())
        .unwrap_or(Duration::ZERO);
    (until + EXPIRES_SLACK).clamp(min_delay.max(MIN_DELAY), MAX_DELAY.max(min_delay))
}

/// 一个星域的刷新循环，永不返回。
pub async fn run_region(
    esi: Arc<EsiClient>,
    store: Arc<MarketStore>,
    region: u32,
    startup_delay: Duration,
    min_delay: Duration,
) {
    tokio::time::sleep(startup_delay).await;
    let mut failures = 0_u32;
    loop {
        let started = Instant::now();
        let delay = match fetch_region(&esi, region).await {
            Ok(round) => {
                failures = 0;
                let fetched_at = SystemTime::now();
                let book = store.put(region, round.by_type, fetched_at, round.meta.expires);
                let delay = next_delay(round.meta.expires, fetched_at, min_delay);
                info!(
                    region,
                    orders = book.order_count,
                    types = book.by_type.len(),
                    pages = round.pages,
                    duplicates = round.duplicates,
                    duration_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX),
                    next_in_s = delay.as_secs(),
                    "market region refreshed"
                );
                delay
            }
            Err(error) => {
                failures += 1;
                let delay = (MIN_DELAY * 2_u32.pow(failures.min(4))).min(MAX_ERROR_DELAY);
                error!(region, failures, %error, retry_in_s = delay.as_secs(), "market region refresh failed");
                delay
            }
        };
        tokio::time::sleep(delay).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn delay_follows_expires_within_bounds() {
        let now = SystemTime::now();
        let none = Duration::ZERO;
        assert_eq!(
            next_delay(Some(now + Duration::from_secs(300)), now, none),
            Duration::from_secs(302)
        );
        assert_eq!(
            next_delay(Some(now + Duration::from_secs(5)), now, none),
            MIN_DELAY
        );
        assert_eq!(
            next_delay(Some(now - Duration::from_secs(5)), now, none),
            MIN_DELAY
        );
        assert_eq!(next_delay(None, now, none), MIN_DELAY);
        assert_eq!(
            next_delay(Some(now + Duration::from_secs(86_400)), now, none),
            MAX_DELAY
        );
        // 非重点星域：即使 ESI 5 分钟就过期，也至少隔 15 分钟
        let slow = Duration::from_secs(900);
        assert_eq!(
            next_delay(Some(now + Duration::from_secs(300)), now, slow),
            slow
        );
    }
}
