//! 同地点活动：找和某角色多次在同一星系、同一天出现，却从没上过同一封击杀的角色。
//!
//! 候选人本来就是“和目标同一天在同一星系出现过至少一次”才进名单的，所以两项都只看在这个前提下
//! 多出来的部分，即 P(≥k) / P(≥1)：只重合一次什么也说明不了。
//!
//! 两个独立的偶然概率相乘（Fisher 合并）：
//! - 地点：共同的地方有多难撞上。地方按全宇宙统一的划分：已知空间用星座，虫洞每个星系单独一处
//!   （见 `constellations`）。基准不是公式，而是候选人群的实际分布：每个地方有多大比例的候选人也去过
//!   （留一法，不算这个候选人自己），再按这个候选人去过的地方多少折算。真实玩家按地理成片活动，
//!   这样热门片区里人人都去的地方不加分，只有少数人去的地方重合才算数。
//! - 同步：在共同星系里，两人出现的日子撞到一起有多难。长期常驻、天天都在的人在这一项上说明不了什么。
//!
//! 没有手调的权重和阈值。

use std::collections::{HashMap, HashSet};

use sqlx::{Row, SqlitePool};

use crate::constellations::{Constellations, Unit, WORMHOLE_SYSTEMS};
use crate::db::KillsDb;
use crate::model::{
    Copresence, CopresenceArea, CopresenceBaseline, CopresencePilot, CopresenceSystem,
};
use crate::time::day_start;

const DAY: i64 = 86_400;
/// 最多返回多少个
pub const MAX_RESULTS: usize = 20;
/// 今天、昨天和星系常客数缓存多久
const RECENT_TTL: i64 = 3600;
const CHUNK: usize = 500;

/// ln(eᵃ + eᵇ)
fn ln_add(a: f64, b: f64) -> f64 {
    let (high, low) = if a > b { (a, b) } else { (b, a) };
    if low == f64::NEG_INFINITY {
        high
    } else {
        high + (low - high).exp().ln_1p()
    }
}

/// 两个对数概率的比；分母为 0（含下溢）时按 1 处理。
fn ratio(ln_numerator: f64, ln_denominator: f64) -> f64 {
    if ln_denominator.is_finite() {
        (ln_numerator - ln_denominator).exp().min(1.0)
    } else {
        1.0
    }
}

/// 互相独立的几次尝试（各自概率 `p`，泊松二项分布）里，已知至少成功 1 次时至少成功 `k` 次的概率。
pub fn place_tail(probabilities: &[f64], k: usize) -> f64 {
    if k <= 1 {
        return 1.0;
    }
    // dist[j] 是恰好 j 次的对数概率，dist[k] 收 ≥k
    let mut dist = vec![f64::NEG_INFINITY; k + 1];
    dist[0] = 0.0;
    let mut ln_none = 0.0_f64;
    for &p in probabilities {
        let (hit, miss) = (p.ln(), (-p).ln_1p());
        ln_none += miss;
        dist[k] = ln_add(dist[k], dist[k - 1] + hit);
        for j in (1..k).rev() {
            dist[j] = ln_add(dist[j] + miss, dist[j - 1] + hit);
        }
        dist[0] += miss;
    }
    ratio(dist[k], (-ln_none.exp_m1()).ln())
}

/// 一个去过 `units` 处的候选人偶然去到某处的概率：`share` 是其他候选人里去过那里的比例，
/// `mean_units` 是所有候选人平均去过几处。
pub fn place_probability(share: f64, units: usize, mean_units: f64) -> f64 {
    if mean_units <= 0.0 {
        return 1.0;
    }
    (share * units as f64 / mean_units).min(1.0)
}

/// 超几何分布：`window` 天里一方占了 `a` 天，另一方随机占 `b` 天，已知至少重合 1 天时
/// 重合至少 `k` 天的概率。
pub fn time_tail(window: usize, a: usize, b: usize, k: usize) -> f64 {
    let (a, b) = (a.min(window), b.min(window));
    // 重合天数最少是 a + b - window
    if k <= 1 || k <= (a + b).saturating_sub(window) {
        return 1.0;
    }
    let mut ln_factorial = vec![0.0_f64; window + 1];
    for n in 2..=window {
        ln_factorial[n] = ln_factorial[n - 1] + (n as f64).ln();
    }
    let ln_choose = |n: usize, r: usize| ln_factorial[n] - ln_factorial[r] - ln_factorial[n - r];
    let total = ln_choose(window, b);
    let ln_at_least = |k: usize| {
        (k..=a.min(b))
            .filter(|&y| b - y <= window - a)
            .map(|y| ln_choose(a, y) + ln_choose(window - a, b - y) - total)
            .fold(f64::NEG_INFINITY, ln_add)
    };
    ratio(ln_at_least(k), ln_at_least(1))
}

/// 两个独立概率的 Fisher 合并：x = p·q，结果是 x(1 − ln x)。
pub fn fisher(p: f64, q: f64) -> f64 {
    let x = p * q;
    if x <= 0.0 {
        return 0.0;
    }
    (x * (1.0 - x.ln())).min(1.0)
}

fn cosine(a: &[f64; 24], b: &[f64; 24]) -> f64 {
    let dot: f64 = a.iter().zip(b).map(|(x, y)| x * y).sum();
    let norm = |v: &[f64; 24]| v.iter().map(|x| x * x).sum::<f64>().sqrt();
    let scale = norm(a) * norm(b);
    if scale > 0.0 {
        (dot / scale).min(1.0)
    } else {
        0.0
    }
}

fn hour_of(ts: i64) -> usize {
    usize::try_from(ts.rem_euclid(DAY) / 3600).unwrap_or(0)
}

fn marks(count: usize) -> String {
    vec!["?"; count].join(",")
}

/// 某个 UTC 日谁在哪个星系出现过（受害者或攻击者）写进 `kills_day_seen`，当天人数记到
/// `kills_seen_stat`。过去的日子算一次就一直用（回填写入新击杀时删掉该行）；今天和昨天超过一小时重算。
async fn ensure_day(pool: &SqlitePool, day: i64, now: i64) -> Result<(), sqlx::Error> {
    let cached = sqlx::query("SELECT computed_at FROM kills_seen_stat WHERE day = ?")
        .bind(day)
        .fetch_optional(pool)
        .await?;
    if let Some(row) = cached {
        let computed_at: i64 = row.get(0);
        let recent = day >= now.div_euclid(DAY) - 1;
        let fresh = if recent {
            now - computed_at < RECENT_TTL
        } else {
            // 当天或次日算的那份是不完整的，过了这两天要再算一次
            computed_at >= (day + 2) * DAY
        };
        if fresh {
            return Ok(());
        }
    }
    let (from, to) = (day * DAY, (day + 1) * DAY);
    let mut transaction = pool.begin_with("BEGIN IMMEDIATE").await?;
    sqlx::query("DELETE FROM kills_day_seen WHERE day = ?")
        .bind(day)
        .execute(&mut *transaction)
        .await?;
    sqlx::query(
        "INSERT INTO kills_day_seen (character_id, day, system_id)
         SELECT victim_character, ?1, system_id FROM kills_kill WHERE ts >= ?2 AND ts < ?3 AND victim_character IS NOT NULL
         UNION
         SELECT a.character_id, ?1, k.system_id FROM kills_kill k JOIN kills_attacker a ON a.kill_id = k.kill_id
         WHERE k.ts >= ?2 AND k.ts < ?3 AND a.character_id IS NOT NULL",
    )
    .bind(day)
    .bind(from)
    .bind(to)
    .execute(&mut *transaction)
    .await?;
    sqlx::query("INSERT INTO kills_seen_stat (day, characters, computed_at) SELECT ?1, COUNT(DISTINCT character_id), ?2 FROM kills_day_seen WHERE day = ?1 ON CONFLICT(day) DO UPDATE SET characters = excluded.characters, computed_at = excluded.computed_at")
        .bind(day)
        .bind(now)
        .execute(&mut *transaction)
        .await?;
    transaction.commit().await?;
    Ok(())
}

/// 从 `first` 那天起每个星系的常客数（不同角色数），缓存一小时。
async fn residents(
    pool: &SqlitePool,
    first: i64,
    now: i64,
) -> Result<HashMap<i64, i64>, sqlx::Error> {
    let load = || {
        sqlx::query(
            "SELECT system_id, residents FROM kills_system_stat WHERE first_day = ? AND computed_at > ?",
        )
        .bind(first)
        .bind(now - RECENT_TTL)
        .fetch_all(pool)
    };
    let mut rows = load().await?;
    if rows.is_empty() {
        let mut transaction = pool.begin_with("BEGIN IMMEDIATE").await?;
        sqlx::query("DELETE FROM kills_system_stat WHERE first_day = ? OR computed_at <= ?")
            .bind(first)
            .bind(now - RECENT_TTL)
            .execute(&mut *transaction)
            .await?;
        sqlx::query("INSERT INTO kills_system_stat (first_day, system_id, residents, computed_at) SELECT ?1, system_id, COUNT(DISTINCT character_id), ?2 FROM kills_day_seen WHERE day >= ?1 GROUP BY system_id")
            .bind(first)
            .bind(now)
            .execute(&mut *transaction)
            .await?;
        transaction.commit().await?;
        rows = load().await?;
    }
    Ok(rows.iter().map(|row| (row.get(0), row.get(1))).collect())
}

/// 和目标上过同一封击杀的全部角色（不分同边对立、不限时间），含目标自己。
async fn met(pool: &SqlitePool, id: i64) -> Result<HashSet<i64>, sqlx::Error> {
    let rows = sqlx::query(
        "WITH mine AS (
            SELECT kill_id FROM kills_kill WHERE victim_character = ?1
            UNION SELECT kill_id FROM kills_attacker WHERE character_id = ?1
         )
         SELECT victim_character FROM kills_kill WHERE kill_id IN mine AND victim_character IS NOT NULL
         UNION SELECT character_id FROM kills_attacker WHERE kill_id IN mine AND character_id IS NOT NULL",
    )
    .bind(id)
    .fetch_all(pool)
    .await?;
    let mut met: HashSet<i64> = rows.iter().map(|row| row.get(0)).collect();
    met.insert(id);
    Ok(met)
}

/// 某些角色在 `from` 之后每封击杀的时间（同一封只算一次）。
async fn appearances(
    pool: &SqlitePool,
    ids: &[i64],
    from: i64,
) -> Result<Vec<(i64, i64)>, sqlx::Error> {
    let mut found = Vec::new();
    for chunk in ids.chunks(CHUNK) {
        let list = marks(chunk.len());
        let sql = format!(
            "SELECT character, ts FROM (
                SELECT victim_character AS character, ts, kill_id FROM kills_kill
                WHERE victim_character IN ({list}) AND ts >= ?
                UNION
                SELECT a.character_id, k.ts, k.kill_id FROM kills_attacker a JOIN kills_kill k ON k.kill_id = a.kill_id
                WHERE a.character_id IN ({list}) AND k.ts >= ?
             )"
        );
        let mut query = sqlx::query(sqlx::AssertSqlSafe(sql.as_str()));
        for _ in 0..2 {
            for id in chunk {
                query = query.bind(id);
            }
            query = query.bind(from);
        }
        found.extend(
            query
                .fetch_all(pool)
                .await?
                .iter()
                .map(|row| (row.get::<i64, _>(0), row.get::<i64, _>(1))),
        );
    }
    Ok(found)
}

/// 星系 → 出现过的日子
type Visits = HashMap<i64, HashSet<i64>>;

struct Candidate {
    id: i64,
    same_days: usize,
    chance: f64,
    place_chance: f64,
    time_chance: f64,
    systems: Vec<CopresenceSystem>,
    shared_areas: Vec<CopresenceArea>,
    baseline: Vec<CopresenceBaseline>,
}

/// 各处的角色数
type UnitPilots = HashMap<Unit, i64>;

/// 比较时各候选人共用的数据。
struct Universe {
    window: usize,
    /// 每个星系的常客数
    residents: HashMap<i64, i64>,
    constellations: Constellations,
    /// 候选人数 M
    candidates: usize,
    /// 候选人平均去过几处
    mean_units: f64,
    /// 各处有多少候选人去过（只统计目标去过的地方）
    visited: HashMap<Unit, usize>,
    /// 目标去过的地方，人数是该处的角色数
    units: Vec<(Unit, CopresenceArea)>,
}

/// 目标和一个候选人比较：地点和同步两项。
fn compare(id: i64, target: &Visits, other: &Visits, universe: &Universe) -> Candidate {
    let mut systems = Vec::new();
    let (mut mine, mut theirs) = (HashSet::new(), HashSet::new());
    for (system, days) in target {
        if let Some(seen) = other.get(system) {
            mine.extend(days.iter().copied());
            theirs.extend(seen.iter().copied());
            systems.push(CopresenceSystem {
                system_id: *system,
                residents: universe.residents.get(system).copied().unwrap_or(1),
            });
        }
    }
    let other_units: HashSet<Unit> = other
        .keys()
        .map(|&system| Unit::of(system, &universe.constellations))
        .collect();
    // 留一法：别的候选人里去过这里的比例；只有一个候选人时没有基准
    let share = |unit: &Unit| {
        if universe.candidates < 2 {
            return 1.0;
        }
        let others = universe.visited.get(unit).copied().unwrap_or(0)
            - usize::from(other_units.contains(unit));
        others as f64 / (universe.candidates - 1) as f64
    };
    let probabilities: Vec<f64> = universe
        .units
        .iter()
        .map(|(unit, _)| place_probability(share(unit), other_units.len(), universe.mean_units))
        .collect();
    let mut baseline: Vec<CopresenceBaseline> = universe
        .units
        .iter()
        .filter(|(unit, _)| other_units.contains(unit))
        .map(|(unit, area)| CopresenceBaseline {
            unit_id: area.id,
            share: share(unit),
        })
        .collect();
    baseline.sort_by(|a, b| a.share.total_cmp(&b.share).then(a.unit_id.cmp(&b.unit_id)));
    let mut shared_areas: Vec<CopresenceArea> = universe
        .units
        .iter()
        .filter(|(unit, _)| other_units.contains(unit))
        .map(|(_, area)| area.clone())
        .collect();
    shared_areas.sort_by_key(|area| (area.pilots, area.id));
    // 常客少的更说明问题，排前面
    systems.sort_by_key(|s| (s.residents, s.system_id));
    let same_days = mine.intersection(&theirs).count();
    let place_chance = if universe.candidates < 2 {
        1.0
    } else {
        place_tail(&probabilities, shared_areas.len())
    };
    let time_chance = time_tail(universe.window, mine.len(), theirs.len(), same_days);
    Candidate {
        id,
        same_days,
        chance: fisher(place_chance, time_chance),
        place_chance,
        time_chance,
        systems,
        shared_areas,
        baseline,
    }
}

/// 各处（星座或虫洞星系）里任一星系出现过的不同角色数，缓存一小时。
async fn unit_pilots(pool: &SqlitePool, first: i64, now: i64) -> Result<UnitPilots, sqlx::Error> {
    let load = || {
        sqlx::query(
            "SELECT unit, pilots FROM kills_unit_stat WHERE first_day = ? AND computed_at > ?",
        )
        .bind(first)
        .bind(now - RECENT_TTL)
        .fetch_all(pool)
    };
    let mut rows = load().await?;
    if rows.is_empty() {
        let mut transaction = pool.begin_with("BEGIN IMMEDIATE").await?;
        sqlx::query("DELETE FROM kills_unit_stat WHERE first_day = ? OR computed_at <= ?")
            .bind(first)
            .bind(now - RECENT_TTL)
            .execute(&mut *transaction)
            .await?;
        // 和 `Unit::of` 同一个规则：虫洞星系和没有星座信息的星系各自一处（编码为负）
        sqlx::query(
            "INSERT INTO kills_unit_stat (first_day, unit, pilots, computed_at)
             SELECT ?1, unit, COUNT(DISTINCT character_id), ?2 FROM (
               SELECT s.character_id AS character_id,
                      CASE WHEN s.system_id BETWEEN ?3 AND ?4 OR c.constellation_id IS NULL
                           THEN -s.system_id ELSE c.constellation_id END AS unit
               FROM kills_day_seen s LEFT JOIN kills_constellation c ON c.system_id = s.system_id
               WHERE s.day >= ?1
             ) GROUP BY unit",
        )
        .bind(first)
        .bind(now)
        .bind(*WORMHOLE_SYSTEMS.start())
        .bind(*WORMHOLE_SYSTEMS.end())
        .execute(&mut *transaction)
        .await?;
        transaction.commit().await?;
        rows = load().await?;
    }
    Ok(rows
        .iter()
        .map(|row| (Unit::from_code(row.get(0)), row.get(1)))
        .collect())
}

impl KillsDb {
    /// `days` 是往前看的天数（含今天）；库里没那么久时按实际天数算。
    pub async fn copresence(
        &self,
        id: i64,
        days: u32,
        now: i64,
    ) -> Result<Copresence, sqlx::Error> {
        self.ready().await?;
        let pool = self.pool();
        let today = now.div_euclid(DAY);
        let covered = self.coverage_start().await?;
        let first = (today - i64::from(days.max(1)) + 1)
            .max(covered.map_or(today, |ts| day_start(ts) / DAY))
            .min(today);
        let window = today - first + 1;
        let mut result = Copresence {
            window_days: window,
            candidates_tested: 0,
            results: Vec::new(),
        };

        // 目标去过的星系和日子，以及小时分布
        let rows = sqlx::query(
            "SELECT ts, system_id FROM kills_kill WHERE ts >= ?2 AND ts < ?3 AND kill_id IN (
                SELECT kill_id FROM kills_kill WHERE victim_character = ?1
                UNION SELECT kill_id FROM kills_attacker WHERE character_id = ?1)",
        )
        .bind(id)
        .bind(first * DAY)
        .bind((today + 1) * DAY)
        .fetch_all(pool)
        .await?;
        let mut target = Visits::new();
        let mut hours = [0.0_f64; 24];
        for row in &rows {
            let ts: i64 = row.get(0);
            target
                .entry(row.get(1))
                .or_default()
                .insert(ts.div_euclid(DAY));
            hours[hour_of(ts)] += 1.0;
        }
        if target.is_empty() {
            return Ok(result);
        }

        for day in first..=today {
            ensure_day(pool, day, now).await?;
        }
        let residents = residents(pool, first, now).await?;

        // 候选：和目标同一天在同一星系出现过、又没同场过的
        let excluded = met(pool, id).await?;
        let mut visits: HashMap<i64, Visits> = HashMap::new();
        for (&system, days) in &target {
            for &day in days {
                let rows = sqlx::query(
                    "SELECT k.victim_character, a.character_id FROM kills_kill k
                     LEFT JOIN kills_attacker a ON a.kill_id = k.kill_id
                     WHERE k.system_id = ? AND k.ts >= ? AND k.ts < ?",
                )
                .bind(system)
                .bind(day * DAY)
                .bind((day + 1) * DAY)
                .fetch_all(pool)
                .await?;
                for row in &rows {
                    for other in [row.get::<Option<i64>, _>(0), row.get::<Option<i64>, _>(1)]
                        .into_iter()
                        .flatten()
                        .filter(|other| !excluded.contains(other))
                    {
                        // 直接记下看到的这一次：今天的缓存最多旧一小时
                        visits
                            .entry(other)
                            .or_default()
                            .entry(system)
                            .or_default()
                            .insert(day);
                    }
                }
            }
        }
        result.candidates_tested = visits.len();
        if visits.is_empty() {
            return Ok(result);
        }

        let ids: Vec<i64> = visits.keys().copied().collect();
        for chunk in ids.chunks(CHUNK) {
            let sql = format!(
                "SELECT character_id, system_id, day FROM kills_day_seen WHERE character_id IN ({}) AND day >= ? AND day <= ?",
                marks(chunk.len())
            );
            let mut query = sqlx::query(sqlx::AssertSqlSafe(sql.as_str()));
            for other in chunk {
                query = query.bind(other);
            }
            for row in query.bind(first).bind(today).fetch_all(pool).await? {
                if let Some(seen) = visits.get_mut(&row.get(0)) {
                    seen.entry(row.get(1)).or_default().insert(row.get(2));
                }
            }
        }

        let tested = visits.len() as f64;
        let constellations = self.constellations().await?;
        let unit_pilots = unit_pilots(pool, first, now).await?;
        let mut by_unit: HashMap<Unit, Vec<i64>> = HashMap::new();
        for &system in target.keys() {
            by_unit
                .entry(Unit::of(system, &constellations))
                .or_default()
                .push(system);
        }
        let mut units: Vec<(Unit, CopresenceArea)> = by_unit
            .into_iter()
            .map(|(unit, mut systems)| {
                systems.sort_unstable();
                let area = CopresenceArea {
                    kind: unit.kind().to_owned(),
                    id: unit.id(),
                    systems,
                    pilots: unit_pilots.get(&unit).copied().unwrap_or(1),
                };
                (unit, area)
            })
            .collect();
        units.sort_by_key(|(unit, _)| *unit);
        // 候选人各去过哪些地方（按目标去过的地方统计），和平均每人去过几处
        let mut visited: HashMap<Unit, usize> = HashMap::new();
        let mut total_units = 0_usize;
        for seen in visits.values() {
            let own: HashSet<Unit> = seen
                .keys()
                .map(|&system| Unit::of(system, &constellations))
                .collect();
            total_units += own.len();
            for (unit, _) in &units {
                if own.contains(unit) {
                    *visited.entry(*unit).or_default() += 1;
                }
            }
        }
        let universe = Universe {
            window: usize::try_from(window).unwrap_or(1),
            residents,
            constellations,
            candidates: visits.len(),
            mean_units: total_units as f64 / visits.len() as f64,
            visited,
            units,
        };
        let likely: Vec<Candidate> = visits
            .iter()
            .map(|(&other, seen)| compare(other, &target, seen, &universe))
            // 比了 M 个人，偶然撞出这么低概率的期望人数还不到一个才算
            .filter(|candidate| tested * candidate.chance < 1.0)
            .collect();

        let likely_ids: Vec<i64> = likely.iter().map(|c| c.id).collect();
        let mut their_hours: HashMap<i64, [f64; 24]> = HashMap::new();
        for (other, ts) in appearances(pool, &likely_ids, first * DAY).await? {
            their_hours.entry(other).or_insert([0.0; 24])[hour_of(ts)] += 1.0;
        }
        let mut results: Vec<CopresencePilot> = likely
            .into_iter()
            .map(|candidate| CopresencePilot {
                character_id: candidate.id,
                same_days: candidate.same_days,
                chance: candidate.chance,
                place_chance: candidate.place_chance,
                time_chance: candidate.time_chance,
                hour_similarity: their_hours
                    .get(&candidate.id)
                    .map_or(0.0, |theirs| cosine(&hours, theirs)),
                systems: candidate.systems,
                shared_areas: candidate.shared_areas,
                baseline: candidate.baseline,
            })
            .collect();
        results.sort_by(|a, b| {
            a.chance
                .total_cmp(&b.chance)
                .then(b.hour_similarity.total_cmp(&a.hour_similarity))
                .then(a.character_id.cmp(&b.character_id))
        });
        results.truncate(MAX_RESULTS);
        result.results = results;
        Ok(result)
    }
}
