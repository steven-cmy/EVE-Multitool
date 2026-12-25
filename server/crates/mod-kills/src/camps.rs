//! 堵门识别：按近 24 小时的击杀给每道星门一个热度，舰队战单独列出。
//!
//! 只看受害者和攻击者里都有玩家、不是自己人互打、离最近的星门不超过 [`GATE_RADIUS_M`] 的击杀。
//! 单次击杀就算；同一受害者几分钟内的船和太空舱只算一次。
//!
//! 热度由这 24 小时的击杀次数、距今时间，和这道门此前两周的水平算出，分档对应“之后一小时内
//! 这道门又有击杀”的实际比例。参数用 2026-12-11 至 12-22 全宇宙的星门击杀定，再用 11-08 至
//! 11-26 的验证：
//!
//! | 档 | 预测概率 | 验证时的实际比例 | 同时有几道门 |
//! |---|---|---|---|
//! | 高 | ≥ 20% | 约 33% | 约 18 |
//! | 中 | 10–20% | 约 14% | 约 35 |
//! | 低 | 3–10% | 约 6% | 约 190 |
//! | 极低 | < 3% | 约 1% | 约 520 |
//!
//! 不算平时的水平时，常年被蹲的门会被低估：显示“低”的实际有 14%。试过的其他做法：只看最近
//! 一次击杀明显更差；给小船、装有隐形装置的船和立体炸弹加权，几乎没有变准，所以没有用。
//!
//! 没有热度不代表安全：提前 5 分钟看，约四成的星门击杀发生在 24 小时内没有击杀的门上。

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Arc, RwLock};
use std::time::Duration;

use eve_mod_sde::service::{Key, SdeService, ServeError};
use serde::Deserialize;
use sqlx::Row;
use tracing::warn;

use crate::db::KillsDb;
use crate::model::{CampHeat, CampKind, CampShips, KillCamp, KillCamps};

/// 往前看多久（秒）；调用方再按最近一次击杀的时间筛选更短的范围。
pub const WINDOW_SECS: i64 = 86_400;
/// 离星门多远以内算在门上。绝大多数在 50 km 内，拦截泡会把人拉到 100 km 以外。
pub const GATE_RADIUS_M: f64 = 300_000.0;
/// 同一受害者在这么久（秒）之内接着损失，算同一次（船和太空舱）。
const SAME_VICTIM_GAP_SECS: i64 = 600;
/// 说明是谁在蹲时，从最近一次击杀往前连着看，相隔超过这么久（秒）就停。
const QUIET_SECS: i64 = 2700;

/// 一次交战：击杀相隔不超过这么久（秒）。
const BATTLE_GAP_SECS: i64 = 900;
/// 一次交战至少有这么多攻击者和受害者就是舰队战。
const BATTLE_ATTACKERS: usize = 30;
const BATTLE_VICTIMS: usize = 5;

/// 一道门平时的水平：此前这么多天里（不含最近 24 小时），有多大比例的小时出现过击杀。
const USUAL_DAYS: i64 = 14;
/// 平时的水平多久重算一次。
const USUAL_TTL: Duration = Duration::from_secs(3600);

// 热度：之后一小时的击杀强度 = 底数 + 平时的水平 + 每次击杀（很快消退的一项 + 24 小时内不变的一项）。
// 常被蹲的门上，新的击杀更可能是有人在蹲，所以很快消退的那项也随平时的水平增加。
const BASE: f64 = 0.0024;
const USUAL: f64 = 0.686;
const FRESH: f64 = 0.0791;
const FRESH_USUAL: f64 = 19.3;
const FRESH_HOURS: f64 = 0.502;
const LINGER: f64 = 0.0016;
/// 舰队战只看最近一次击杀过了多久：两项消退，(强度, 小时)。
const BATTLE_DECAY: [(f64, f64); 2] = [(0.75, 0.25), (0.09, 2.5)];

/// 玩家军团的 ID 从这里开始；同在一个 NPC 军团不代表是一伙。
const PLAYER_CORPORATION_MIN: i64 = 2_000_000;
/// 结果里每处最多带几封最近的击杀 ID、几种船型。
const MAX_KILL_IDS: usize = 5;
const MAX_SHIP_GROUPS: usize = 3;

const CATEGORY_SHIP: i64 = 6;
const GROUP_CAPSULE: i64 = 29;
const GROUP_SMART_BOMB: i64 = 72;

/// 多久重算一次。
const REFRESH: Duration = Duration::from_secs(60);
/// 星门表和分组表多久重新向 SDE 缓存要一次。
const TABLES_TTL: Duration = Duration::from_secs(86_400);

/// 阵营：联盟，没有联盟用玩家军团。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Side {
    Alliance(i64),
    Corporation(i64),
}

pub fn side(corporation: Option<i64>, alliance: Option<i64>) -> Option<Side> {
    alliance.map(Side::Alliance).or_else(|| {
        corporation
            .filter(|id| *id >= PLAYER_CORPORATION_MIN)
            .map(Side::Corporation)
    })
}

/// 有角色的攻击者。
#[derive(Debug, Clone)]
pub struct CampAttacker {
    pub character: i64,
    pub side: Option<Side>,
    pub ship: Option<i64>,
    pub weapon: Option<i64>,
    pub damage: i64,
}

/// 星门附近的一封击杀。
#[derive(Debug, Clone)]
pub struct GateKill {
    pub id: i64,
    pub ts: i64,
    pub gate: i64,
    pub victim: i64,
    pub victim_side: Option<Side>,
    pub victim_ship: i64,
    pub attackers: Vec<CampAttacker>,
}

impl GateKill {
    /// 受害者和全部玩家攻击者同属一个组织。
    fn internal(&self) -> bool {
        self.victim_side.is_some() && self.attackers.iter().all(|a| a.side == self.victim_side)
    }

    /// 玩家造成的伤害过半来自立体炸弹。
    fn smart_bombed(&self, types: &Types) -> bool {
        let (mut bombs, mut total) = (0, 0);
        for attacker in &self.attackers {
            total += attacker.damage;
            if attacker.weapon.and_then(|id| types.group(id)) == Some(GROUP_SMART_BOMB) {
                bombs += attacker.damage;
            }
        }
        bombs * 2 > total
    }
}

/// 查过的物品分组，和各分组所属的类别。没查到的当作普通舰船。
#[derive(Debug, Default)]
pub struct Types {
    pub groups: HashMap<i64, i64>,
    pub categories: HashMap<i64, i64>,
}

impl Types {
    pub(crate) fn group(&self, type_id: i64) -> Option<i64> {
        self.groups.get(&type_id).copied()
    }

    /// 已经知道不是舰船（拦截泡、移动仓库、铁骑舰载机等）。
    pub(crate) fn not_a_ship(&self, type_id: i64) -> bool {
        self.group(type_id)
            .and_then(|group| self.categories.get(&group))
            .is_some_and(|category| *category != CATEGORY_SHIP)
    }
}

/// 一道星门上的一类情况。
#[derive(Debug, Clone)]
pub struct Spot {
    pub fleet: bool,
    /// 之后一小时内又有击杀的预测概率
    pub chance: f64,
    /// 24 小时内的这类击杀，按时间升序
    pub kills: Vec<GateKill>,
}

impl Spot {
    pub fn heat(&self) -> CampHeat {
        match self.chance {
            chance if chance >= 0.2 => CampHeat::High,
            chance if chance >= 0.1 => CampHeat::Medium,
            chance if chance >= 0.03 => CampHeat::Low,
            _ => CampHeat::Faint,
        }
    }

    fn last_at(&self) -> i64 {
        self.kills.last().map_or(0, |kill| kill.ts)
    }

    /// 最近连着的一段击杀：用来说明是谁在蹲。
    fn recent(&self) -> &[GateKill] {
        let start = self
            .kills
            .windows(2)
            .rposition(|pair| pair[1].ts - pair[0].ts > QUIET_SECS)
            .map_or(0, |index| index + 1);
        &self.kills[start..]
    }
}

fn hours(seconds: i64) -> f64 {
    #[allow(clippy::cast_precision_loss)]
    let seconds = seconds.max(0) as f64;
    seconds / 3600.0
}

fn chance(usual: f64, intensity: f64) -> f64 {
    1.0 - (-(BASE + USUAL * usual + intensity)).exp()
}

/// 各次击杀的时间，同一受害者的船和太空舱只算一次。`kills` 按时间升序。
fn events(kills: &[GateKill]) -> Vec<i64> {
    let mut latest: HashMap<i64, i64> = HashMap::new();
    let mut found = Vec::new();
    for kill in kills {
        let again = latest
            .get(&kill.victim)
            .is_some_and(|at| kill.ts - at <= SAME_VICTIM_GAP_SECS);
        if !again {
            latest.insert(kill.victim, kill.ts);
            found.push(kill.ts);
        }
    }
    found
}

fn is_battle(kills: &[GateKill]) -> bool {
    let attackers: HashSet<i64> = kills
        .iter()
        .flat_map(|kill| &kill.attackers)
        .map(|attacker| attacker.character)
        .collect();
    let victims: HashSet<i64> = kills.iter().map(|kill| kill.victim).collect();
    attackers.len() >= BATTLE_ATTACKERS && victims.len() >= BATTLE_VICTIMS
}

/// 分成舰队战的击杀和其他击杀，都按时间升序。
fn split_battles(mut kills: Vec<GateKill>) -> (Vec<GateKill>, Vec<GateKill>) {
    kills.sort_by_key(|kill| (kill.ts, kill.id));
    let (mut battles, mut others) = (Vec::new(), Vec::new());
    for fight in kills.chunk_by(|a, b| b.ts - a.ts <= BATTLE_GAP_SECS) {
        let target = if is_battle(fight) {
            &mut battles
        } else {
            &mut others
        };
        target.extend_from_slice(fight);
    }
    (battles, others)
}

/// 每道星门平时的水平，见 [`USUAL_DAYS`]；没有记录的是 0。
pub type Usual = HashMap<i64, f64>;

fn spots_at_gate(kills: Vec<GateKill>, usual: f64, now: i64) -> Vec<Spot> {
    let (battles, others) = split_battles(kills);
    let mut spots = Vec::new();
    if !others.is_empty() {
        let intensity = events(&others)
            .iter()
            .map(|ts| {
                let fresh = FRESH * (1.0 + FRESH_USUAL * usual);
                fresh * (-hours(now - ts) / FRESH_HOURS).exp() + LINGER
            })
            .sum();
        spots.push(Spot {
            fleet: false,
            chance: chance(usual, intensity),
            kills: others,
        });
    }
    if let Some(last) = battles.last().map(|kill: &GateKill| kill.ts) {
        let intensity = BATTLE_DECAY
            .iter()
            .map(|(strength, fade)| strength * (-hours(now - last) / fade).exp())
            .sum();
        spots.push(Spot {
            fleet: true,
            chance: chance(usual, intensity),
            kills: battles,
        });
    }
    spots
}

/// 算数的击杀按星门分组：有玩家攻击者，不是自己人互打，受害的是舰船。
fn by_gate(kills: Vec<GateKill>, types: &Types) -> HashMap<i64, Vec<GateKill>> {
    let mut by_gate: HashMap<i64, Vec<GateKill>> = HashMap::new();
    for kill in kills {
        if !kill.attackers.is_empty() && !kill.internal() && !types.not_a_ship(kill.victim_ship) {
            by_gate.entry(kill.gate).or_default().push(kill);
        }
    }
    by_gate
}

/// 出现过击杀（舰队战不算）的 (星门, 小时)。
fn busy_hours(kills: Vec<GateKill>, types: &Types) -> HashSet<(i64, i64)> {
    by_gate(kills, types)
        .into_iter()
        .flat_map(|(gate, kills)| {
            let (_, others) = split_battles(kills);
            others.into_iter().map(move |kill| (gate, kill.ts / 3600))
        })
        .collect()
}

/// 每道有过击杀的星门在 `now` 时的热度，热的在前。
pub fn detect(mut kills: Vec<GateKill>, usual: &Usual, types: &Types, now: i64) -> Vec<Spot> {
    kills.retain(|kill| (now - WINDOW_SECS..=now).contains(&kill.ts));
    let by_gate = by_gate(kills, types);
    let mut spots: Vec<Spot> = by_gate
        .into_iter()
        .flat_map(|(gate, kills)| {
            spots_at_gate(kills, usual.get(&gate).copied().unwrap_or_default(), now)
        })
        .collect();
    spots.sort_by(|a, b| {
        b.chance
            .total_cmp(&a.chance)
            .then_with(|| b.last_at().cmp(&a.last_at()))
            .then_with(|| a.kills[0].id.cmp(&b.kills[0].id))
    });
    spots
}

// ---------- 星门 ----------

#[derive(Debug, Clone, Copy)]
pub struct Gate {
    pub id: i64,
    pub system: i64,
    pub destination: i64,
    pub position: [f64; 3],
}

/// 全部星门，按所在星系分组。
#[derive(Debug, Default)]
pub struct Gates {
    by_system: HashMap<i64, Vec<Gate>>,
}

impl Gates {
    /// 解析 SDE 的 `mapStargates`（每行一条）；一道门都没有时返回 None。
    pub fn parse(body: &[u8]) -> Option<Self> {
        #[derive(Deserialize)]
        struct Position {
            x: f64,
            y: f64,
            z: f64,
        }
        #[derive(Deserialize)]
        struct Destination {
            #[serde(rename = "solarSystemID")]
            system: i64,
        }
        #[derive(Deserialize)]
        struct Row {
            #[serde(rename = "stargateID", alias = "_key")]
            id: i64,
            #[serde(rename = "solarSystemID")]
            system: i64,
            destination: Destination,
            position: Position,
        }
        let mut by_system: HashMap<i64, Vec<Gate>> = HashMap::new();
        for row in String::from_utf8_lossy(body)
            .lines()
            .filter_map(|line| serde_json::from_str::<Row>(line).ok())
        {
            by_system.entry(row.system).or_default().push(Gate {
                id: row.id,
                system: row.system,
                destination: row.destination.system,
                position: [row.position.x, row.position.y, row.position.z],
            });
        }
        (!by_system.is_empty()).then_some(Self { by_system })
    }

    /// 离这个位置最近、且在 [`GATE_RADIUS_M`] 以内的星门。
    pub fn near(&self, system: i64, position: [f64; 3]) -> Option<&Gate> {
        self.by_system
            .get(&system)?
            .iter()
            .map(|gate| {
                let squared: f64 = gate
                    .position
                    .iter()
                    .zip(position)
                    .map(|(a, b)| (a - b).powi(2))
                    .sum();
                (gate, squared)
            })
            .filter(|(_, squared)| *squared <= GATE_RADIUS_M.powi(2))
            .min_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(gate, _)| gate)
    }

    fn get(&self, id: i64) -> Option<&Gate> {
        self.by_system.values().flatten().find(|gate| gate.id == id)
    }
}

// ---------- 读库 ----------

/// `[from, to]` 内发生在星门附近、受害者有角色且有玩家攻击者的击杀。
pub async fn gate_kills(
    db: &KillsDb,
    gates: &Gates,
    from: i64,
    to: i64,
) -> Result<Vec<GateKill>, sqlx::Error> {
    db.ready().await?;
    let rows = sqlx::query(
        "SELECT kill_id, ts, system_id, pos_x, pos_y, pos_z, victim_character, victim_corporation, victim_alliance, victim_ship \
         FROM kills_kill INDEXED BY kills_kill_ts \
         WHERE ts >= ? AND ts <= ? AND pos_x IS NOT NULL AND victim_character IS NOT NULL",
    )
    .bind(from)
    .bind(to)
    .fetch_all(db.pool())
    .await?;
    let mut kills: HashMap<i64, GateKill> = HashMap::new();
    for row in &rows {
        let position = [row.get(3), row.get(4), row.get(5)];
        let Some(gate) = gates.near(row.get(2), position) else {
            continue;
        };
        let id = row.get(0);
        kills.insert(
            id,
            GateKill {
                id,
                ts: row.get(1),
                gate: gate.id,
                victim: row.get(6),
                victim_side: side(row.get(7), row.get(8)),
                victim_ship: row.get(9),
                attackers: Vec::new(),
            },
        );
    }
    let ids: Vec<i64> = kills.keys().copied().collect();
    for chunk in ids.chunks(500) {
        let marks = vec!["?"; chunk.len()].join(",");
        let sql = format!(
            "SELECT kill_id, character_id, corporation_id, alliance_id, ship_type_id, weapon_type_id, damage_done \
             FROM kills_attacker WHERE kill_id IN ({marks}) AND character_id IS NOT NULL"
        );
        let mut query = sqlx::query(sqlx::AssertSqlSafe(sql.as_str()));
        for id in chunk {
            query = query.bind(id);
        }
        for row in query.fetch_all(db.pool()).await? {
            if let Some(kill) = kills.get_mut(&row.get(0)) {
                kill.attackers.push(CampAttacker {
                    character: row.get(1),
                    side: side(row.get(2), row.get(3)),
                    ship: row.get(4),
                    weapon: row.get(5),
                    damage: row.get(6),
                });
            }
        }
    }
    Ok(kills.into_values().collect())
}

/// 算每道星门平时的水平。一天一天读，不把两周的击杀同时放进内存；
/// 库里不够两周时按没有击杀算，热度会偏低。`ships` 收集还没查过分组的受害舰船。
async fn usual_levels(
    db: &KillsDb,
    gates: &Gates,
    types: &Types,
    now: i64,
    ships: &mut HashSet<i64>,
) -> Result<Usual, sqlx::Error> {
    let mut busy = HashSet::new();
    for back in 1..USUAL_DAYS {
        let to = now - back * 86_400;
        let kills = gate_kills(db, gates, to - 86_400 + 1, to).await?;
        ships.extend(
            kills
                .iter()
                .map(|kill| kill.victim_ship)
                .filter(|id| !types.groups.contains_key(id)),
        );
        busy.extend(busy_hours(kills, types));
    }
    #[allow(clippy::cast_precision_loss)]
    let share = 1.0 / ((USUAL_DAYS - 1) * 24) as f64;
    let mut usual = Usual::new();
    for (gate, _) in busy {
        *usual.entry(gate).or_default() += share;
    }
    Ok(usual)
}

// ---------- 汇总 ----------

/// 蹲门一方有多少人、主要开什么船：每人只算一次，取最近开的船，太空舱不算。
fn crew(kills: &[GateKill], types: &Types) -> (usize, Vec<CampShips>) {
    let mut ships: HashMap<i64, Option<i64>> = HashMap::new();
    for attacker in kills.iter().flat_map(|kill| &kill.attackers) {
        let group = attacker.ship.and_then(|id| types.group(id));
        if group == Some(GROUP_CAPSULE) {
            continue;
        }
        let ship = ships.entry(attacker.character).or_default();
        *ship = group.or(*ship);
    }
    let mut counts: BTreeMap<i64, usize> = BTreeMap::new();
    for group in ships.values().flatten() {
        let is_ship = types.categories.get(group) == Some(&CATEGORY_SHIP);
        if is_ship {
            *counts.entry(*group).or_default() += 1;
        }
    }
    let mut groups: Vec<CampShips> = counts
        .into_iter()
        .map(|(group_id, pilots)| CampShips { group_id, pilots })
        .collect();
    groups.sort_by_key(|ships| std::cmp::Reverse(ships.pilots));
    groups.truncate(MAX_SHIP_GROUPS);
    (ships.len(), groups)
}

pub fn summarize(spot: &Spot, gate: &Gate, types: &Types) -> KillCamp {
    let recent = spot.recent();
    let bombed = recent
        .iter()
        .filter(|kill| kill.smart_bombed(types))
        .count();
    let (attackers, ships) = crew(recent, types);
    let kinds = if spot.fleet {
        vec![CampKind::Fleet]
    } else {
        // 一处可以两种都是：有人用立体炸弹，也有人用普通武器
        let smart_bomb = bombed >= 2 || bombed * 2 > recent.len();
        let normal = !smart_bomb || recent.len() - bombed >= 2;
        [
            smart_bomb.then_some(CampKind::Smartbomb),
            normal.then_some(CampKind::Normal),
        ]
        .into_iter()
        .flatten()
        .collect()
    };
    KillCamp {
        system_id: gate.system,
        gate_id: gate.id,
        destination_id: gate.destination,
        kinds,
        heat: spot.heat(),
        kills: events(&spot.kills).len(),
        attackers,
        ships,
        last_at: spot.last_at(),
        kill_ids: spot
            .kills
            .iter()
            .rev()
            .take(MAX_KILL_IDS)
            .map(|kill| kill.id)
            .collect(),
    }
}

/// 最近一次算出来的结果，所有请求共用。
#[derive(Default)]
pub struct CampBoard {
    latest: RwLock<Option<Arc<KillCamps>>>,
}

impl CampBoard {
    pub fn latest(&self) -> Option<Arc<KillCamps>> {
        self.latest
            .read()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .clone()
    }

    fn publish(&self, camps: KillCamps) {
        *self
            .latest
            .write()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(Arc::new(camps));
    }
}

/// 定时重算用的状态：星门表、分组表和查过的物品。
pub struct CampFinder {
    db: Arc<KillsDb>,
    sde: Arc<SdeService>,
    gates: Option<(tokio::time::Instant, Gates)>,
    types: Types,
    /// 什么时候算的（秒）和结果
    usual: Option<(i64, Usual)>,
    /// 算平时的水平时遇到的、还没查过分组的舰船
    past_ships: HashSet<i64>,
    /// 上次算的时候还不知道分组的物品，热的星门用到的在前
    unknown: Vec<i64>,
}

/// 一次最多查几个物品：刚部署时有上千个没查过，分批查、分批补上，热的星门先有船型。
const LEARN_AT_ONCE: usize = 50;

/// SDE 里没有这个物品时记的分组，免得一直重查。
const NO_GROUP: i64 = 0;

/// 每个分组属于哪个类别。
pub(crate) async fn fetch_categories(
    sde: &Arc<SdeService>,
) -> Result<HashMap<i64, i64>, ServeError> {
    #[derive(Deserialize)]
    struct Group {
        #[serde(rename = "groupID", alias = "_key")]
        id: i64,
        #[serde(rename = "categoryID")]
        category: i64,
    }
    let served = sde.get(&Key::Table { table: "groups" }).await?;
    Ok(String::from_utf8_lossy(&served.body)
        .lines()
        .filter_map(|line| serde_json::from_str::<Group>(line).ok())
        .map(|group| (group.id, group.category))
        .collect())
}

/// 物品属于哪个分组；SDE 里没有的是 [`NO_GROUP`]。
pub(crate) async fn fetch_group(sde: &Arc<SdeService>, type_id: i64) -> Result<i64, ServeError> {
    #[derive(Deserialize)]
    struct Type {
        #[serde(rename = "groupID")]
        group: i64,
    }
    let Ok(id) = u32::try_from(type_id) else {
        return Ok(NO_GROUP);
    };
    match sde.get(&Key::Record { table: "types", id }).await {
        Ok(served) => {
            Ok(serde_json::from_slice::<Type>(&served.body).map_or(NO_GROUP, |found| found.group))
        }
        Err(ServeError::NotFound) => Ok(NO_GROUP),
        Err(error) => Err(error),
    }
}

impl CampFinder {
    pub fn new(db: Arc<KillsDb>, sde: Arc<SdeService>) -> Self {
        Self {
            db,
            sde,
            gates: None,
            types: Types::default(),
            usual: None,
            past_ships: HashSet::new(),
            unknown: Vec::new(),
        }
    }

    /// 分组表和星门表过期了就换新的；换不到沿用旧的。
    async fn refresh_tables(&mut self) {
        let fresh = matches!(&self.gates, Some((at, _)) if at.elapsed() < TABLES_TTL);
        if fresh && !self.types.categories.is_empty() {
            return;
        }
        match fetch_categories(&self.sde).await {
            Ok(categories) => self.types.categories = categories,
            Err(error) => warn!(?error, "cannot fetch the group table"),
        }
        if fresh {
            return;
        }
        match self
            .sde
            .get(&Key::Table {
                table: "mapStargates",
            })
            .await
        {
            Ok(served) => {
                if let Some(gates) = Gates::parse(&served.body) {
                    self.gates = Some((tokio::time::Instant::now(), gates));
                }
            }
            Err(error) => warn!(?error, "cannot fetch the stargate table"),
        }
    }

    /// 查出上次没认出来的武器和舰船属于哪个分组；有新查到的就返回 true。取不到时先停下，下次再试。
    pub async fn learn(&mut self) -> bool {
        let mut learned = false;
        for id in std::mem::take(&mut self.unknown)
            .into_iter()
            .take(LEARN_AT_ONCE)
        {
            let group = match fetch_group(&self.sde, id).await {
                Ok(group) => group,
                Err(error) => {
                    warn!(?error, id, "cannot look up the group of a type");
                    return learned;
                }
            };
            self.types.groups.insert(id, group);
            learned = true;
        }
        learned
    }

    /// 算一次 `now` 时的结果；星门表还没取到时返回 None。
    pub async fn find(&mut self, now: i64) -> Result<Option<KillCamps>, sqlx::Error> {
        self.refresh_tables().await;
        let Some((_, gates)) = &self.gates else {
            return Ok(None);
        };
        let kills = gate_kills(&self.db, gates, now - WINDOW_SECS, now).await?;
        let stale = self
            .usual
            .as_ref()
            .is_none_or(|(at, _)| Duration::from_secs(now.abs_diff(*at)) >= USUAL_TTL);
        if stale {
            let ships = &mut self.past_ships;
            let usual = usual_levels(&self.db, gates, &self.types, now, ships).await?;
            self.usual = Some((now, usual));
        }
        let none = Usual::new();
        let usual = self.usual.as_ref().map_or(&none, |(_, usual)| usual);
        let spots = detect(kills, usual, &self.types, now);

        let mut seen = HashSet::new();
        self.unknown = spots
            .iter()
            .flat_map(|spot| &spot.kills)
            .flat_map(|kill| {
                let used = kill.attackers.iter().flat_map(|a| [a.ship, a.weapon]);
                used.flatten().chain([kill.victim_ship])
            })
            .chain(self.past_ships.iter().copied())
            .filter(|id| !self.types.groups.contains_key(id) && seen.insert(*id))
            .collect();
        let camps = spots
            .iter()
            .filter_map(|spot| {
                Some(summarize(
                    spot,
                    gates.get(spot.kills.first()?.gate)?,
                    &self.types,
                ))
            })
            .collect();
        let covered = self.db.coverage_start().await?.unwrap_or(now);
        Ok(Some(KillCamps {
            generated_at: now,
            window_seconds: WINDOW_SECS,
            covered_from: covered.max(now - WINDOW_SECS),
            caught_up_at: self.db.state_i64("caught_up_at").await?.unwrap_or(0),
            camps,
        }))
    }

    async fn publish_to(&mut self, board: &CampBoard) {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |elapsed| {
                i64::try_from(elapsed.as_secs()).unwrap_or(i64::MAX)
            });
        match self.find(now).await {
            Ok(Some(camps)) => board.publish(camps),
            Ok(None) => {}
            Err(error) => warn!(%error, "cannot compute gate camps"),
        }
    }
}

/// 后台任务：每分钟重算一次。先给出结果，再去查没见过的武器和舰船，查到后补上。
pub async fn run(mut finder: CampFinder, board: Arc<CampBoard>) {
    loop {
        finder.publish_to(&board).await;
        while finder.learn().await {
            finder.publish_to(&board).await;
        }
        tokio::time::sleep(REFRESH).await;
    }
}
