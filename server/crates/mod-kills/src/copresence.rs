//! 同地点活动：找和某角色多次在同一天出现在同一星系、却从没上过同一封击杀的角色。
//!
//! 每个候选按“纯属偶然能重合这么多天”的概率排序：某天目标去过的星系人越少、候选人活跃得越少，
//! 重合一次就越说明问题；天数越多概率指数级下降。没有手调的权重。

use std::collections::{BTreeMap, HashMap, HashSet};

use sqlx::{Row, SqlitePool};

use crate::db::KillsDb;
use crate::model::{Copresence, CopresencePilot, CopresenceShared};
use crate::time::{day_start, day_string};

const DAY: i64 = 86_400;
/// 最多返回多少个
pub const MAX_RESULTS: usize = 20;
/// 每个结果最多带多少条共同星系/日期
pub const MAX_SHARED: usize = 10;
/// 今天和昨天的全宇宙人数缓存多久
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

/// 目标某个活跃日里，一个活跃率为 `rate` 的角色偶然出现在同一星系的概率。
pub fn day_probability(rate: f64, pilots_in_systems: usize, pilots_that_day: i64) -> f64 {
    if pilots_that_day <= 0 {
        return 1.0;
    }
    (rate * pilots_in_systems as f64 / pilots_that_day as f64).min(1.0)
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

/// 某个 UTC 日出现过的角色（受害者或攻击者）写进 `kills_day_char`，人数记到 `kills_day_stat`。
/// 过去的日子算一次就一直用（回填写入新击杀时删掉该行）；今天和昨天超过一小时重算。
async fn ensure_day(pool: &SqlitePool, day: i64, now: i64) -> Result<i64, sqlx::Error> {
    let cached = sqlx::query("SELECT characters, computed_at FROM kills_day_stat WHERE day = ?")
        .bind(day)
        .fetch_optional(pool)
        .await?;
    if let Some(row) = cached {
        let computed_at: i64 = row.get(1);
        let recent = day >= now.div_euclid(DAY) - 1;
        let fresh = if recent {
            now - computed_at < RECENT_TTL
        } else {
            // 当天或次日算的那份是不完整的，过了这两天要再算一次
            computed_at >= (day + 2) * DAY
        };
        if fresh {
            return Ok(row.get(0));
        }
    }
    let (from, to) = (day * DAY, (day + 1) * DAY);
    let mut transaction = pool.begin_with("BEGIN IMMEDIATE").await?;
    sqlx::query("DELETE FROM kills_day_char WHERE day = ?")
        .bind(day)
        .execute(&mut *transaction)
        .await?;
    let characters = sqlx::query(
        "INSERT INTO kills_day_char (character_id, day)
         SELECT victim_character, ?1 FROM kills_kill WHERE ts >= ?2 AND ts < ?3 AND victim_character IS NOT NULL
         UNION
         SELECT a.character_id, ?1 FROM kills_kill k JOIN kills_attacker a ON a.kill_id = k.kill_id
         WHERE k.ts >= ?2 AND k.ts < ?3 AND a.character_id IS NOT NULL",
    )
    .bind(day)
    .bind(from)
    .bind(to)
    .execute(&mut *transaction)
    .await?
    .rows_affected();
    let characters = i64::try_from(characters).unwrap_or(i64::MAX);
    sqlx::query("INSERT INTO kills_day_stat (day, characters, computed_at) VALUES (?,?,?) ON CONFLICT(day) DO UPDATE SET characters = excluded.characters, computed_at = excluded.computed_at")
        .bind(day)
        .bind(characters)
        .bind(now)
        .execute(&mut *transaction)
        .await?;
    transaction.commit().await?;
    Ok(characters)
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

struct Candidate {
    id: i64,
    shared_days: usize,
    chance: f64,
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

        // 目标的活跃 (日, 星系) 和小时分布
        let rows = sqlx::query(
            "SELECT ts, system_id FROM kills_kill WHERE ts >= ?2 AND kill_id IN (
                SELECT kill_id FROM kills_kill WHERE victim_character = ?1
                UNION SELECT kill_id FROM kills_attacker WHERE character_id = ?1)",
        )
        .bind(id)
        .bind(first * DAY)
        .fetch_all(pool)
        .await?;
        let mut active: BTreeMap<i64, HashSet<i64>> = BTreeMap::new();
        let mut hours = [0.0_f64; 24];
        for row in &rows {
            let ts: i64 = row.get(0);
            active
                .entry(ts.div_euclid(DAY))
                .or_default()
                .insert(row.get(1));
            hours[hour_of(ts)] += 1.0;
        }
        if active.is_empty() {
            return Ok(result);
        }

        let mut day_characters = HashMap::new();
        for day in first..=today {
            day_characters.insert(day, ensure_day(pool, day, now).await?);
        }

        let excluded = met(pool, id).await?;
        // 每个目标活跃日里那些星系的人数之和，和每个候选重合过的 (日, 星系, 当天人数)
        let mut crowd: BTreeMap<i64, usize> = BTreeMap::new();
        let mut shared: HashMap<i64, Vec<(i64, i64, usize)>> = HashMap::new();
        for (&day, systems) in &active {
            for &system in systems {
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
                let present: HashSet<i64> = rows
                    .iter()
                    .flat_map(|row| [row.get::<Option<i64>, _>(0), row.get::<Option<i64>, _>(1)])
                    .flatten()
                    .collect();
                *crowd.entry(day).or_default() += present.len();
                for &other in present.iter().filter(|other| !excluded.contains(other)) {
                    shared
                        .entry(other)
                        .or_default()
                        .push((day, system, present.len()));
                }
            }
        }
        result.candidates_tested = shared.len();
        if shared.is_empty() {
            return Ok(result);
        }

        // 每个候选在窗口里活跃了几天
        let ids: Vec<i64> = shared.keys().copied().collect();
        let mut active_days: HashMap<i64, i64> = HashMap::new();
        for chunk in ids.chunks(CHUNK) {
            let sql = format!(
                "SELECT character_id, COUNT(*) FROM kills_day_char WHERE character_id IN ({}) AND day >= ? AND day <= ? GROUP BY character_id",
                marks(chunk.len())
            );
            let mut query = sqlx::query(sqlx::AssertSqlSafe(sql.as_str()));
            for other in chunk {
                query = query.bind(other);
            }
            for row in query.bind(first).bind(today).fetch_all(pool).await? {
                active_days.insert(row.get(0), row.get(1));
            }
        }

        let tested = shared.len() as f64;
        let mut likely: Vec<Candidate> = Vec::new();
        for (&other, places) in &shared {
            let shared_days = places.iter().map(|p| p.0).collect::<HashSet<_>>().len();
            // 今天的缓存最多旧一小时，候选的活跃日数不会少于重合日数
            let days_seen = active_days
                .get(&other)
                .copied()
                .unwrap_or(0)
                .max(i64::try_from(shared_days).unwrap_or(0));
            let rate = days_seen as f64 / window as f64;
            let probabilities: Vec<f64> = crowd
                .iter()
                .map(|(day, &pilots)| {
                    day_probability(rate, pilots, day_characters.get(day).copied().unwrap_or(0))
                })
                .collect();
            let chance = tail_probability(&probabilities, shared_days);
            // 比了 M 个人，偶然撞出这么低概率的期望人数还不到一个才算
            if tested * chance < 1.0 {
                likely.push(Candidate {
                    id: other,
                    shared_days,
                    chance,
                });
            }
        }

        let likely_ids: Vec<i64> = likely.iter().map(|c| c.id).collect();
        let mut their_hours: HashMap<i64, [f64; 24]> = HashMap::new();
        for (other, ts) in appearances(pool, &likely_ids, first * DAY).await? {
            their_hours.entry(other).or_insert([0.0; 24])[hour_of(ts)] += 1.0;
        }
        let mut results: Vec<CopresencePilot> = likely
            .into_iter()
            .map(|candidate| {
                let mut places = shared.remove(&candidate.id).unwrap_or_default();
                // 人越少越说明问题，排前面；同样多时新的在前
                places.sort_by(|a, b| a.2.cmp(&b.2).then(b.0.cmp(&a.0)).then(a.1.cmp(&b.1)));
                CopresencePilot {
                    character_id: candidate.id,
                    shared_days: candidate.shared_days,
                    chance: candidate.chance,
                    hour_similarity: their_hours
                        .get(&candidate.id)
                        .map_or(0.0, |theirs| cosine(&hours, theirs)),
                    shared: places
                        .into_iter()
                        .take(MAX_SHARED)
                        .map(|(day, system, pilots)| CopresenceShared {
                            system_id: system,
                            day: day_string(day * DAY),
                            pilots,
                        })
                        .collect(),
                }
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
