//! 堵门识别：从近 24 小时的击杀里找出在星门上反复击杀过路人的同一伙人，每个时段一条。
//!
//! 判定（用 2026-11-28 至 12-15 全宇宙的击杀核对过，结果见各常量旁的说明）：
//! 1. 只看受害者有角色、攻击者里有玩家、不是自己人互打的击杀，位置离最近的星门不超过
//!    [`GATE_RADIUS_M`]；
//! 2. 同一道门上，有共同攻击者、相隔不超过 [`QUIET_SECS`] 的击杀归为一次堵门；停手更久再来算另一次，
//!    各自判断，零散的击杀不会凑成一次；
//! 3. 这次堵门里至少有 [`MIN_INCIDENTS`] 次互相独立的击杀，且至少两个不同的受害者。
//!    同一个人的船和太空舱、同一组织几分钟内的连续损失、一次交火里的多个受害者都只算一次；
//! 4. 去掉交战：这伙人自己的损失占比达到 [`MAX_LOSS_SHARE`]，或每封击杀的攻击者中位数超过
//!    [`MAX_MEDIAN_ATTACKERS`] 的不算。
//!
//! 没有识别出来不代表安全：核对时星门附近只有约一成的击杀，事先在近一小时的结果里有标记；
//! 放宽到 24 小时约四分之一，但那时标出的星门大多已经没人了。

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, RwLock};
use std::time::Duration;

use eve_mod_sde::service::{Key, SdeService, ServeError};
use serde::Deserialize;
use sqlx::Row;
use tracing::warn;

use crate::db::KillsDb;
use crate::model::{KillCamp, KillCamps};

/// 往前看多久（秒）；调用方再按最近一次击杀的时间筛选更短的范围。
/// 同一伙人在之后一小时里再次击杀的比例：最近一次击杀在 10 分钟内的约 57%，10 到 30 分钟约 30%，
/// 30 到 60 分钟约 17%，1 到 3 小时约 10%，更早的约 5%。
pub const WINDOW_SECS: i64 = 86_400;
/// 停手超过这么久（秒）就算这次堵门结束。
pub const QUIET_SECS: i64 = 2700;
/// 算交战损失时，这次堵门前后各放宽多久（秒）。
const LOSS_PAD_SECS: i64 = 600;
/// 离星门多远以内算在门上。绝大多数在 50 km 内，拦截泡会把人拉到 100 km 以外。
pub const GATE_RADIUS_M: f64 = 300_000.0;
/// 至少几次独立的击杀。
pub const MIN_INCIDENTS: usize = 2;
/// 离上一次独立击杀的开头超过这么久（秒）才可能算新的一次。
const INCIDENT_GAP_SECS: i64 = 300;
/// 同一受害者或同一组织在这么久（秒）之内接着损失，仍算同一次。
const SAME_VICTIM_GAP_SECS: i64 = 600;
/// 自己的损失占比到这个数就是交战，不是堵门。
const MAX_LOSS_SHARE: f64 = 0.25;
/// 每封击杀的攻击者中位数超过它就是舰队战。
const MAX_MEDIAN_ATTACKERS: usize = 30;
/// 玩家军团的 ID 从这里开始；同在一个 NPC 军团不代表是一伙。
const PLAYER_CORPORATION_MIN: i64 = 2_000_000;
/// 结果里每处最多带几封最近的击杀 ID。
const MAX_KILL_IDS: usize = 5;

const GROUP_SMART_BOMB: i64 = 72;
const GROUP_INTERDICTOR: i64 = 541;
const GROUP_HEAVY_INTERDICTION_CRUISER: i64 = 894;

/// 多久重算一次。
const REFRESH: Duration = Duration::from_secs(60);
/// 星门表多久重新向 SDE 缓存要一次。
const GATES_TTL: Duration = Duration::from_secs(86_400);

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
    pub attackers: Vec<CampAttacker>,
}

impl GateKill {
    /// 受害者和全部玩家攻击者同属一个组织。
    fn internal(&self) -> bool {
        self.victim_side.is_some() && self.attackers.iter().all(|a| a.side == self.victim_side)
    }
}

/// 一伙人和他们在这道门上的击杀（按时间升序）。
#[derive(Debug, Clone, Default)]
pub struct Crew {
    pub kills: Vec<GateKill>,
    pub incidents: usize,
    last: i64,
    characters: HashSet<i64>,
    sides: HashSet<Side>,
}

impl Crew {
    fn absorb(&mut self, other: Self) {
        self.kills.extend(other.kills);
        self.last = self.last.max(other.last);
        self.characters.extend(other.characters);
        self.sides.extend(other.sides);
    }

    fn victims(&self) -> usize {
        self.kills
            .iter()
            .map(|kill| kill.victim)
            .collect::<HashSet<_>>()
            .len()
    }

    fn median_attackers(&self) -> usize {
        let mut counts: Vec<usize> = self.kills.iter().map(|k| k.attackers.len()).collect();
        counts.sort_unstable();
        counts.get(counts.len() / 2).copied().unwrap_or(0)
    }

    fn lost(&self, kill: &GateKill) -> bool {
        self.characters.contains(&kill.victim)
            || kill
                .victim_side
                .is_some_and(|side| self.sides.contains(&side))
    }
}

/// 互相独立的击杀有几次。`kills` 按时间升序。
fn count_incidents(kills: &[GateKill]) -> usize {
    let mut count = 0;
    let mut started = 0;
    let mut victims: HashMap<i64, i64> = HashMap::new();
    let mut sides: HashMap<Side, i64> = HashMap::new();
    for kill in kills {
        let recent = |at: Option<&i64>| at.is_some_and(|at| kill.ts - at <= SAME_VICTIM_GAP_SECS);
        let again = recent(victims.get(&kill.victim))
            || kill
                .victim_side
                .is_some_and(|side| recent(sides.get(&side)));
        if count == 0 || (!again && kill.ts - started > INCIDENT_GAP_SECS) {
            count += 1;
            started = kill.ts;
        }
        victims.insert(kill.victim, kill.ts);
        if let Some(side) = kill.victim_side {
            sides.insert(side, kill.ts);
        }
    }
    count
}

/// 同一道门上的击杀里，有哪几伙人在堵门。
fn crews_at_gate(mut kills: Vec<GateKill>) -> Vec<Crew> {
    kills.sort_by_key(|kill| (kill.ts, kill.id));
    let mut crews: Vec<Crew> = Vec::new();
    for kill in &kills {
        let mut crew = Crew {
            characters: kill.attackers.iter().map(|a| a.character).collect(),
            sides: kill.attackers.iter().filter_map(|a| a.side).collect(),
            last: kill.ts,
            ..Crew::default()
        };
        crew.kills.push(kill.clone());
        let (shared, rest): (Vec<_>, Vec<_>) = crews.into_iter().partition(|other| {
            kill.ts - other.last <= QUIET_SECS && !other.characters.is_disjoint(&crew.characters)
        });
        for other in shared {
            crew.absorb(other);
        }
        crews = rest;
        crews.push(crew);
    }
    crews
        .into_iter()
        .filter_map(|mut crew| {
            crew.kills.sort_by_key(|kill| (kill.ts, kill.id));
            crew.incidents = count_incidents(&crew.kills);
            let from = crew.kills.first()?.ts - LOSS_PAD_SECS;
            let to = crew.last + LOSS_PAD_SECS;
            let losses = kills
                .iter()
                .filter(|kill| (from..=to).contains(&kill.ts) && crew.lost(kill))
                .count();
            let share = losses as f64 / (losses + crew.kills.len()) as f64;
            (crew.incidents >= MIN_INCIDENTS
                && crew.victims() >= 2
                && share < MAX_LOSS_SHARE
                && crew.median_attackers() <= MAX_MEDIAN_ATTACKERS)
                .then_some(crew)
        })
        .collect()
}

/// 从星门附近的击杀里找出堵门的人。
pub fn detect(kills: Vec<GateKill>) -> Vec<Crew> {
    let mut by_gate: HashMap<i64, Vec<GateKill>> = HashMap::new();
    for kill in kills {
        if !kill.attackers.is_empty() && !kill.internal() {
            by_gate.entry(kill.gate).or_default().push(kill);
        }
    }
    by_gate.into_values().flat_map(crews_at_gate).collect()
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
        "SELECT kill_id, ts, system_id, pos_x, pos_y, pos_z, victim_character, victim_corporation, victim_alliance \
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

// ---------- 汇总 ----------

/// 玩家造成的伤害过半来自立体炸弹。
fn by_smart_bomb(kill: &GateKill, groups: &HashMap<i64, i64>) -> bool {
    let (mut bombs, mut total) = (0, 0);
    for attacker in &kill.attackers {
        total += attacker.damage;
        if attacker.weapon.and_then(|id| groups.get(&id)) == Some(&GROUP_SMART_BOMB) {
            bombs += attacker.damage;
        }
    }
    bombs * 2 > total
}

fn with_interdictor(kill: &GateKill, groups: &HashMap<i64, i64>) -> bool {
    kill.attackers.iter().any(|attacker| {
        matches!(
            attacker.ship.and_then(|id| groups.get(&id)),
            Some(&(GROUP_INTERDICTOR | GROUP_HEAVY_INTERDICTION_CRUISER))
        )
    })
}

/// 这些击杀用到的武器和舰船。
fn types_of(crew: &Crew) -> impl Iterator<Item = i64> + '_ {
    crew.kills
        .iter()
        .flat_map(|kill| &kill.attackers)
        .flat_map(|attacker| [attacker.ship, attacker.weapon])
        .flatten()
}

/// `groups` 是物品类型 → 分组；有一样还没查到，武器和舰船相关的两项就不给。
pub fn summarize(crew: &Crew, gate: &Gate, groups: &HashMap<i64, i64>) -> KillCamp {
    let known = types_of(crew).all(|id| groups.contains_key(&id));
    let count = |test: fn(&GateKill, &HashMap<i64, i64>) -> bool| {
        known.then(|| crew.kills.iter().filter(|kill| test(kill, groups)).count())
    };
    KillCamp {
        system_id: gate.system,
        gate_id: gate.id,
        destination_id: gate.destination,
        kills: crew.kills.len(),
        incidents: crew.incidents,
        victims: crew.victims(),
        attackers: crew.characters.len(),
        smartbomb_kills: count(by_smart_bomb),
        interdictor_kills: count(with_interdictor),
        first_at: crew.kills.first().map_or(0, |kill| kill.ts),
        last_at: crew.kills.last().map_or(0, |kill| kill.ts),
        kill_ids: crew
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

/// 定时重算用的状态：星门表和查过的物品分组。
pub struct CampFinder {
    db: Arc<KillsDb>,
    sde: Arc<SdeService>,
    gates: Option<(tokio::time::Instant, Gates)>,
    groups: HashMap<i64, i64>,
    /// 上次算的时候还不知道分组的物品，最近的堵门用到的在前
    unknown: Vec<i64>,
}

/// SDE 里没有这个物品时记的分组，免得一直重查。
const NO_GROUP: i64 = 0;

impl CampFinder {
    pub fn new(db: Arc<KillsDb>, sde: Arc<SdeService>) -> Self {
        Self {
            db,
            sde,
            gates: None,
            groups: HashMap::new(),
            unknown: Vec::new(),
        }
    }

    /// 星门表过期了就换新的；换不到沿用旧的。
    async fn refresh_gates(&mut self) {
        if matches!(&self.gates, Some((at, _)) if at.elapsed() < GATES_TTL) {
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
        #[derive(Deserialize)]
        struct Type {
            #[serde(rename = "groupID")]
            group: i64,
        }
        let mut learned = false;
        for id in std::mem::take(&mut self.unknown) {
            let group = match u32::try_from(id) {
                Err(_) => NO_GROUP,
                Ok(record) => {
                    let key = Key::Record {
                        table: "types",
                        id: record,
                    };
                    match self.sde.get(&key).await {
                        Ok(served) => serde_json::from_slice::<Type>(&served.body)
                            .map_or(NO_GROUP, |found| found.group),
                        Err(ServeError::NotFound) => NO_GROUP,
                        Err(error) => {
                            warn!(?error, id, "cannot look up the group of a type");
                            return learned;
                        }
                    }
                }
            };
            self.groups.insert(id, group);
            learned = true;
        }
        learned
    }

    /// 算一次 `now` 时的结果；星门表还没取到时返回 None。
    pub async fn find(&mut self, now: i64) -> Result<Option<KillCamps>, sqlx::Error> {
        self.refresh_gates().await;
        let Some((_, gates)) = &self.gates else {
            return Ok(None);
        };
        // 多读一段：窗口开头那次堵门要看得到它更早的击杀
        let kills = gate_kills(&self.db, gates, now - WINDOW_SECS - QUIET_SECS, now).await?;
        let mut crews = detect(kills);
        crews.retain(|crew| crew.last >= now - WINDOW_SECS);
        crews.sort_by_key(|crew| (-crew.last, crew.kills[0].id));

        let mut seen = HashSet::new();
        self.unknown = crews
            .iter()
            .flat_map(types_of)
            .filter(|id| !self.groups.contains_key(id) && seen.insert(*id))
            .collect();
        let camps = crews
            .iter()
            .filter_map(|crew| {
                let gate = gates.get(crew.kills.first()?.gate)?;
                Some(summarize(crew, gate, &self.groups))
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
        if finder.learn().await {
            finder.publish_to(&board).await;
        }
        tokio::time::sleep(REFRESH).await;
    }
}
