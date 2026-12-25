//! 堵门识别：按近 24 小时的击杀判断每道星门现在有没有人在蹲，舰队战单独列出。
//!
//! 只看受害者和攻击者里都有玩家、不是自己人互打、在星门旁的击杀：离最近的星门不超过
//! [`GATE_RADIUS_M`]，用了拦截泡泡的不超过 [`BUBBLE_RADIUS_M`]。单次击杀就算；同一受害者几分钟内的
//! 船和太空舱只算一次。
//!
//! 先按攻击者把击杀分成一伙一伙的，再算每一伙“之后一小时内又在这道门有击杀”的概率，合起来就是热度。
//! 看的是：最近一次击杀多久前、连着杀了几次、这伙人里最常来的人近两周有几天在这道门有过击杀、低安里
//! 有没有拦截舰（只有海盗入侵腐化 5 级的低安能放泡泡）、有没有锚定泡泡。参数用 2026-11-20 至 12-22
//! 全宇宙的星门击杀定，再用 10-25 至 11-07 的验证：
//!
//! | 档 | 预测概率 | 验证时一小时内又有击杀 | 同时有几道门 |
//! |---|---|---|---|
//! | 高 | ≥ 20% | 约 33% | 约 19 |
//! | 中 | 10–20% | 约 11% | 约 22 |
//! | 低 | 3–10% | 约 2% | 约 81 |
//! | 极低 | < 3% | 不到 1% | 其余 |
//!
//! 这个比例是“仍在蹲”的下限：有人在蹲但没人经过，就没有击杀。
//!
//! 试过但没有用的：
//! - 这道门平时的水平：会让常年危险、此刻没人的门也显示“高”，实际只有 6.5% 仍在蹲。只作参考。
//! - 攻击者是不是到处在星门旁杀人：这样的人多半在游走，第一次击杀后并不更可能留下。
//! - 0.0 的拦截舰和重型拦截舰：和别的船没有差别。锚定泡泡的热度也不会退得更慢。
//!
//! 没有热度不代表安全：没有击杀就识别不出来。

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Arc, RwLock};
use std::time::Duration;

use eve_mod_sde::service::{Key, SdeService, ServeError};
use serde::Deserialize;
use sqlx::Row;
use tracing::warn;

use crate::db::KillsDb;
use crate::model::{CampHeat, CampKind, CampShips, KillCamp, KillCamps};

const DAY_SECS: i64 = 86_400;
/// 往前看多久（秒）；调用方再按最近一次击杀的时间筛选更短的范围。
pub const WINDOW_SECS: i64 = 86_400;
/// 离星门多远以内算在门上。绝大多数在 50 km 内，拦截泡会把人拉到 100 km 以外。
pub const GATE_RADIUS_M: f64 = 300_000.0;
/// 拦截泡泡最远能把人拦在离门这么远的地方；用了泡泡的击杀按这个距离算。
pub const BUBBLE_RADIUS_M: f64 = 500_000.0;
/// 同一受害者在这么久（秒）之内接着损失，算同一次（船和太空舱）。
const SAME_VICTIM_GAP_SECS: i64 = 600;
/// 说明是谁在蹲时，从最近一次击杀往前连着看，相隔超过这么久（秒）就停。
const QUIET_SECS: i64 = 2700;

/// 一次交战：击杀相隔不超过这么久（秒）。
const BATTLE_GAP_SECS: i64 = 900;
/// 一次交战至少有这么多攻击者和受害者就是舰队战。
const BATTLE_ATTACKERS: usize = 30;
const BATTLE_VICTIMS: usize = 5;

/// 往前看这么多天，找这伙人和这道门的记录。
const PAST_DAYS: i64 = 14;
/// 多久重算一次。
const PAST_TTL: Duration = Duration::from_secs(3600);
/// 此前两周里有击杀的小时占这么多，就说这道门常被蹲（只作参考）。
const OFTEN: f64 = 0.12;
/// 有人在这么多天里都在这道门有过击杀，就说这伙人常蹲这道门。
const REGULAR_DAYS: usize = 3;

/// 有共同的攻击者、相隔不超过这么久（秒）的击杀，算同一伙人连着蹲。
const CREW_GAP_SECS: i64 = 10_800;
// 一伙人之后一小时内又在这道门有击杀的概率（逻辑回归），见 [`Crew::chance`]。
const START: f64 = -4.547;
const LOG_HOURS: f64 = -1.043;
const HOURS: f64 = 0.048;
const KILLS: f64 = 0.681;
const DAYS_HERE: f64 = 1.307;
const KILLS_AND_DAYS: f64 = -0.257;
const ANCHORED_BUBBLE: f64 = 0.106;
const LOW_SEC_INTERDICTOR: f64 = 0.657;
/// 舰队战只看最近一次击杀过了多久：两项消退，(强度, 小时)。
const BATTLE_DECAY: [(f64, f64); 2] = [(0.75, 0.25), (0.09, 2.5)];

/// 玩家军团的 ID 从这里开始；同在一个 NPC 军团不代表是一伙。
const PLAYER_CORPORATION_MIN: i64 = 2_000_000;
/// 安全等级高于 0、低于这个数的是低安。
const HIGH_SEC_MIN: f64 = 0.45;
/// 结果里每处最多带几封最近的击杀 ID、几种船型。
const MAX_KILL_IDS: usize = 5;
const MAX_SHIP_GROUPS: usize = 3;

const CATEGORY_SHIP: i64 = 6;
const GROUP_CAPSULE: i64 = 29;
const GROUP_SMART_BOMB: i64 = 72;
const GROUP_MOBILE_DISRUPTOR: i64 = 361;
const GROUP_INTERDICTOR: i64 = 541;
const GROUP_DISRUPT_PROBE: i64 = 548;
const GROUP_HEAVY_INTERDICTOR: i64 = 894;
const GROUP_FIELD_GENERATOR: i64 = 899;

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
    /// 离星门多远（米）
    pub distance: f64,
    /// 受害者的角色；被毁的是锚定泡泡一类时没有
    pub victim: Option<i64>,
    pub victim_side: Option<Side>,
    pub victim_ship: i64,
    pub attackers: Vec<CampAttacker>,
    /// 攻击者里没有角色、属于玩家军团的条目：受害者在泡泡里按过起跳时，锚定泡泡会列在这里
    pub objects: Vec<i64>,
}

impl GateKill {
    /// 受害者和全部玩家攻击者同属一个组织。
    fn internal(&self) -> bool {
        self.victim_side.is_some() && self.attackers.iter().all(|a| a.side == self.victim_side)
    }

    fn in_anchored_bubble(&self, types: &Types) -> bool {
        let mut objects = self.objects.iter();
        objects.any(|id| types.group(*id) == Some(GROUP_MOBILE_DISRUPTOR))
    }

    fn flown(&self, group: i64, types: &Types) -> bool {
        let mut ships = self.attackers.iter().filter_map(|attacker| attacker.ship);
        ships.any(|id| types.group(id) == Some(group))
    }

    fn used(&self, group: i64, types: &Types) -> bool {
        let mut weapons = self.attackers.iter().filter_map(|attacker| attacker.weapon);
        weapons.any(|id| types.group(id) == Some(group))
    }

    /// 可能用了拦截泡泡：有锚定泡泡，或攻击者有能放泡泡的船或装备。
    fn bubbled(&self, types: &Types) -> bool {
        self.in_anchored_bubble(types)
            || [GROUP_INTERDICTOR, GROUP_HEAVY_INTERDICTOR]
                .iter()
                .any(|group| self.flown(*group, types))
            || [GROUP_DISRUPT_PROBE, GROUP_FIELD_GENERATOR]
                .iter()
                .any(|group| self.used(*group, types))
    }

    fn at_gate(&self, types: &Types) -> bool {
        self.distance <= GATE_RADIUS_M || (self.distance <= BUBBLE_RADIUS_M && self.bubbled(types))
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
    /// 最近一伙人常蹲这道门
    pub regulars: bool,
    /// 这道门在此前两周常被蹲；不影响热度
    pub often: bool,
    /// 最近一段击杀里有锚定泡泡，而且之后没有被打掉
    pub anchored_bubble: bool,
    /// 最近一段击杀里有能放拦截泡泡的船
    pub bubble_ships: bool,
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
        &self.kills[recent_start(&self.kills)..]
    }
}

fn recent_start(kills: &[GateKill]) -> usize {
    kills
        .windows(2)
        .rposition(|pair| pair[1].ts - pair[0].ts > QUIET_SECS)
        .map_or(0, |index| index + 1)
}

fn hours(seconds: i64) -> f64 {
    #[allow(clippy::cast_precision_loss)]
    let seconds = seconds.max(0) as f64;
    seconds / 3600.0
}

/// 一次击杀：同一受害者几分钟内的船和太空舱合成一次。
struct Event {
    ts: i64,
    attackers: HashSet<i64>,
    anchored: bool,
    interdictor: bool,
}

/// 一伙人在一道门上连着的几次击杀。
struct Crew {
    pilots: HashSet<i64>,
    kills: usize,
    first: i64,
    last: i64,
    /// 最近一次有锚定泡泡的击杀
    anchored_at: Option<i64>,
    interdictor: bool,
}

impl Crew {
    /// `days` 是这伙人里最常来的人此前有几天在这道门有过击杀。
    #[allow(clippy::cast_precision_loss)]
    fn chance(&self, days: usize, anchored: bool, low_sec: bool, now: i64) -> f64 {
        let ago = hours(now - self.last);
        let kills = (self.kills as f64).ln();
        let days = (days as f64).ln_1p();
        let flag = |on: bool, weight: f64| if on { weight } else { 0.0 };
        let score = START
            + LOG_HOURS * (ago + 0.1).ln()
            + HOURS * ago
            + KILLS * kills
            + DAYS_HERE * days
            + KILLS_AND_DAYS * kills * days
            + flag(anchored, ANCHORED_BUBBLE)
            + flag(low_sec && self.interdictor, LOW_SEC_INTERDICTOR);
        1.0 / (1.0 + (-score).exp())
    }
}

/// 把击杀按共同的攻击者分成一伙一伙的，最近还在的排在最后。
fn crews(events: &[Event]) -> Vec<Crew> {
    let mut crews: Vec<Crew> = Vec::new();
    for event in events {
        let mut crew = Crew {
            pilots: event.attackers.clone(),
            kills: 1,
            first: event.ts,
            last: event.ts,
            anchored_at: event.anchored.then_some(event.ts),
            interdictor: event.interdictor,
        };
        let (same, others): (Vec<Crew>, Vec<Crew>) = crews.into_iter().partition(|other| {
            event.ts - other.last <= CREW_GAP_SECS && !other.pilots.is_disjoint(&event.attackers)
        });
        for other in same {
            crew.pilots.extend(other.pilots);
            crew.kills += other.kills;
            crew.first = crew.first.min(other.first);
            crew.anchored_at = crew.anchored_at.max(other.anchored_at);
            crew.interdictor |= other.interdictor;
        }
        crews = others;
        crews.push(crew);
    }
    crews
}

/// 各次击杀，同一受害者的船和太空舱合成一次。`kills` 按时间升序。
fn events(kills: &[GateKill], types: &Types) -> Vec<Event> {
    // 受害者 → (最近一次损失的时间, 在结果里的位置)
    let mut latest: HashMap<Option<i64>, (i64, usize)> = HashMap::new();
    let mut found: Vec<Event> = Vec::new();
    for kill in kills {
        let attackers = kill.attackers.iter().map(|attacker| attacker.character);
        let anchored = kill.in_anchored_bubble(types);
        let interdictor = kill.flown(GROUP_INTERDICTOR, types);
        match latest.get_mut(&kill.victim) {
            Some((at, index)) if kill.ts - *at <= SAME_VICTIM_GAP_SECS => {
                *at = kill.ts;
                let event = &mut found[*index];
                event.attackers.extend(attackers);
                event.anchored |= anchored;
                event.interdictor |= interdictor;
            }
            _ => {
                latest.insert(kill.victim, (kill.ts, found.len()));
                found.push(Event {
                    ts: kill.ts,
                    attackers: attackers.collect(),
                    anchored,
                    interdictor,
                });
            }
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
    let victims: HashSet<Option<i64>> = kills.iter().map(|kill| kill.victim).collect();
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

/// 此前两周每道星门上的记录，不含舰队战。
#[derive(Debug, Default)]
pub struct Past {
    /// (星门, 角色) → 在哪些天（从 1970 年起的天数）参与过击杀
    pub days: HashMap<(i64, i64), Vec<i64>>,
    /// 星门 → 有击杀的小时占多少
    pub busy: HashMap<i64, f64>,
}

/// 一道星门上的情况，和算热度要用的周边信息。
struct AtGate<'a> {
    gate: i64,
    low_sec: bool,
    /// 这道门旁最近一次有锚定泡泡被打掉的时间
    destroyed_at: Option<i64>,
    past: &'a Past,
    types: &'a Types,
    now: i64,
}

impl AtGate<'_> {
    /// 这伙人里最常来的人，在他们这次开始之前的两周里有几天在这道门有过击杀。
    fn days_here(&self, crew: &Crew, events: &[Event]) -> usize {
        let from = (crew.first - PAST_DAYS * DAY_SECS) / DAY_SECS;
        let days = |pilot: &i64| {
            let past = self.past.days.get(&(self.gate, *pilot));
            let earlier = past.into_iter().flatten().copied();
            let today = events
                .iter()
                .filter(|event| event.ts < crew.first && event.attackers.contains(pilot))
                .map(|event| event.ts / DAY_SECS);
            let days: HashSet<i64> = earlier
                .chain(today)
                .filter(|day| (from..=crew.first / DAY_SECS).contains(day))
                .collect();
            days.len()
        };
        crew.pilots.iter().map(days).max().unwrap_or_default()
    }

    fn still_anchored(&self, at: Option<i64>) -> bool {
        at.is_some_and(|at| self.destroyed_at.is_none_or(|gone| gone <= at))
    }

    fn spot(&self, fleet: bool, chance: f64, regulars: bool, kills: Vec<GateKill>) -> Spot {
        let recent = &kills[recent_start(&kills)..];
        let anchored = recent
            .iter()
            .rfind(|kill| kill.in_anchored_bubble(self.types))
            .map(|kill| kill.ts);
        let bubble_ships = recent.iter().any(|kill| {
            kill.flown(GROUP_INTERDICTOR, self.types)
                || (!self.low_sec && kill.used(GROUP_FIELD_GENERATOR, self.types))
        });
        Spot {
            fleet,
            chance,
            regulars,
            often: self
                .past
                .busy
                .get(&self.gate)
                .is_some_and(|busy| *busy >= OFTEN),
            anchored_bubble: self.still_anchored(anchored),
            bubble_ships,
            kills,
        }
    }

    fn spots(&self, kills: Vec<GateKill>) -> Vec<Spot> {
        let (battles, others) = split_battles(kills);
        let mut spots = Vec::new();
        if !others.is_empty() {
            let events = events(&others, self.types);
            let (mut nobody, mut regulars) = (1.0, false);
            for crew in crews(&events) {
                let days = self.days_here(&crew, &events);
                let anchored = self.still_anchored(crew.anchored_at);
                nobody *= 1.0 - crew.chance(days, anchored, self.low_sec, self.now);
                regulars = days >= REGULAR_DAYS;
            }
            spots.push(self.spot(false, 1.0 - nobody, regulars, others));
        }
        if let Some(last) = battles.last().map(|kill: &GateKill| kill.ts) {
            let intensity: f64 = BATTLE_DECAY
                .iter()
                .map(|(strength, fade)| strength * (-hours(self.now - last) / fade).exp())
                .sum();
            spots.push(self.spot(true, 1.0 - (-intensity).exp(), false, battles));
        }
        spots
    }
}

/// 算数的击杀按星门分组：在星门旁，有玩家攻击者，不是自己人互打，受害的是玩家的舰船。
fn by_gate(kills: Vec<GateKill>, types: &Types) -> HashMap<i64, Vec<GateKill>> {
    let mut by_gate: HashMap<i64, Vec<GateKill>> = HashMap::new();
    for kill in kills {
        if kill.victim.is_some()
            && !kill.attackers.is_empty()
            && !kill.internal()
            && !types.not_a_ship(kill.victim_ship)
            && kill.at_gate(types)
        {
            by_gate.entry(kill.gate).or_default().push(kill);
        }
    }
    by_gate
}

/// 每道有过击杀的星门在 `now` 时的热度，热的在前。`low_sec` 是低安里的星门。
#[allow(clippy::implicit_hasher)]
pub fn detect(
    mut kills: Vec<GateKill>,
    past: &Past,
    low_sec: &HashSet<i64>,
    types: &Types,
    now: i64,
) -> Vec<Spot> {
    kills.retain(|kill| (now - WINDOW_SECS..=now).contains(&kill.ts));
    let mut destroyed: HashMap<i64, i64> = HashMap::new();
    for kill in &kills {
        if types.group(kill.victim_ship) == Some(GROUP_MOBILE_DISRUPTOR) {
            let at = destroyed.entry(kill.gate).or_default();
            *at = kill.ts.max(*at);
        }
    }
    let mut spots: Vec<Spot> = by_gate(kills, types)
        .into_iter()
        .flat_map(|(gate, kills)| {
            let at = AtGate {
                gate,
                low_sec: low_sec.contains(&gate),
                destroyed_at: destroyed.get(&gate).copied(),
                past,
                types,
                now,
            };
            at.spots(kills)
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

    /// 离这个位置最近、且在 [`BUBBLE_RADIUS_M`] 以内的星门，和离它多远（米）。
    pub fn near(&self, system: i64, position: [f64; 3]) -> Option<(&Gate, f64)> {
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
            .min_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(gate, squared)| (gate, squared.sqrt()))
            .filter(|(_, distance)| *distance <= BUBBLE_RADIUS_M)
    }

    /// 低安里的星门。解析 SDE 的 `mapSolarSystems`（每行一条）。
    fn low_sec(&self, systems: &[u8]) -> HashSet<i64> {
        #[derive(Deserialize)]
        struct System {
            #[serde(rename = "solarSystemID", alias = "_key")]
            id: i64,
            #[serde(rename = "securityStatus")]
            security: f64,
        }
        String::from_utf8_lossy(systems)
            .lines()
            .filter_map(|line| serde_json::from_str::<System>(line).ok())
            .filter(|system| system.security > 0.0 && system.security < HIGH_SEC_MIN)
            .filter_map(|system| self.by_system.get(&system.id))
            .flatten()
            .map(|gate| gate.id)
            .collect()
    }

    fn get(&self, id: i64) -> Option<&Gate> {
        self.by_system.values().flatten().find(|gate| gate.id == id)
    }
}

// ---------- 读库 ----------

/// `[from, to]` 内星门附近的击杀；受害者是玩家，或玩家军团的物品（例如锚定泡泡）。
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
         WHERE ts >= ? AND ts <= ? AND pos_x IS NOT NULL \
         AND (victim_character IS NOT NULL OR victim_corporation >= ?)",
    )
    .bind(from)
    .bind(to)
    .bind(PLAYER_CORPORATION_MIN)
    .fetch_all(db.pool())
    .await?;
    let mut kills: HashMap<i64, GateKill> = HashMap::new();
    for row in &rows {
        let position = [row.get(3), row.get(4), row.get(5)];
        let Some((gate, distance)) = gates.near(row.get(2), position) else {
            continue;
        };
        let id = row.get(0);
        kills.insert(
            id,
            GateKill {
                id,
                ts: row.get(1),
                gate: gate.id,
                distance,
                victim: row.get(6),
                victim_side: side(row.get(7), row.get(8)),
                victim_ship: row.get(9),
                attackers: Vec::new(),
                objects: Vec::new(),
            },
        );
    }
    let ids: Vec<i64> = kills.keys().copied().collect();
    for chunk in ids.chunks(500) {
        let marks = vec!["?"; chunk.len()].join(",");
        let sql = format!(
            "SELECT kill_id, character_id, corporation_id, alliance_id, ship_type_id, weapon_type_id, damage_done \
             FROM kills_attacker WHERE kill_id IN ({marks}) \
             AND (character_id IS NOT NULL OR (corporation_id >= {PLAYER_CORPORATION_MIN} AND ship_type_id IS NOT NULL))"
        );
        let mut query = sqlx::query(sqlx::AssertSqlSafe(sql.as_str()));
        for id in chunk {
            query = query.bind(id);
        }
        for row in query.fetch_all(db.pool()).await? {
            let Some(kill) = kills.get_mut(&row.get(0)) else {
                continue;
            };
            if let Some(character) = row.get(1) {
                kill.attackers.push(CampAttacker {
                    character,
                    side: side(row.get(2), row.get(3)),
                    ship: row.get(4),
                    weapon: row.get(5),
                    damage: row.get(6),
                });
            } else {
                kill.objects.push(row.get(4));
            }
        }
    }
    Ok(kills.into_values().collect())
}

/// 读此前两周的记录。一天一天读，不把两周的击杀同时放进内存；库里不够两周时只有已有的那些。
/// 近 24 小时的由 [`detect`] 自己看。`unknown` 收集还没查过分组的物品。
async fn read_past(
    db: &KillsDb,
    gates: &Gates,
    types: &Types,
    now: i64,
    unknown: &mut HashSet<i64>,
) -> Result<Past, sqlx::Error> {
    let mut busy = HashSet::new();
    let mut past = Past::default();
    // 多读一点，下次重算之前不会漏掉刚过 24 小时的
    let overlap = 2 * i64::try_from(PAST_TTL.as_secs()).unwrap_or_default();
    for back in 1..=PAST_DAYS {
        let to = now - back * DAY_SECS + overlap;
        let kills = gate_kills(db, gates, to - DAY_SECS + 1, to).await?;
        unknown.extend(
            kills
                .iter()
                .flat_map(|kill| kill.objects.iter().copied().chain([kill.victim_ship]))
                .filter(|id| !types.groups.contains_key(id)),
        );
        for (gate, kills) in by_gate(kills, types) {
            for kill in split_battles(kills).1 {
                busy.insert((gate, kill.ts / 3600));
                for attacker in &kill.attackers {
                    let days = past.days.entry((gate, attacker.character)).or_default();
                    let day = kill.ts / DAY_SECS;
                    if !days.contains(&day) {
                        days.push(day);
                    }
                }
            }
        }
    }
    #[allow(clippy::cast_precision_loss)]
    let share = 1.0 / (PAST_DAYS * 24) as f64;
    for (gate, _) in busy {
        *past.busy.entry(gate).or_default() += share;
    }
    Ok(past)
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
        kills: events(&spot.kills, types).len(),
        attackers,
        ships,
        regulars: spot.regulars,
        often: spot.often,
        anchored_bubble: spot.anchored_bubble,
        bubble_ships: spot.bubble_ships,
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
    /// 低安里的星门
    low_sec: HashSet<i64>,
    types: Types,
    /// 什么时候读的（秒）和结果
    past: Option<(i64, Past)>,
    /// 读此前两周的记录时遇到的、还没查过分组的物品
    past_items: HashSet<i64>,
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
            low_sec: HashSet::new(),
            types: Types::default(),
            past: None,
            past_items: HashSet::new(),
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
        let Some((_, gates)) = &self.gates else {
            return;
        };
        let systems = Key::Table {
            table: "mapSolarSystems",
        };
        match self.sde.get(&systems).await {
            Ok(served) => self.low_sec = gates.low_sec(&served.body),
            Err(error) => warn!(?error, "cannot fetch the solar system table"),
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
            .past
            .as_ref()
            .is_none_or(|(at, _)| Duration::from_secs(now.abs_diff(*at)) >= PAST_TTL);
        if stale {
            let unknown = &mut self.past_items;
            let past = read_past(&self.db, gates, &self.types, now, unknown).await?;
            self.past = Some((now, past));
        }
        let none = Past::default();
        let past = self.past.as_ref().map_or(&none, |(_, past)| past);
        // 还不知道分组的物品：先查热的星门用到的
        let objects: Vec<i64> = kills
            .iter()
            .flat_map(|kill| kill.objects.iter().copied().chain([kill.victim_ship]))
            .collect();
        let spots = detect(kills, past, &self.low_sec, &self.types, now);

        let mut seen = HashSet::new();
        self.unknown = spots
            .iter()
            .flat_map(|spot| &spot.kills)
            .flat_map(|kill| {
                let used = kill.attackers.iter().flat_map(|a| [a.ship, a.weapon]);
                used.flatten().chain([kill.victim_ship])
            })
            .chain(objects)
            .chain(self.past_items.iter().copied())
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
