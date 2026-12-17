//! 批量补 zkb：一次 `/api/{修饰符}/` 查询最多带回 200 封，能盖住不止一封待补击杀时，
//! 就比逐封 `killID` 省调用。
//!
//! 取最优先的一封待补击杀，把同星系、同一个 UTC 月里所有待补的放在一起，
//! 用本库（有全部 ESI 原文）精确数出每种查询要翻几页，挑“每页盖住的待补数”最多的；
//! 只有页数少于盖住的封数时才用。路径的组合和限制见
//! <https://zkillboard.com/api/docs/>。

use std::collections::{HashMap, HashSet};

use tracing::debug;

use crate::db::KillsDb;
use crate::time::{format_iso, parse_iso};

/// zKill 一页最多多少封。
pub const PAGE_SIZE: usize = 200;
/// `page` 修饰符最大 100。
const MAX_PAGES: usize = 100;
/// 文档：列表接口 1 小时客户端缓存，同一路径这段时间内不重复请求。
const QUERY_CACHE_SECS: i64 = 3600;
/// `pastSeconds` 的上下限。
const PAST_MIN: i64 = 3600;
const PAST_MAX: i64 = 604_800;
/// 超时或出错的批量查询，多久后在后台再请求一次
const RETRY_AFTER_SECS: i64 = 300;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Entity {
    Alliance(i64),
    Corporation(i64),
    Character(i64),
    ShipType(i64),
}

impl Entity {
    fn segment(self) -> String {
        match self {
            Self::Alliance(id) => format!("allianceID/{id}"),
            Self::Corporation(id) => format!("corporationID/{id}"),
            Self::Character(id) => format!("characterID/{id}"),
            Self::ShipType(id) => format!("shipTypeID/{id}"),
        }
    }
}

/// 本库里的一封击杀，只留挑查询要用的部分。
#[derive(Debug, Default)]
pub struct LocalKill {
    pub ts: i64,
    /// 可以拿来当查询条件的实体：双方的联盟、军团、角色和受害者的船
    pub named: HashSet<Entity>,
    /// 攻击者的船：按船型查询时 zKill 也会返回这些击杀，数页数要算上
    pub attacker_ships: HashSet<i64>,
}

impl LocalKill {
    fn involves(&self, entity: Entity) -> bool {
        self.named.contains(&entity)
            || matches!(entity, Entity::ShipType(id) if self.attacker_ships.contains(&id))
    }
}

/// 正在翻页的一次查询。
#[derive(Debug)]
pub struct Query {
    /// 修饰符路径，不带 `page`
    pub path: String,
    pub pages: usize,
    pub next_page: usize,
    /// 目标里最早一封的时间：翻到比它早就够了
    pub oldest: i64,
    /// 这次查询应该带回、还没带回的待补击杀
    pub targets: HashSet<i64>,
    /// 这是后台重试：补全早已改走逐封，再失败就放弃
    pub is_retry: bool,
}

#[derive(Debug)]
struct Retry {
    query: Query,
    due: i64,
}

/// 批量查询的内存状态，重启清零。
#[derive(Debug, Default)]
pub struct Batcher {
    pub query: Option<Query>,
    /// 查过的路径和时间
    requested: HashMap<String, i64>,
    /// 批量查询应该带回却没带回的击杀（zKill 没收录等）：这段时间只走逐封
    missed: HashMap<i64, i64>,
    /// (星系, 月初) 上次挑不出查询时的待补数：没有变多就不重新挑
    hopeless: HashMap<(i64, i64), (usize, i64)>,
    /// 正在进行的批量查询盖住的击杀：逐封队列不碰
    pub claimed: HashSet<i64>,
    /// 挑过查询、结论是只能逐封的击杀和时间
    pub single: HashMap<i64, i64>,
    retries: Vec<Retry>,
    /// 因超时改走逐封、还没补上的击杀（给进度条数数）
    pub slow: HashSet<i64>,
    /// 当前批量请求发出的时间
    pub busy_since: Option<std::time::Instant>,
}

fn month_range(ts: i64) -> Option<(i64, i64, i64, i64)> {
    let text = format_iso(ts);
    let year: i64 = text.get(0..4)?.parse().ok()?;
    let month: i64 = text.get(5..7)?.parse().ok()?;
    let start = |year: i64, month: i64| parse_iso(&format!("{year:04}-{month:02}-01T00:00:00Z"));
    let next = if month == 12 {
        start(year + 1, 1)?
    } else {
        start(year, month + 1)?
    };
    Some((year, month, start(year, month)?, next))
}

struct Candidate {
    key: String,
    path: String,
    covered: Vec<i64>,
    pages: usize,
}

impl Candidate {
    /// 每页盖住的封数多的好，一样时盖住总数多的好。
    fn better_than(&self, other: &Self) -> bool {
        let mine = self.covered.len() * other.pages;
        let theirs = other.covered.len() * self.pages;
        (mine, self.covered.len(), &other.path) > (theirs, other.covered.len(), &self.path)
    }
}

impl Batcher {
    fn expire(&mut self, now: i64) {
        self.requested.retain(|_, at| now - *at < QUERY_CACHE_SECS);
        self.missed.retain(|_, at| now - *at < QUERY_CACHE_SECS);
        self.single.retain(|_, at| now - *at < QUERY_CACHE_SECS);
        self.hopeless
            .retain(|_, (_, at)| now - *at < QUERY_CACHE_SECS);
    }

    /// 给这封待补击杀挑一次批量查询；不划算（或只有它自己）时返回 `None`，走逐封。
    pub async fn plan(
        &mut self,
        db: &KillsDb,
        now: i64,
        ttl: i64,
        kill_id: i64,
        ts: i64,
    ) -> Result<Option<Query>, sqlx::Error> {
        self.expire(now);
        let Some((year, month, start, end)) = month_range(ts) else {
            return Ok(None);
        };
        let Some(system) = db.system_of(kill_id).await? else {
            return Ok(None);
        };
        let wanted: Vec<(i64, i64)> = db
            .wanted_in(system, start, end, now, ttl)
            .await?
            .into_iter()
            .filter(|(id, _)| !self.missed.contains_key(id))
            .collect();
        if wanted.len() < 2 || !wanted.iter().any(|(id, _)| *id == kill_id) {
            return Ok(None);
        }
        if self
            .hopeless
            .get(&(system, start))
            .is_some_and(|(count, _)| wanted.len() <= *count)
        {
            return Ok(None);
        }
        let local = db
            .local_kills(system, start.min(now - PAST_MAX), end.max(now + 1))
            .await?;
        let in_month = |kill: &&LocalKill| kill.ts >= start && kill.ts < end;
        let pages = |total: usize| total.div_ceil(PAGE_SIZE).max(1);
        let base = format!("solarSystemID/{system}");
        let calendar = format!("year/{year}/month/{month}");
        let all: Vec<i64> = wanted.iter().map(|(id, _)| *id).collect();

        let mut candidates = Vec::new();
        let path = format!("{base}/{calendar}");
        candidates.push(Candidate {
            key: path.clone(),
            path,
            covered: all.clone(),
            pages: pages(local.values().filter(in_month).count()),
        });
        let oldest_wanted = wanted.iter().map(|(_, ts)| *ts).min().unwrap_or(ts);
        if oldest_wanted > now - PAST_MAX {
            let seconds = ((now - oldest_wanted) / 3600 + 1) * 3600;
            let seconds = seconds.clamp(PAST_MIN, PAST_MAX);
            candidates.push(Candidate {
                // 秒数随时间变化，仍算同一种查询
                key: format!("{base}/pastSeconds"),
                path: format!("{base}/pastSeconds/{seconds}"),
                covered: all,
                pages: pages(
                    local
                        .values()
                        .filter(|kill| kill.ts >= now - seconds)
                        .count(),
                ),
            });
        }
        let entities: HashSet<Entity> = wanted
            .iter()
            .filter_map(|(id, _)| local.get(id))
            .flat_map(|kill| kill.named.iter().copied())
            .collect();
        let mut totals: HashMap<Entity, usize> = HashMap::new();
        for kill in local.values().filter(in_month) {
            let ships = kill.attacker_ships.iter().map(|id| Entity::ShipType(*id));
            let involved: HashSet<Entity> = kill.named.iter().copied().chain(ships).collect();
            for entity in involved.intersection(&entities) {
                *totals.entry(*entity).or_default() += 1;
            }
        }
        for (entity, total) in totals {
            let covered: Vec<i64> = wanted
                .iter()
                .map(|(id, _)| *id)
                .filter(|id| local.get(id).is_some_and(|kill| kill.involves(entity)))
                .collect();
            let path = format!("{base}/{}/{calendar}", entity.segment());
            candidates.push(Candidate {
                key: path.clone(),
                path,
                covered,
                pages: pages(total),
            });
        }

        let mut best: Option<Candidate> = None;
        for candidate in candidates {
            let worth = candidate.pages < candidate.covered.len() && candidate.pages <= MAX_PAGES;
            if worth
                && !self.requested.contains_key(&candidate.key)
                && best.as_ref().is_none_or(|best| candidate.better_than(best))
            {
                best = Some(candidate);
            }
        }
        let Some(best) = best else {
            self.hopeless.insert((system, start), (wanted.len(), now));
            return Ok(None);
        };
        self.requested.insert(best.key, now);
        let targets: HashSet<i64> = best.covered.into_iter().collect();
        let oldest = wanted
            .iter()
            .filter(|(id, _)| targets.contains(id))
            .map(|(_, ts)| *ts)
            .min()
            .unwrap_or(ts);
        debug!(
            path = %best.path,
            pages = best.pages,
            covers = targets.len(),
            wanted = wanted.len(),
            "zkill batch query planned"
        );
        Ok(Some(Query {
            path: best.path,
            pages: best.pages,
            next_page: 1,
            oldest,
            targets,
            is_retry: false,
        }))
    }

    /// 查询翻完了：应该带回却没带回的，之后走逐封。
    pub fn finish(&mut self, query: Query, now: i64) {
        self.claimed.clear();
        if query.is_retry {
            return;
        }
        for id in query.targets {
            self.missed.insert(id, now);
        }
    }

    /// 查询超时或出错：要补的立刻改走逐封，第一次失败的记下来，过几分钟再请求一次。
    pub fn fail(&mut self, query: Query, now: i64) {
        if query.is_retry {
            self.finish(query, now);
            return;
        }
        self.slow.extend(query.targets.iter().copied());
        let retry = Query {
            path: query.path.clone(),
            targets: HashSet::new(),
            is_retry: true,
            ..query
        };
        self.finish(query, now);
        self.retries.push(Retry {
            query: retry,
            due: now + RETRY_AFTER_SECS,
        });
    }

    pub fn take_due_retry(&mut self, now: i64) -> Option<Query> {
        let index = self.retries.iter().position(|retry| retry.due <= now)?;
        Some(self.retries.remove(index).query)
    }

    pub fn retries_pending(&self) -> usize {
        self.retries.len()
    }

    /// 已经确定要逐封取的
    pub fn decided_single(&self, kill_id: i64) -> bool {
        self.missed.contains_key(&kill_id) || self.single.contains_key(&kill_id)
    }
}
