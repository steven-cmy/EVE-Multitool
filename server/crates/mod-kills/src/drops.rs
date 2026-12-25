//! 疑似投送（hot drop）：近 7 天每个星系有几次、最近一次在什么时候。
//!
//! 击杀邮件不写攻击者是怎么来的，只能推断：攻击者里有黑隐特勤舰，或有旗舰而受害者不是旗舰，
//! 就当作一次投送。双方旗舰会战不算。高安不能开诱导力场，那里的结果没有意义，由调用方略过。
//!
//! 只给次数和时间，不给概率：用 2026 年 12 月的真实击杀试算，刚发生过投送的星系接下来一小时再有
//! 投送的比例很低（最高的几个约 10%）；次数多的星系，也可能只是那里跳的船多。

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, RwLock};
use std::time::Duration;

use eve_mod_sde::service::SdeService;
use sqlx::Row;
use tracing::warn;

use crate::camps::{fetch_categories, fetch_group, side, Side, Types};
use crate::db::KillsDb;
use crate::model::{KillDrops, SystemDrops};

/// 往前看多久（秒）。
pub const WINDOW_SECS: i64 = 7 * 86_400;
/// 同一星系的击杀相隔不超过这么久（秒），算同一次。
const FIGHT_GAP_SECS: i64 = 900;
/// 一次交战里被毁的旗舰和攻击者都不少于这么多，就是旗舰会战。
const BATTLE_CAPITALS: usize = 3;
const BATTLE_ATTACKERS: usize = 30;
/// 多久重算一次；有物品没查到时更快重试。
const REFRESH: Duration = Duration::from_secs(600);
const RETRY: Duration = Duration::from_secs(60);
/// 虫洞星系的 ID 从这里开始，跳不过去。
const WORMHOLE_MIN: i64 = 31_000_000;

const BLACK_OPS: i64 = 898;
/// 航母、无畏舰、长枪无畏舰、战力辅助舰、超级航母、泰坦。
const CAPITALS: [i64; 6] = [547, 485, 4594, 1538, 659, 30];

#[derive(Debug, Clone)]
pub struct DropKill {
    pub ts: i64,
    pub system: i64,
    pub victim_side: Option<Side>,
    pub victim_ship: i64,
    /// 玩家攻击者：角色、所属、舰船
    pub attackers: Vec<(i64, Option<Side>, Option<i64>)>,
}

fn is_capital(types: &Types, ship: i64) -> bool {
    types
        .group(ship)
        .is_some_and(|group| CAPITALS.contains(&group))
}

impl DropKill {
    fn counts(&self, types: &Types) -> bool {
        let internal = self.victim_side.is_some()
            && self
                .attackers
                .iter()
                .all(|(_, side, _)| *side == self.victim_side);
        !self.attackers.is_empty() && !internal && !types.not_a_ship(self.victim_ship)
    }

    fn looks_dropped(&self, types: &Types) -> bool {
        let flown = |wanted: &dyn Fn(i64) -> bool| {
            let mut ships = self.attackers.iter().filter_map(|(_, _, ship)| *ship);
            ships.any(wanted)
        };
        flown(&|ship| types.group(ship) == Some(BLACK_OPS))
            || (!is_capital(types, self.victim_ship) && flown(&|ship| is_capital(types, ship)))
    }
}

fn is_battle(fight: &[&DropKill], types: &Types) -> bool {
    let capitals = fight
        .iter()
        .filter(|kill| is_capital(types, kill.victim_ship))
        .count();
    let pilots: HashSet<i64> = fight
        .iter()
        .flat_map(|kill| &kill.attackers)
        .map(|(character, _, _)| *character)
        .collect();
    capitals >= BATTLE_CAPITALS && pilots.len() >= BATTLE_ATTACKERS
}

/// 每个有疑似投送的星系各有几次、最近一次的时间，按星系 ID 排序。
pub fn detect(kills: &[DropKill], types: &Types) -> Vec<SystemDrops> {
    let mut by_system: HashMap<i64, Vec<&DropKill>> = HashMap::new();
    for kill in kills.iter().filter(|kill| kill.counts(types)) {
        by_system.entry(kill.system).or_default().push(kill);
    }
    let mut found: Vec<SystemDrops> = by_system
        .into_iter()
        .filter_map(|(system_id, mut kills)| {
            kills.sort_by_key(|kill| kill.ts);
            let drops: Vec<i64> = kills
                .chunk_by(|a, b| b.ts - a.ts <= FIGHT_GAP_SECS)
                .filter(|fight| !is_battle(fight, types))
                .filter_map(|fight| {
                    let mut dropped = fight.iter().filter(|kill| kill.looks_dropped(types));
                    dropped.next_back().map(|kill| kill.ts)
                })
                .collect();
            Some(SystemDrops {
                system_id,
                drops: drops.len(),
                last_at: *drops.last()?,
            })
        })
        .collect();
    found.sort_by_key(|row| row.system_id);
    found
}

/// 最近一次算出来的结果，所有请求共用。
#[derive(Default)]
pub struct DropBoard {
    latest: RwLock<Option<Arc<KillDrops>>>,
}

impl DropBoard {
    pub fn latest(&self) -> Option<Arc<KillDrops>> {
        self.latest
            .read()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .clone()
    }

    fn publish(&self, drops: KillDrops) {
        *self
            .latest
            .write()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(Arc::new(drops));
    }
}

pub struct DropFinder {
    db: Arc<KillsDb>,
    sde: Arc<SdeService>,
    types: Types,
}

impl DropFinder {
    pub fn new(db: Arc<KillsDb>, sde: Arc<SdeService>) -> Self {
        Self {
            db,
            sde,
            types: Types::default(),
        }
    }

    /// 查清这段时间里出现过的每种舰船的分组。有查不到的就返回 false：少认一种船，次数就不对。
    async fn learn(&mut self, from: i64, to: i64) -> Result<bool, sqlx::Error> {
        if self.types.categories.is_empty() {
            match fetch_categories(&self.sde).await {
                Ok(categories) => self.types.categories = categories,
                Err(error) => {
                    warn!(?error, "cannot fetch the group table");
                    return Ok(false);
                }
            }
        }
        let ships: Vec<i64> = sqlx::query_scalar(
            "SELECT DISTINCT a.ship_type_id FROM kills_kill k INDEXED BY kills_kill_ts \
             CROSS JOIN kills_attacker a ON a.kill_id = k.kill_id \
             WHERE k.ts > ?1 AND k.ts <= ?2 AND a.character_id IS NOT NULL AND a.ship_type_id IS NOT NULL \
             UNION SELECT DISTINCT victim_ship FROM kills_kill INDEXED BY kills_kill_ts \
             WHERE ts > ?1 AND ts <= ?2",
        )
        .bind(from)
        .bind(to)
        .fetch_all(self.db.pool())
        .await?;
        for id in ships {
            if self.types.groups.contains_key(&id) {
                continue;
            }
            match fetch_group(&self.sde, id).await {
                Ok(group) => self.types.groups.insert(id, group),
                Err(error) => {
                    warn!(?error, id, "cannot look up the group of a type");
                    return Ok(false);
                }
            };
        }
        Ok(true)
    }

    /// 可能相关的击杀：攻击者里有黑隐特勤舰或旗舰，或受害者是旗舰。
    async fn kills(&self, from: i64, to: i64) -> Result<Vec<DropKill>, sqlx::Error> {
        let wanted: Vec<String> = self
            .types
            .groups
            .iter()
            .filter(|(_, group)| **group == BLACK_OPS || CAPITALS.contains(group))
            .map(|(id, _)| id.to_string())
            .collect();
        let wanted = wanted.join(",");
        // 只拼接整数 ID
        let sql = format!(
            "SELECT k.kill_id, k.ts, k.system_id, k.victim_corporation, k.victim_alliance, k.victim_ship, \
             a.character_id, a.corporation_id, a.alliance_id, a.ship_type_id \
             FROM kills_kill k INDEXED BY kills_kill_ts \
             CROSS JOIN kills_attacker a ON a.kill_id = k.kill_id \
             WHERE k.ts > ? AND k.ts <= ? AND k.system_id < {WORMHOLE_MIN} AND a.character_id IS NOT NULL \
             AND (k.victim_ship IN ({wanted}) OR EXISTS (SELECT 1 FROM kills_attacker h \
             WHERE h.kill_id = k.kill_id AND h.character_id IS NOT NULL AND h.ship_type_id IN ({wanted})))"
        );
        let rows = sqlx::query(sqlx::AssertSqlSafe(sql.as_str()))
            .bind(from)
            .bind(to)
            .fetch_all(self.db.pool())
            .await?;
        let mut kills: HashMap<i64, DropKill> = HashMap::new();
        for row in &rows {
            kills
                .entry(row.get(0))
                .or_insert_with(|| DropKill {
                    ts: row.get(1),
                    system: row.get(2),
                    victim_side: side(row.get(3), row.get(4)),
                    victim_ship: row.get(5),
                    attackers: Vec::new(),
                })
                .attackers
                .push((row.get(6), side(row.get(7), row.get(8)), row.get(9)));
        }
        Ok(kills.into_values().collect())
    }

    /// 算一次 `now` 时的结果；有舰船还没查清时返回 None。
    pub async fn find(&mut self, now: i64) -> Result<Option<KillDrops>, sqlx::Error> {
        self.db.ready().await?;
        let from = now - WINDOW_SECS;
        if !self.learn(from, now).await? {
            return Ok(None);
        }
        let kills = self.kills(from, now).await?;
        let covered = self.db.coverage_start().await?.unwrap_or(now);
        Ok(Some(KillDrops {
            generated_at: now,
            window_seconds: WINDOW_SECS,
            covered_from: covered.max(from),
            systems: detect(&kills, &self.types),
        }))
    }
}

/// 后台任务：每 10 分钟重算一次。
pub async fn run(mut finder: DropFinder, board: Arc<DropBoard>) {
    loop {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |elapsed| {
                i64::try_from(elapsed.as_secs()).unwrap_or(i64::MAX)
            });
        let wait = match finder.find(now).await {
            Ok(Some(drops)) => {
                board.publish(drops);
                REFRESH
            }
            Ok(None) => RETRY,
            Err(error) => {
                warn!(%error, "cannot count suspected hot drops");
                RETRY
            }
        };
        tokio::time::sleep(wait).await;
    }
}
