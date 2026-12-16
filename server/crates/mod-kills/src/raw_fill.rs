//! 给缺原文的击杀向 ESI 补取（`GET /killmails/{id}/{hash}/`）：EVE Ref 归档还没收录的、
//! 前端随分享回传的。单线程串行、过共用的 ESI 闸门；归档回填重写历史期间先不动。

use std::sync::Arc;
use std::time::Duration;

use eve_mod_esi::client::{UpstreamClient, UpstreamError};
use tracing::{error, warn};

use crate::db::KillsDb;
use crate::model::ArchiveKill;

/// ESI 说没有这封：很久以后才再试。
const MISSING_RETRY_SECS: i64 = 30 * 86_400;
const ERROR_RETRY_SECS: i64 = 15 * 60;

#[derive(Debug, Clone, Copy)]
pub struct RawPacing {
    pub pace: Duration,
    pub idle: Duration,
    pub error_wait: Duration,
}

impl Default for RawPacing {
    fn default() -> Self {
        Self {
            pace: Duration::from_secs(1),
            idle: Duration::from_secs(60),
            error_wait: Duration::from_secs(60),
        }
    }
}

fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| {
            i64::try_from(elapsed.as_secs()).unwrap_or(i64::MAX)
        })
}

/// 补一封；返回是否取过（没有待补的返回 false）。上游限流或出错时返回 Err，调用方该歇一会儿。
pub async fn step(client: &UpstreamClient, db: &KillsDb, now: i64) -> Result<bool, UpstreamError> {
    let network = |error: sqlx::Error| UpstreamError::Network(error.to_string());
    let Some((kill_id, hash)) = db.next_without_raw(now).await.map_err(network)? else {
        return Ok(false);
    };
    let later = |seconds| db.retry_raw_after(kill_id, now + seconds);
    match client.get(&format!("/killmails/{kill_id}/{hash}/")).await {
        Ok(upstream) => match ArchiveKill::from_slice_with_id(kill_id, &upstream.body) {
            Ok(kill) => {
                db.insert_reconciled(&[(hash, kill)])
                    .await
                    .map_err(network)?;
            }
            Err(error) => {
                warn!(%error, kill_id, "cannot read the esi killmail");
                later(MISSING_RETRY_SECS).await.map_err(network)?;
            }
        },
        Err(UpstreamError::Status(404 | 400 | 422)) => {
            warn!(kill_id, "esi has no such killmail");
            later(MISSING_RETRY_SECS).await.map_err(network)?;
        }
        Err(failure) => {
            later(ERROR_RETRY_SECS).await.map_err(network)?;
            return Err(failure);
        }
    }
    Ok(true)
}

/// 补原文循环，永不返回。`after_rebuild` 时等归档回填把历史重写完再开始。
pub async fn run(
    client: Arc<UpstreamClient>,
    db: Arc<KillsDb>,
    pacing: RawPacing,
    after_rebuild: bool,
) {
    loop {
        if after_rebuild && db.raw_rebuild_pending().await.unwrap_or(true) {
            tokio::time::sleep(pacing.idle).await;
            continue;
        }
        match step(&client, &db, now_secs()).await {
            Ok(true) => tokio::time::sleep(pacing.pace).await,
            Ok(false) => tokio::time::sleep(pacing.idle).await,
            Err(failure) => {
                error!(error = %failure, "cannot fetch a killmail from esi, will retry");
                let wait = match failure {
                    UpstreamError::Busy(seconds) => Duration::from_secs(seconds),
                    _ => Duration::ZERO,
                };
                tokio::time::sleep(wait.max(pacing.error_wait)).await;
            }
        }
    }
}
