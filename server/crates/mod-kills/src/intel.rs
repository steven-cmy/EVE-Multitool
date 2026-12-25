//! `/v1/intel/*`：联盟的军团进出。
//!
//! 被打开过的联盟记进 `intel_watch`，每天存一份军团名单快照；军团的联盟记录取到后永久缓存，
//! 只有快照显示它换了联盟才重取。日期来源按可靠程度：
//!
//! 1. `esi`：缓存的军团联盟记录；
//! 2. `snapshot`：前后两天快照对比；
//! 3. `kills`：本库里该军团以这个联盟身份第一次（离开则最后一次）出现，只是推测。
//!
//! 缺记录的军团排进队列，由一个后台任务顺序去取，和其他 ESI 调用共用限速闸门和错误预算。

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;

use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use eve_mod_esi::client::{UpstreamClient, UpstreamError};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use tokio::sync::Notify;
use tracing::warn;
use utoipa::{OpenApi, ToSchema};

use crate::db::KillsDb;
use crate::evewho::{
    self, CorpMember, CorpMove, CorpMoves, CorpRoster, EveWhoClient, EveWhoError, MAX_ROSTER_PAGE,
};
use crate::time::{day_string, format_iso, parse_iso};

const DAY: i64 = 86_400;
/// 加入和离开各最多返回多少个
pub const MAX_CHANGES: usize = 50;
const CHUNK: usize = 500;
/// 后台没事可做时多久看一次
const IDLE: Duration = Duration::from_secs(60);
const RETRY_MAX_SECS: i64 = 6 * 3600;

/// 军团联盟记录里的一条（ESI 原样）。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistoryRecord {
    pub record_id: i64,
    pub start_date: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alliance_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct AllianceChange {
    pub corporation_id: i64,
    /// UTC 日期 `YYYY-MM-DD`
    pub date: String,
    /// `esi`、`snapshot` 或 `kills`（推测）
    pub source: String,
    /// 加入的是原联盟，离开的是新联盟；只有 `esi` 来源知道
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(value_type = Option<i64>)]
    pub other_alliance_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct AllianceChanges {
    pub joined: Vec<AllianceChange>,
    pub left: Vec<AllianceChange>,
    /// 还在队列里、没有 ESI 记录的军团数
    pub pending: usize,
    /// 一共要看多少个军团
    pub total: usize,
}

fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| {
            i64::try_from(elapsed.as_secs()).unwrap_or(i64::MAX)
        })
}

fn marks(count: usize) -> String {
    vec!["?"; count].join(",")
}

/// 某天的军团名单。
type Snapshot = (i64, HashSet<i64>);

/// 一个联盟的全部快照，按日期升序。
async fn snapshots(db: &KillsDb, alliance: i64) -> Result<Vec<Snapshot>, sqlx::Error> {
    db.ready().await?;
    let rows =
        sqlx::query("SELECT day, corps FROM intel_snapshot WHERE alliance_id = ? ORDER BY day")
            .bind(alliance)
            .fetch_all(db.pool())
            .await?;
    Ok(rows
        .iter()
        .map(|row| {
            let corps: Vec<i64> = serde_json::from_str(row.get(1)).unwrap_or_default();
            (row.get(0), corps.into_iter().collect())
        })
        .collect())
}

/// 存当天的军团名单；和上一份不一样时，进出过的军团的旧记录作废、重新排队。
pub async fn save_snapshot(
    db: &KillsDb,
    alliance: i64,
    corps: &[i64],
    now: i64,
) -> Result<(), sqlx::Error> {
    db.ready().await?;
    let day = now.div_euclid(DAY);
    let previous = snapshots(db, alliance)
        .await?
        .into_iter()
        .rfind(|(at, _)| *at < day);
    let text = serde_json::to_string(corps).unwrap_or_else(|_| "[]".to_owned());
    let mut transaction = db.pool().begin().await?;
    sqlx::query("INSERT INTO intel_snapshot (alliance_id, day, corps) VALUES (?,?,?) ON CONFLICT(alliance_id, day) DO UPDATE SET corps = excluded.corps")
        .bind(alliance)
        .bind(day)
        .bind(text)
        .execute(&mut *transaction)
        .await?;
    if let Some((_, before)) = previous {
        let current: HashSet<i64> = corps.iter().copied().collect();
        for corp in before.symmetric_difference(&current) {
            sqlx::query("DELETE FROM intel_corp_history WHERE corp_id = ?")
                .bind(corp)
                .execute(&mut *transaction)
                .await?;
            sqlx::query("INSERT OR IGNORE INTO intel_queue (corp_id, queued_at) VALUES (?,?)")
                .bind(corp)
                .bind(now)
                .execute(&mut *transaction)
                .await?;
        }
    }
    transaction.commit().await
}

pub async fn store_history(
    db: &KillsDb,
    corp: i64,
    history: &[HistoryRecord],
    now: i64,
) -> Result<(), sqlx::Error> {
    db.ready().await?;
    let text = serde_json::to_string(history).unwrap_or_else(|_| "[]".to_owned());
    let mut transaction = db.pool().begin().await?;
    sqlx::query("INSERT INTO intel_corp_history (corp_id, history, fetched_at) VALUES (?,?,?) ON CONFLICT(corp_id) DO UPDATE SET history = excluded.history, fetched_at = excluded.fetched_at")
        .bind(corp)
        .bind(text)
        .bind(now)
        .execute(&mut *transaction)
        .await?;
    sqlx::query("DELETE FROM intel_queue WHERE corp_id = ?")
        .bind(corp)
        .execute(&mut *transaction)
        .await?;
    transaction.commit().await
}

/// 本库里以该联盟身份出现过的军团：第一次和最后一次的时间。
async fn sightings(db: &KillsDb, alliance: i64) -> Result<HashMap<i64, (i64, i64)>, sqlx::Error> {
    let rows = sqlx::query(
        "SELECT corp, MIN(ts), MAX(ts) FROM (
            SELECT victim_corporation AS corp, ts FROM kills_kill WHERE victim_alliance = ?1
            UNION ALL
            SELECT a.corporation_id, k.ts FROM kills_attacker a JOIN kills_kill k ON k.kill_id = a.kill_id
            WHERE a.alliance_id = ?1
         ) WHERE corp IS NOT NULL GROUP BY corp",
    )
    .bind(alliance)
    .fetch_all(db.pool())
    .await?;
    Ok(rows
        .iter()
        .map(|row| (row.get(0), (row.get(1), row.get(2))))
        .collect())
}

async fn cached_histories(
    db: &KillsDb,
    corps: &[i64],
) -> Result<HashMap<i64, Vec<HistoryRecord>>, sqlx::Error> {
    let mut found = HashMap::new();
    for chunk in corps.chunks(CHUNK) {
        let sql = format!(
            "SELECT corp_id, history FROM intel_corp_history WHERE corp_id IN ({})",
            marks(chunk.len())
        );
        let mut query = sqlx::query(sqlx::AssertSqlSafe(sql.as_str()));
        for corp in chunk {
            query = query.bind(corp);
        }
        for row in query.fetch_all(db.pool()).await? {
            let mut history: Vec<HistoryRecord> =
                serde_json::from_str(row.get(1)).unwrap_or_default();
            history.sort_by_key(|record| record.record_id);
            found.insert(row.get(0), history);
        }
    }
    Ok(found)
}

/// ESI 记录里的加入日期和原联盟；记录不显示它现在在本联盟时返回 None。
fn joined_by_history(history: &[HistoryRecord], alliance: i64) -> Option<(String, Option<i64>)> {
    let mut first = history.len().checked_sub(1)?;
    if history[first].alliance_id != Some(alliance) {
        return None;
    }
    while first > 0 && history[first - 1].alliance_id == Some(alliance) {
        first -= 1;
    }
    let from = first.checked_sub(1).and_then(|i| history[i].alliance_id);
    Some((history[first].start_date.clone(), from))
}

/// ESI 记录里最后一次离开本联盟的日期和新联盟。
fn left_by_history(history: &[HistoryRecord], alliance: i64) -> Option<(String, Option<i64>)> {
    let last = history
        .iter()
        .rposition(|record| record.alliance_id == Some(alliance))?;
    let next = history.get(last + 1)?;
    Some((next.start_date.clone(), next.alliance_id))
}

/// 快照里最近一次从“不在”变“在”（或反过来）的那天。
fn flipped(snapshots: &[Snapshot], corp: i64, now_in: bool) -> Option<i64> {
    snapshots.windows(2).rev().find_map(|pair| {
        (pair[1].1.contains(&corp) == now_in && pair[0].1.contains(&corp) != now_in)
            .then_some(pair[1].0 * DAY)
    })
}

fn change(corp: i64, date: &str, source: &str, other: Option<i64>) -> Option<AllianceChange> {
    let at = parse_iso(date)?;
    Some(AllianceChange {
        corporation_id: corp,
        date: day_string(at),
        source: source.to_owned(),
        other_alliance_id: other,
    })
}

fn newest(mut list: Vec<AllianceChange>) -> Vec<AllianceChange> {
    list.sort_by(|a, b| {
        b.date
            .cmp(&a.date)
            .then(a.corporation_id.cmp(&b.corporation_id))
    });
    list.truncate(MAX_CHANGES);
    list
}

/// 按现有数据算进出名单，缺 ESI 记录的军团排进队列。
pub async fn changes(
    db: &KillsDb,
    alliance: i64,
    now: i64,
) -> Result<AllianceChanges, sqlx::Error> {
    let snapshots = snapshots(db, alliance).await?;
    let current = snapshots.last().map(|s| s.1.clone()).unwrap_or_default();
    let seen = sightings(db, alliance).await?;
    let mut candidates: HashSet<i64> = current.clone();
    candidates.extend(seen.keys().copied());
    for (_, corps) in &snapshots {
        candidates.extend(corps.iter().copied());
    }
    let mut candidates: Vec<i64> = candidates.into_iter().collect();
    candidates.sort_unstable();
    let histories = cached_histories(db, &candidates).await?;

    let (mut joined, mut left, mut wanted) = (Vec::new(), Vec::new(), Vec::new());
    for &corp in &candidates {
        let inside = current.contains(&corp);
        let history = histories.get(&corp);
        let from_esi = history.and_then(|records| {
            if inside {
                joined_by_history(records, alliance)
            } else {
                left_by_history(records, alliance)
            }
        });
        if history.is_none() {
            wanted.push(corp);
        }
        let entry = if let Some((date, other)) = from_esi {
            change(corp, &date, "esi", other)
        } else if let Some(at) = flipped(&snapshots, corp, inside) {
            change(corp, &format_iso(at), "snapshot", None)
        } else if history.is_none() {
            // 有记录却对不上的（从来不在本联盟）不猜
            seen.get(&corp).and_then(|&(first, last)| {
                let at = if inside { first } else { last };
                change(corp, &format_iso(at), "kills", None)
            })
        } else {
            None
        };
        if let Some(entry) = entry {
            if inside {
                joined.push(entry);
            } else {
                left.push(entry);
            }
        }
    }

    for chunk in wanted.chunks(CHUNK) {
        let mut transaction = db.pool().begin().await?;
        for corp in chunk {
            sqlx::query("INSERT OR IGNORE INTO intel_queue (corp_id, queued_at) VALUES (?,?)")
                .bind(corp)
                .bind(now)
                .execute(&mut *transaction)
                .await?;
        }
        transaction.commit().await?;
    }
    Ok(AllianceChanges {
        joined: newest(joined),
        left: newest(left),
        pending: wanted.len(),
        total: candidates.len(),
    })
}

pub struct IntelState {
    pub db: Arc<KillsDb>,
    esi: Arc<UpstreamClient>,
    evewho: Option<EveWhoClient>,
    wake: Notify,
}

impl IntelState {
    pub fn new(db: Arc<KillsDb>, esi: UpstreamClient) -> Self {
        Self {
            db,
            esi: Arc::new(esi),
            evewho: None,
            wake: Notify::new(),
        }
    }

    /// 打开军团进出（EveWho）。
    #[must_use]
    pub fn with_evewho(mut self, client: EveWhoClient) -> Self {
        self.evewho = Some(client);
        self
    }

    async fn fetch_snapshot(&self, alliance: i64, now: i64) -> Result<(), Failure> {
        let upstream = self
            .esi
            .get(&format!("/alliances/{alliance}/corporations/"))
            .await?;
        let corps: Vec<i64> =
            serde_json::from_slice(&upstream.body).map_err(|_| Failure::Unreadable)?;
        save_snapshot(&self.db, alliance, &corps, now).await?;
        Ok(())
    }
}

#[derive(Debug)]
enum Failure {
    Esi(UpstreamError),
    Database(sqlx::Error),
    Unreadable,
}

impl From<UpstreamError> for Failure {
    fn from(error: UpstreamError) -> Self {
        Self::Esi(error)
    }
}

impl From<sqlx::Error> for Failure {
    fn from(error: sqlx::Error) -> Self {
        Self::Database(error)
    }
}

/// 后台一步做了什么。
#[derive(Debug, PartialEq, Eq)]
pub enum Step {
    Worked,
    Idle,
    /// 闸门关着或出错，过这么久再来
    Wait(Duration),
}

/// 做一件事：先给缺当天快照的联盟拍快照，没有的话取队列里下一个军团的记录。
pub async fn step(state: &IntelState, now: i64) -> Result<Step, sqlx::Error> {
    state.db.ready().await?;
    let pool = state.db.pool();
    let stale = sqlx::query(
        "SELECT w.alliance_id FROM intel_watch w WHERE NOT EXISTS
         (SELECT 1 FROM intel_snapshot s WHERE s.alliance_id = w.alliance_id AND s.day >= ?) LIMIT 1",
    )
    .bind(now.div_euclid(DAY))
    .fetch_optional(pool)
    .await?;
    if let Some(row) = stale {
        let alliance: i64 = row.get(0);
        return match state.fetch_snapshot(alliance, now).await {
            Ok(()) => Ok(Step::Worked),
            // 联盟没了：记一份空名单，别一直试
            Err(Failure::Esi(UpstreamError::Status(404))) => {
                save_snapshot(&state.db, alliance, &[], now).await?;
                Ok(Step::Worked)
            }
            Err(Failure::Esi(UpstreamError::Busy(seconds))) => {
                Ok(Step::Wait(Duration::from_secs(seconds)))
            }
            Err(Failure::Database(error)) => Err(error),
            Err(failure) => {
                warn!(?failure, alliance, "cannot snapshot alliance");
                Ok(Step::Wait(IDLE))
            }
        };
    }

    let next = sqlx::query(
        "SELECT corp_id, fails FROM intel_queue WHERE next_try <= ? ORDER BY queued_at, corp_id LIMIT 1",
    )
    .bind(now)
    .fetch_optional(pool)
    .await?;
    let Some(row) = next else {
        return Ok(Step::Idle);
    };
    let (corp, fails): (i64, i64) = (row.get(0), row.get(1));
    let history = match state
        .esi
        .get(&format!("/corporations/{corp}/alliancehistory/"))
        .await
    {
        Ok(upstream) => serde_json::from_slice::<Vec<HistoryRecord>>(&upstream.body).ok(),
        Err(UpstreamError::Status(404)) => Some(Vec::new()),
        Err(UpstreamError::Busy(seconds)) => return Ok(Step::Wait(Duration::from_secs(seconds))),
        Err(error) => {
            warn!(%error, corp, "cannot fetch alliance history");
            None
        }
    };
    if let Some(history) = history {
        store_history(&state.db, corp, &history, now).await?;
    } else {
        let delay = (60_i64 << fails.clamp(0, 10)).min(RETRY_MAX_SECS);
        sqlx::query("UPDATE intel_queue SET fails = fails + 1, next_try = ? WHERE corp_id = ?")
            .bind(now + delay)
            .bind(corp)
            .execute(pool)
            .await?;
    }
    Ok(Step::Worked)
}

/// 后台任务：顺序地一件一件做。
pub async fn run(state: Arc<IntelState>) {
    loop {
        let wait = match step(&state, now_secs()).await {
            Ok(Step::Worked) => continue,
            Ok(Step::Idle) => IDLE,
            Ok(Step::Wait(wait)) => {
                tokio::time::sleep(wait).await;
                continue;
            }
            Err(error) => {
                warn!(%error, "intel background work failed");
                IDLE
            }
        };
        // 有新请求排进队列时马上醒
        let _ = tokio::time::timeout(wait, state.wake.notified()).await;
    }
}

fn failed(status: StatusCode, code: &str) -> Response {
    (status, Json(serde_json::json!({ "error": code }))).into_response()
}

/// 联盟最近加入和离开的军团。名单里缺 ESI 记录的会在后台补，`pending` 归零前可以隔一会再取。
#[utoipa::path(
    get,
    path = "/v1/intel/alliance/{id}/changes",
    params(("id" = i64, Path, description = "联盟 id")),
    responses(
        (status = 200, description = "进出名单", body = AllianceChanges),
        (status = 404, description = "没有这个联盟"),
        (status = 503, description = "第一次打开时 ESI 暂时取不到名单")
    )
)]
async fn alliance_changes(
    State(state): State<Arc<IntelState>>,
    Path(alliance): Path<i64>,
) -> Response {
    if alliance <= 0 {
        return failed(StatusCode::BAD_REQUEST, "id must be positive");
    }
    match answer(&state, alliance, now_secs()).await {
        Ok(found) => {
            let mut response = Json(found).into_response();
            response
                .headers_mut()
                .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
            response
        }
        Err(Failure::Esi(UpstreamError::Status(404 | 400 | 422))) => {
            failed(StatusCode::NOT_FOUND, "alliance_not_found")
        }
        Err(Failure::Database(error)) => {
            warn!(%error, "intel query failed");
            failed(StatusCode::INTERNAL_SERVER_ERROR, "database")
        }
        Err(failure) => {
            warn!(?failure, alliance, "cannot snapshot alliance");
            failed(StatusCode::SERVICE_UNAVAILABLE, "esi_unavailable")
        }
    }
}

async fn answer(state: &IntelState, alliance: i64, now: i64) -> Result<AllianceChanges, Failure> {
    let known = snapshots(&state.db, alliance).await?;
    if known
        .last()
        .is_none_or(|(day, _)| *day < now.div_euclid(DAY))
    {
        // 有旧快照时取不到新的也照常回答
        if let Err(failure) = state.fetch_snapshot(alliance, now).await {
            if known.is_empty() {
                return Err(failure);
            }
        }
    }
    sqlx::query("INSERT OR IGNORE INTO intel_watch (alliance_id, added_at) VALUES (?,?)")
        .bind(alliance)
        .bind(now)
        .execute(state.db.pool())
        .await?;
    let found = changes(&state.db, alliance, now).await?;
    if found.pending > 0 {
        state.wake.notify_one();
    }
    Ok(found)
}

/// 军团最近加入（仍在职）和最近离开的角色，来自 EveWho（它用 ESI 的批量归属接口轮询，日期准确）。
/// 每个军团缓存一小时；EveWho 暂时取不到而有旧缓存时照常返回并带 `stale: true`，没有缓存才回 502。
#[utoipa::path(
    get,
    path = "/v1/intel/corporation/{id}/moves",
    params(("id" = i64, Path, description = "军团 id")),
    responses(
        (status = 200, description = "进出名单", body = CorpMoves),
        (status = 404, description = "没有这个军团"),
        (status = 502, description = "EveWho 取不到，也没有缓存"),
        (status = 503, description = "后端没有启用这个来源")
    )
)]
async fn corporation_moves(
    State(state): State<Arc<IntelState>>,
    Path(corp): Path<i64>,
) -> Response {
    if corp <= 0 {
        return failed(StatusCode::BAD_REQUEST, "id must be positive");
    }
    let Some(client) = state.evewho.as_ref() else {
        return failed(StatusCode::SERVICE_UNAVAILABLE, "evewho_disabled");
    };
    evewho_response(evewho::corporation_moves(&state.db, client, corp, now_secs()).await)
}

#[derive(Debug, Deserialize)]
struct RosterQuery {
    page: Option<u32>,
}

/// 军团现在的成员（角色 ID 和名称），来自 EveWho，按名称排列，每页 500 人。
/// 每页缓存一小时；EveWho 暂时取不到而有旧缓存时照常返回并带 `stale: true`，没有缓存才回 502。
#[utoipa::path(
    get,
    path = "/v1/intel/corporation/{id}/members",
    params(
        ("id" = i64, Path, description = "军团 id"),
        ("page" = Option<u32>, Query, description = "第几页，从 1 开始，默认 1，最大 100")
    ),
    responses(
        (status = 200, description = "成员名单的一页", body = CorpRoster),
        (status = 400, description = "参数不对"),
        (status = 404, description = "EveWho 没有这个军团"),
        (status = 502, description = "EveWho 取不到，也没有缓存"),
        (status = 503, description = "后端没有启用这个来源")
    )
)]
async fn corporation_members(
    State(state): State<Arc<IntelState>>,
    Path(corp): Path<i64>,
    Query(query): Query<RosterQuery>,
) -> Response {
    if corp <= 0 {
        return failed(StatusCode::BAD_REQUEST, "id must be positive");
    }
    let page = query.page.unwrap_or(1);
    if !(1..=MAX_ROSTER_PAGE).contains(&page) {
        return failed(StatusCode::BAD_REQUEST, "page must be 1 to 100");
    }
    let Some(client) = state.evewho.as_ref() else {
        return failed(StatusCode::SERVICE_UNAVAILABLE, "evewho_disabled");
    };
    evewho_response(evewho::corporation_roster(&state.db, client, corp, page, now_secs()).await)
}

fn evewho_response<T: Serialize>(found: Result<T, EveWhoError>) -> Response {
    match found {
        Ok(found) => {
            let mut response = Json(found).into_response();
            response.headers_mut().insert(
                header::CACHE_CONTROL,
                HeaderValue::from_static("public, max-age=60"),
            );
            response
        }
        Err(EveWhoError::NotFound) => failed(StatusCode::NOT_FOUND, "corporation_not_found"),
        Err(_) => failed(StatusCode::BAD_GATEWAY, "evewho_unavailable"),
    }
}

pub fn routes(state: Arc<IntelState>) -> Router {
    Router::new()
        .route("/alliance/{id}/changes", get(alliance_changes))
        .route("/corporation/{id}/moves", get(corporation_moves))
        .route("/corporation/{id}/members", get(corporation_members))
        .with_state(state)
}

#[derive(OpenApi)]
#[openapi(
    paths(alliance_changes, corporation_moves, corporation_members),
    components(schemas(
        AllianceChange,
        AllianceChanges,
        CorpMove,
        CorpMoves,
        CorpMember,
        CorpRoster
    ))
)]
pub struct IntelApi;
