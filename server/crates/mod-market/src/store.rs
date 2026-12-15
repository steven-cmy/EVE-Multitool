//! 内存里的星域订单簿。采集器整轮拉完后一次性替换，读的一方永远看到完整的一轮。

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::model::{EsiOrder, Snapshot, TypeStats};
use crate::stats::compute_stats;
use crate::walk::{walk_orders, SortedOrders, WalkFill};

pub fn millis(time: SystemTime) -> i64 {
    time.duration_since(UNIX_EPOCH).map_or(0, |elapsed| {
        i64::try_from(elapsed.as_millis()).unwrap_or(i64::MAX)
    })
}

/// 序列化好的快照，连同 ETag 一起缓存，同一轮数据内重复请求不用重算。
pub struct SnapshotBody {
    pub etag: String,
    pub json: Vec<u8>,
}

pub struct RegionBook {
    pub region: u32,
    pub fetched_at: SystemTime,
    pub expires: Option<SystemTime>,
    pub by_type: HashMap<u32, Vec<EsiOrder>>,
    /// 按买卖两侧预排好序的订单簿，成交模式请求时只做过滤与线性吃单
    pub walk_books: HashMap<u32, SortedOrders>,
    pub order_count: usize,
    pub version: u64,
    snapshots: Mutex<HashMap<Option<i64>, Arc<SnapshotBody>>>,
}

impl RegionBook {
    pub fn walk_for(
        &self,
        type_id: u32,
        station: Option<i64>,
        quantity: i64,
    ) -> (WalkFill, WalkFill) {
        match self.walk_books.get(&type_id) {
            Some(book) => walk_orders(book, station, quantity),
            None => (WalkFill::default(), WalkFill::default()),
        }
    }

    pub fn stats_for(&self, type_id: u32, station: Option<i64>) -> Option<TypeStats> {
        let orders = self.by_type.get(&type_id)?;
        let converted: Vec<_> = orders.iter().map(EsiOrder::to_stat_order).collect();
        let stats = compute_stats(&converted, station);
        if stats.buy.order_count == 0 && stats.sell.order_count == 0 {
            return None;
        }
        Some(TypeStats {
            type_id,
            buy: stats.buy,
            sell: stats.sell,
            regional_average: None,
        })
    }

    pub fn snapshot(&self, station: Option<i64>) -> Snapshot {
        let mut ids: Vec<u32> = self.by_type.keys().copied().collect();
        ids.sort_unstable();
        Snapshot {
            region_id: self.region,
            station_id: station,
            fetched_at: millis(self.fetched_at),
            expires_at: self.expires.map_or(0, millis),
            types: ids
                .into_iter()
                .filter_map(|id| self.stats_for(id, station))
                .collect(),
        }
    }

    /// 序列化后的快照（带缓存）。
    pub fn snapshot_body(&self, station: Option<i64>) -> Arc<SnapshotBody> {
        if let Some(found) = self
            .snapshots
            .lock()
            .expect("snapshot cache lock")
            .get(&station)
        {
            return Arc::clone(found);
        }
        let json = serde_json::to_vec(&self.snapshot(station)).expect("snapshot serializes");
        let body = Arc::new(SnapshotBody {
            etag: format!(
                "\"{}-{}-{}\"",
                self.region,
                self.version,
                station.unwrap_or(0)
            ),
            json,
        });
        self.snapshots
            .lock()
            .expect("snapshot cache lock")
            .insert(station, Arc::clone(&body));
        body
    }
}

#[derive(Default)]
pub struct MarketStore {
    books: RwLock<HashMap<u32, Arc<RegionBook>>>,
    versions: AtomicU64,
}

impl MarketStore {
    pub fn put(
        &self,
        region: u32,
        by_type: HashMap<u32, Vec<EsiOrder>>,
        fetched_at: SystemTime,
        expires: Option<SystemTime>,
    ) -> Arc<RegionBook> {
        let order_count = by_type.values().map(Vec::len).sum();
        let walk_books = by_type
            .iter()
            .map(|(type_id, orders)| (*type_id, SortedOrders::from_orders(orders)))
            .collect();
        let book = Arc::new(RegionBook {
            region,
            fetched_at,
            expires,
            by_type,
            walk_books,
            order_count,
            version: self.versions.fetch_add(1, Ordering::Relaxed) + 1,
            snapshots: Mutex::new(HashMap::new()),
        });
        self.books
            .write()
            .expect("books lock")
            .insert(region, Arc::clone(&book));
        book
    }

    pub fn get(&self, region: u32) -> Option<Arc<RegionBook>> {
        self.books.read().expect("books lock").get(&region).cloned()
    }
}
