//! 同地点活动：找和某角色多次在同一星系、同一天出现，却从没上过同一封击杀的角色。
//!
//! 两个独立的偶然概率相乘（Fisher 合并）：
//! - 地点：共同星系有多难撞上。热门星系（常客多）几乎人人都去，权重很低。
//! - 同步：在共同星系里，两人出现的日子撞到一起有多难。长期常驻、天天都在的人在这一项上说明不了什么。
//!
//! 没有手调的权重和阈值。

use std::collections::{HashMap, HashSet};

use sqlx::{Row, SqlitePool};

use crate::db::KillsDb;
use crate::model::{Copresence, CopresencePilot, CopresenceSystem};
use crate::time::day_start;

const DAY: i64 = 86_400;
/// 最多返回多少个
pub const MAX_RESULTS: usize = 20;
/// 今天、昨天和星系常客数缓存多久
const RECENT_TTL: i64 = 3600;
const CHUNK: usize = 500;

/// 泊松二项分布的右尾 P(X ≥ k)：X 是独立伯努利（概率依次为 `probabilities`）之和。
/// 按天 DP 精确算；尾部直接相加（不用 1 − 前缀），很小的概率也不丢精度。
pub fn tail_probability(probabilities: &[f64], k: usize) -> f64 {
    let mut distribution = vec![0.0_f64; probabilities.len() + 1];
    distribution[0] = 1.0;
    for (seen, &p) in probabilities.iter().enumerate() {
        for count in (1..=seen + 1).rev() {
            distribution[count] = distribution[count] * (1.0 - p) + distribution[count - 1] * p;
        }
        distribution[0] *= 1.0 - p;
    }
    distribution.iter().skip(k).sum::<f64>().min(1.0)
}

/// 一个去过 `systems` 个星系的角色偶然去到某星系的概率；`residents` 是该星系的常客数，
/// `total` 是各星系常客数之和。
pub fn place_probability(systems: usize, residents: i64, total: i64) -> f64 {
    if total <= 0 {
        return 1.0;
    }
    (systems as f64 * residents as f64 / total as f64).min(1.0)
}

/// 超几何分布右尾 P(Y ≥ k)：`window` 天里一方占了 `a` 天，另一方随机占 `b` 天，重合至少 `k` 天。
pub fn hypergeometric_tail(window: usize, a: usize, b: usize, k: usize) -> f64 {
    let (a, b) = (a.min(window), b.min(window));
    // 重合天数最少是 a + b - window
    if k <= (a + b).saturating_sub(window) {
        return 1.0;
    }
    let mut ln_factorial = vec![0.0_f64; window + 1];
    for n in 2..=window {
        ln_factorial[n] = ln_factorial[n - 1] + (n as f64).ln();
    }
    let ln_choose = |n: usize, r: usize| ln_factorial[n] - ln_factorial[r] - ln_factorial[n - r];
    let total = ln_choose(window, b);
    (k..=a.min(b))
        .filter(|&y| b - y <= window - a)
        .map(|y| (ln_choose(a, y) + ln_choose(window - a, b - y) - total).exp())
        .sum::<f64>()
        .min(1.0)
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
}

/// 目标和一个候选人比较：地点和同步两项。
fn compare(
    id: i64,
    target: &Visits,
    other: &Visits,
    window: usize,
    residents: &HashMap<i64, i64>,
    total: i64,
) -> Candidate {
    let mut systems = Vec::new();
    let (mut mine, mut theirs) = (HashSet::new(), HashSet::new());
    let mut probabilities = Vec::with_capacity(target.len());
    for (system, days) in target {
        let count = residents.get(system).copied().unwrap_or(1);
        probabilities.push(place_probability(other.len(), count, total));
        if let Some(seen) = other.get(system) {
            mine.extend(days.iter().copied());
            theirs.extend(seen.iter().copied());
            systems.push(CopresenceSystem {
                system_id: *system,
                residents: count,
            });
        }
    }
    // 常客少的更说明问题，排前面
    systems.sort_by_key(|s| (s.residents, s.system_id));
    let same_days = mine.intersection(&theirs).count();
    let place_chance = tail_probability(&probabilities, systems.len());
    let time_chance = hypergeometric_tail(window, mine.len(), theirs.len(), same_days);
    Candidate {
        id,
        same_days,
        chance: fisher(place_chance, time_chance),
        place_chance,
        time_chance,
        systems,
    }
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
        let total: i64 = residents.values().sum();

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
        let window_days = usize::try_from(window).unwrap_or(1);
        let likely: Vec<Candidate> = visits
            .iter()
            .map(|(&other, seen)| compare(other, &target, seen, window_days, &residents, total))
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
