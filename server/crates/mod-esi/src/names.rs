//! 名称缓存：id → 名称。名称基本不变，缓存一天；ESI 说“不存在”的 id 记一小时。

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::client::{UpstreamClient, UpstreamError};

pub const MAX_IDS: usize = 1000;
const FOUND_TTL: Duration = Duration::from_secs(24 * 3600);
const MISSING_TTL: Duration = Duration::from_secs(3600);
const MAX_ENTRIES: usize = 200_000;
/// ESI 的 id 是 int32，超出的整批会被 400 拒绝；这类 id 一定不存在，不发给上游
const MAX_ID: i64 = 2_147_483_647;

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema, PartialEq, Eq)]
pub struct NameRow {
    #[schema(value_type = i64)]
    pub id: i64,
    pub name: String,
    pub category: String,
}

#[derive(Clone)]
enum Entry {
    Found(NameRow),
    Missing,
}

#[derive(Default)]
pub struct NameCache {
    entries: Mutex<HashMap<i64, (Entry, Instant)>>,
}

impl NameCache {
    pub fn len(&self) -> usize {
        self.entries.lock().expect("names lock").len()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// 返回 (已缓存的名称, 还需要问上游的 id)。
    fn split(&self, ids: &[i64]) -> (Vec<NameRow>, Vec<i64>) {
        let entries = self.entries.lock().expect("names lock");
        let mut found = Vec::new();
        let mut missing = Vec::new();
        for id in ids {
            match entries.get(id) {
                Some((Entry::Found(row), at)) if at.elapsed() < FOUND_TTL => {
                    found.push(row.clone())
                }
                Some((Entry::Missing, at)) if at.elapsed() < MISSING_TTL => {}
                _ => missing.push(*id),
            }
        }
        (found, missing)
    }

    fn store(&self, asked: &[i64], rows: &[NameRow]) {
        let mut entries = self.entries.lock().expect("names lock");
        if entries.len() > MAX_ENTRIES {
            entries.clear();
        }
        let now = Instant::now();
        for id in asked {
            entries.insert(*id, (Entry::Missing, now));
        }
        for row in rows {
            entries.insert(row.id, (Entry::Found(row.clone()), now));
        }
    }

    /// 解析一批 id。ESI 只要有一个 id 无效就整批 404，这时对半拆开，把无效的隔离出来。
    pub async fn resolve(
        &self,
        client: &UpstreamClient,
        ids: &[i64],
    ) -> Result<Vec<NameRow>, UpstreamError> {
        let (mut rows, missing) = self.split(ids);
        let missing: Vec<i64> = missing.into_iter().filter(|id| *id <= MAX_ID).collect();
        for chunk in missing.chunks(MAX_IDS) {
            let fetched = fetch(client, chunk).await?;
            self.store(chunk, &fetched);
            rows.extend(fetched);
        }
        Ok(rows)
    }
}

async fn fetch(client: &UpstreamClient, ids: &[i64]) -> Result<Vec<NameRow>, UpstreamError> {
    let mut found = Vec::new();
    let mut pending: Vec<Vec<i64>> = vec![ids.to_vec()];
    while let Some(batch) = pending.pop() {
        match client
            .post_json("/universe/names/", &serde_json::json!(batch))
            .await
        {
            Ok(upstream) => {
                let rows: Vec<NameRow> = serde_json::from_slice(&upstream.body)
                    .map_err(|error| UpstreamError::Network(error.to_string()))?;
                found.extend(rows);
            }
            Err(UpstreamError::Status(400 | 404 | 422)) if batch.len() > 1 => {
                let middle = batch.len().div_ceil(2);
                pending.push(batch[..middle].to_vec());
                pending.push(batch[middle..].to_vec());
            }
            Err(UpstreamError::Status(400 | 404 | 422)) => {}
            Err(error) => return Err(error),
        }
    }
    Ok(found)
}
