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
pub const MAX_ID: i64 = 2_147_483_647;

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

    /// 只记已经有定论的 id：问到了的、或者单独问也是无效的（记成不存在）。
    fn store(&self, resolved: &[i64], rows: &[NameRow]) {
        let mut entries = self.entries.lock().expect("names lock");
        if entries.len() > MAX_ENTRIES {
            entries.clear();
        }
        let now = Instant::now();
        for id in resolved {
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
            let (fetched, resolved) = fetch(client, chunk).await?;
            self.store(&resolved, &fetched);
            rows.extend(fetched);
        }
        Ok(rows)
    }
}

/// 一次解析最多容忍这么多个 4xx：每个 4xx 扣 5 个令牌，还会计入每分钟 100 个的错误上限。
/// 超过就先停，没问完的 id 不记缓存，下次请求接着拆。
const MAX_BISECT_ERRORS: u32 = 12;

/// 返回 (解析到的名称, 已有定论的 id)。调用方一次最多给 `MAX_IDS` 个、且都不超过 `MAX_ID`。
pub async fn fetch(
    client: &UpstreamClient,
    ids: &[i64],
) -> Result<(Vec<NameRow>, Vec<i64>), UpstreamError> {
    let mut found = Vec::new();
    let mut resolved = Vec::new();
    let mut errors = 0;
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
                resolved.extend(batch);
            }
            Err(UpstreamError::Status(400 | 404 | 422)) => {
                errors += 1;
                if batch.len() == 1 {
                    resolved.extend(batch);
                } else if errors < MAX_BISECT_ERRORS {
                    let middle = batch.len().div_ceil(2);
                    pending.push(batch[..middle].to_vec());
                    pending.push(batch[middle..].to_vec());
                }
                if errors >= MAX_BISECT_ERRORS {
                    break;
                }
            }
            // 闸门关着（冷却、错误预算）：已经问到的先给出去，剩下的下次再问
            Err(UpstreamError::Busy(_)) if !resolved.is_empty() => break,
            Err(error) => return Err(error),
        }
    }
    Ok((found, resolved))
}
