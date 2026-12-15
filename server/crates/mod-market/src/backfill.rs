//! ESI 历史补缺队列：EVE Ref 数据里没有的「星域 + 物品」放进后台队列，
//! 经现有 EsiGate 的历史路由限速逐个补取，结果写同一张表并标记来源 esi；单个物品 24 小时最多尝试一次。

use std::collections::{HashSet, VecDeque};
use std::sync::Arc;
use std::time::SystemTime;

use tokio::sync::{Mutex, Notify};
use tracing::warn;

use crate::esi::{EsiClient, EsiError};
use crate::history::{today_utc, MarketHistoryStore, RegionalAverageRow};
use crate::model::HistoryEntry;
use crate::store::millis;

pub struct EsiBackfillQueue {
    queue: Mutex<VecDeque<(u32, u32)>>,
    pending: Mutex<HashSet<(u32, u32)>>,
    notify: Notify,
}

impl Default for EsiBackfillQueue {
    fn default() -> Self {
        Self {
            queue: Mutex::new(VecDeque::new()),
            pending: Mutex::new(HashSet::new()),
            notify: Notify::new(),
        }
    }
}

impl EsiBackfillQueue {
    pub fn new() -> Self {
        Self::default()
    }

    pub async fn enqueue(&self, items: impl IntoIterator<Item = (u32, u32)>) {
        let mut added = false;
        let mut queue = self.queue.lock().await;
        let mut pending = self.pending.lock().await;
        for item in items {
            if pending.insert(item) {
                queue.push_back(item);
                added = true;
            }
        }
        drop(queue);
        drop(pending);
        if added {
            self.notify.notify_waiters();
        }
    }

    pub async fn len(&self) -> usize {
        self.pending.lock().await.len()
    }

    pub async fn is_empty(&self) -> bool {
        self.len().await == 0
    }

    async fn next(&self) -> (u32, u32) {
        loop {
            let notified = self.notify.notified();
            tokio::pin!(notified);
            notified.as_mut().enable();
            if let Some(item) = self.queue.lock().await.pop_front() {
                self.pending.lock().await.remove(&item);
                return item;
            }
            notified.await;
        }
    }
}

pub async fn run(
    esi: Arc<EsiClient>,
    store: Arc<MarketHistoryStore>,
    queue: Arc<EsiBackfillQueue>,
) {
    loop {
        let (region, type_id) = queue.next().await;
        let now = millis(SystemTime::now());
        match store.esi_attempt_allowed(region, type_id, now).await {
            Ok(false) => continue,
            Ok(true) => {}
            Err(error) => {
                warn!(%error, "esi backfill attempt check failed");
                continue;
            }
        }
        let result = esi
            .get_json_interactive::<Vec<HistoryEntry>>(&format!(
                "/markets/{region}/history/?type_id={type_id}"
            ))
            .await;
        let attempted = millis(SystemTime::now());
        match result {
            Ok((entries, _)) => {
                let today = today_utc();
                if let Some(latest) = entries
                    .iter()
                    .filter(|entry| entry.date.as_str() < today.as_str())
                    .max_by(|a, b| a.date.cmp(&b.date))
                {
                    let row = RegionalAverageRow {
                        region_id: region,
                        type_id,
                        date: latest.date.clone(),
                        average: latest.average,
                        volume: latest.volume,
                    };
                    if let Err(error) = store.upsert_rows(&[row], "esi", attempted).await {
                        warn!(region, type_id, %error, "esi backfill write failed");
                        continue;
                    }
                }
                if let Err(error) = store.record_esi_attempt(region, type_id, attempted).await {
                    warn!(region, type_id, %error, "esi backfill attempt record failed");
                }
            }
            Err(EsiError::Busy(seconds)) => {
                // 闸门正忙，不算一次真正尝试，稍后再放回队列
                queue.enqueue([(region, type_id)]).await;
                tokio::time::sleep(std::time::Duration::from_secs(seconds.clamp(1, 60))).await;
            }
            Err(error) => {
                warn!(region, type_id, %error, "esi history backfill failed");
                let _ = store.record_esi_attempt(region, type_id, attempted).await;
            }
        }
    }
}
