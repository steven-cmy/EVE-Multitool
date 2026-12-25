//! R2Z2 的输入结构，和对外接口返回的击杀结构（字段名与前端 `BattleKillmail` 一致）。

use std::collections::BTreeMap;

use serde::de::Error as _;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::value::RawValue;
use utoipa::ToSchema;

use crate::raw::RawParts;

// ---------- R2Z2 输入 ----------

#[derive(Debug, Clone)]
pub struct R2z2Entry {
    pub killmail_id: i64,
    pub hash: String,
    pub esi: EsiKillmail,
    pub zkb: ZkbInput,
    pub sequence_id: i64,
    /// 收到的原文：`esi`、`zkb` 和其余的外层字段
    pub raw: RawParts,
}

impl<'de> Deserialize<'de> for R2z2Entry {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let mut fields = BTreeMap::<String, Box<RawValue>>::deserialize(deserializer)?;
        let esi = fields
            .remove("esi")
            .ok_or_else(|| D::Error::missing_field("esi"))?;
        let zkb = fields.remove("zkb");
        let number = |name: &str| {
            fields
                .get(name)
                .and_then(|value| serde_json::from_str::<i64>(value.get()).ok())
        };
        let killmail_id =
            number("killmail_id").ok_or_else(|| D::Error::missing_field("killmail_id"))?;
        let sequence_id = number("sequence_id").unwrap_or_default();
        let hash = fields
            .get("hash")
            .and_then(|value| serde_json::from_str::<String>(value.get()).ok())
            .ok_or_else(|| D::Error::missing_field("hash"))?;
        Ok(Self {
            killmail_id,
            hash,
            sequence_id,
            esi: serde_json::from_str(esi.get()).map_err(D::Error::custom)?,
            zkb: match &zkb {
                Some(zkb) => serde_json::from_str(zkb.get()).map_err(D::Error::custom)?,
                None => ZkbInput::default(),
            },
            raw: RawParts {
                r2z2: serde_json::value::to_raw_value(&fields).ok(),
                esi: Some(esi),
                zkb,
            },
        })
    }
}

/// EVE Ref 归档里的一封击杀：ESI 原样，没有 zKill 附加信息。
#[derive(Debug, Clone)]
pub struct ArchiveKill {
    pub killmail_id: i64,
    pub esi: EsiKillmail,
    /// 收到的原文
    pub raw: Box<RawValue>,
}

impl ArchiveKill {
    /// 原文里没带 `killmail_id` 时用请求里的 `id`；原文照原样保留。
    pub fn from_slice_with_id(id: i64, bytes: &[u8]) -> Result<Self, serde_json::Error> {
        let raw: Box<RawValue> = serde_json::from_slice(bytes)?;
        Ok(Self {
            killmail_id: id,
            esi: serde_json::from_str(raw.get())?,
            raw,
        })
    }
}

impl<'de> Deserialize<'de> for ArchiveKill {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        struct Id {
            killmail_id: i64,
        }
        let raw = Box::<RawValue>::deserialize(deserializer)?;
        let Id { killmail_id } = serde_json::from_str(raw.get()).map_err(D::Error::custom)?;
        Ok(Self {
            killmail_id,
            esi: serde_json::from_str(raw.get()).map_err(D::Error::custom)?,
            raw,
        })
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct EsiKillmail {
    pub killmail_time: String,
    pub solar_system_id: i64,
    pub victim: EsiVictim,
    #[serde(default)]
    pub attackers: Vec<EsiAttacker>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Position {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct EsiVictim {
    pub character_id: Option<i64>,
    pub corporation_id: Option<i64>,
    pub alliance_id: Option<i64>,
    pub faction_id: Option<i64>,
    pub ship_type_id: i64,
    #[serde(default)]
    pub damage_taken: i64,
    pub position: Option<Position>,
    #[serde(default)]
    pub items: Vec<EsiItem>,
}

/// 受害者的一件物品（装备、货舱、掉落/摧毁）；容器里还可以嵌套物品。
#[derive(Debug, Clone, Deserialize)]
pub struct EsiItem {
    pub item_type_id: i64,
    /// 物品所在的槽位/舱室编号（ESI 的 `flag`）
    pub flag: Option<i64>,
    pub quantity_destroyed: Option<i64>,
    pub quantity_dropped: Option<i64>,
    #[serde(default)]
    pub items: Vec<EsiItem>,
}

/// 把物品（含容器里的）按类型合并成 (类型, 数量)，数量是摧毁加掉落，按类型升序。
pub fn aggregate_items(items: &[EsiItem]) -> Vec<(i64, i64)> {
    fn walk(items: &[EsiItem], totals: &mut std::collections::BTreeMap<i64, i64>) {
        for item in items {
            let quantity =
                item.quantity_destroyed.unwrap_or(0) + item.quantity_dropped.unwrap_or(0);
            if quantity > 0 {
                *totals.entry(item.item_type_id).or_insert(0) += quantity;
            }
            walk(&item.items, totals);
        }
    }
    let mut totals = std::collections::BTreeMap::new();
    walk(items, &mut totals);
    totals.into_iter().collect()
}

/// 装配位置：低/中/高槽、改装件、子系统、无人机舱、战斗机舱与发射管。
fn is_fit_flag(flag: i64) -> bool {
    matches!(flag, 11..=34 | 87 | 92..=99 | 125..=132 | 158..=163)
}

/// 受害者装配位上的东西（只看顶层，不含货舱、容器内容和植入体），按 (槽位, 类型) 合并。
pub fn fit_items(items: &[EsiItem]) -> Vec<KillFitItem> {
    let mut totals = std::collections::BTreeMap::new();
    for item in items {
        let quantity = item.quantity_destroyed.unwrap_or(0) + item.quantity_dropped.unwrap_or(0);
        if let Some(flag) = item.flag.filter(|flag| is_fit_flag(*flag) && quantity > 0) {
            *totals.entry((flag, item.item_type_id)).or_insert(0) += quantity;
        }
    }
    totals
        .into_iter()
        .map(|((flag, type_id), quantity)| KillFitItem {
            flag,
            type_id,
            quantity,
        })
        .collect()
}

#[derive(Debug, Clone, Deserialize)]
pub struct EsiAttacker {
    pub character_id: Option<i64>,
    pub corporation_id: Option<i64>,
    pub alliance_id: Option<i64>,
    pub faction_id: Option<i64>,
    pub ship_type_id: Option<i64>,
    pub weapon_type_id: Option<i64>,
    #[serde(default)]
    pub damage_done: i64,
    #[serde(default)]
    pub final_blow: bool,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct ZkbInput {
    #[serde(rename = "locationID")]
    pub location_id: Option<i64>,
    #[serde(rename = "totalValue", default)]
    pub total_value: f64,
    #[serde(default)]
    pub points: i64,
    #[serde(default)]
    pub npc: bool,
    #[serde(default)]
    pub solo: bool,
    #[serde(default)]
    pub awox: bool,
    #[serde(default)]
    pub labels: Vec<String>,
    /// zKill 懒加载取到的原文
    #[serde(skip)]
    pub raw: Option<Box<RawValue>>,
}

// ---------- 对外输出 ----------

/// 一个共同星系。
#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CopresenceSystem {
    pub system_id: i64,
    /// 窗口内在该星系出现过的角色数
    pub residents: i64,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CopresencePilot {
    pub character_id: i64,
    /// 两人都在共同星系出现的天数
    pub same_days: usize,
    /// 两项合并后的偶然概率
    pub chance: f64,
    /// 已知至少有一个共同星系时，偶然能有这么多个的概率
    pub place_chance: f64,
    /// 在共同星系里已知至少撞上一天时，偶然能撞上这么多天的概率
    pub time_chance: f64,
    /// 24 小时分布的余弦相似度，0 到 1
    pub hour_similarity: f64,
    /// 共同星系，常客少的在前
    pub systems: Vec<CopresenceSystem>,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct Copresence {
    pub window_days: i64,
    /// 比较过的候选人数
    pub candidates_tested: usize,
    pub results: Vec<CopresencePilot>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct KillPosition {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct KillZkb {
    #[serde(rename = "totalValue")]
    pub total_value: f64,
    pub points: i64,
    pub npc: bool,
    pub solo: bool,
    pub awox: bool,
    #[serde(rename = "locationID", skip_serializing_if = "Option::is_none")]
    pub location_id: Option<i64>,
    pub labels: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct KillVictim {
    #[serde(rename = "characterID", skip_serializing_if = "Option::is_none")]
    pub character_id: Option<i64>,
    #[serde(rename = "corporationID", skip_serializing_if = "Option::is_none")]
    pub corporation_id: Option<i64>,
    #[serde(rename = "allianceID", skip_serializing_if = "Option::is_none")]
    pub alliance_id: Option<i64>,
    #[serde(rename = "factionID", skip_serializing_if = "Option::is_none")]
    pub faction_id: Option<i64>,
    #[serde(rename = "shipTypeID")]
    pub ship_type_id: i64,
    #[serde(rename = "damageTaken")]
    pub damage_taken: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct KillAttacker {
    #[serde(rename = "characterID", skip_serializing_if = "Option::is_none")]
    pub character_id: Option<i64>,
    #[serde(rename = "corporationID", skip_serializing_if = "Option::is_none")]
    pub corporation_id: Option<i64>,
    #[serde(rename = "allianceID", skip_serializing_if = "Option::is_none")]
    pub alliance_id: Option<i64>,
    #[serde(rename = "factionID", skip_serializing_if = "Option::is_none")]
    pub faction_id: Option<i64>,
    #[serde(rename = "shipTypeID", skip_serializing_if = "Option::is_none")]
    pub ship_type_id: Option<i64>,
    #[serde(rename = "damageDone")]
    pub damage_done: i64,
    #[serde(rename = "finalBlow")]
    pub final_blow: bool,
}

/// 一封击杀邮件，字段与前端战报用的 `BattleKillmail` 对齐。
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct Kill {
    #[serde(rename = "killmailID")]
    pub killmail_id: i64,
    pub hash: String,
    /// `YYYY-MM-DDTHH:MM:SSZ`
    pub time: String,
    #[serde(rename = "solarSystemID")]
    pub solar_system_id: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub position: Option<KillPosition>,
    /// zKill 附加信息；来自 EVE Ref 归档的历史击杀没有，这时不出现
    #[serde(skip_serializing_if = "Option::is_none")]
    pub zkb: Option<KillZkb>,
    pub victim: KillVictim,
    pub attackers: Vec<KillAttacker>,
    /// 受害者的全部物品（舰体之外：装备、货舱，摧毁加掉落），按类型合并；
    /// 用来按我们自己的价格算 ISK。库里没有记录（旧数据）时不出现。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub items: Option<Vec<KillItem>>,
    /// 受害者的装配；只有实体查询带 `fit=true`、该实体是受害者且库里有原文时出现。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fit: Option<Vec<KillFitItem>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct KillFitItem {
    pub flag: i64,
    #[serde(rename = "typeID")]
    pub type_id: i64,
    pub quantity: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct KillItem {
    #[serde(rename = "typeID")]
    pub type_id: i64,
    pub quantity: i64,
}

/// 窗口或实体查询的结果。
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct KillList {
    /// 按时间升序
    pub kills: Vec<Kill>,
    /// 结果被条数上限截断时为 true，调用方应缩小时间窗口
    pub truncated: bool,
}

/// 一个星系在时间窗口内的击杀汇总。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct KillHeatSystem {
    pub system_id: i64,
    /// 全部击杀
    pub kills: i64,
    /// 其中只被 NPC 打掉的
    pub npc_kills: i64,
    /// 其中被打掉的是逃生舱
    pub pod_kills: i64,
    /// 损失价值合计（ISK）；还没从 zKill 补到价值的击杀按 0 计
    pub value: f64,
    /// 其中参加势力战争的角色损失的舰船，不含逃生舱
    pub militia_kills: i64,
}

/// 全图热度：只列有击杀的星系。
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct KillHeat {
    pub hours: u32,
    /// 生成时间（秒级时间戳），也是窗口的终点
    pub generated_at: i64,
    pub systems: Vec<KillHeatSystem>,
}

/// 普通堵门、用立体炸弹的堵门、大型舰队战。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub enum CampKind {
    Normal,
    Smartbomb,
    Fleet,
}

/// 热度：现在有没有人在蹲。按“之后一小时内又有击杀”的比例分档：high 约 33%，medium 约 11%，low 约 2%，
/// faint 不到 1%。有人在蹲但没人经过时没有击杀，所以这是下限。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub enum CampHeat {
    High,
    Medium,
    Low,
    Faint,
}

/// 一种船型（SDE 分组）有几个人开。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CampShips {
    pub group_id: i64,
    pub pilots: usize,
}

/// 一道近 24 小时有过击杀的星门。同一道门的舰队战和其余击杀分成两条。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct KillCamp {
    /// 星门所在的星系
    pub system_id: i64,
    pub gate_id: i64,
    /// 星门通往的星系
    pub destination_id: i64,
    /// 普通和立体炸弹可以同时有；舰队战单独一条
    pub kinds: Vec<CampKind>,
    pub heat: CampHeat,
    /// 近 24 小时的击杀次数；同一个人的船和太空舱算一次
    pub kills: usize,
    /// 最近一段时间里的玩家攻击者人数（去重，大概数）
    pub attackers: usize,
    /// 他们的主要船型，人多的在前；舰船资料还没查到时可能不全
    pub ships: Vec<CampShips>,
    /// 最近这伙人里，有人在此前两周至少有 3 天在这道门有过击杀
    pub regulars: bool,
    /// 这道门在此前两周常被蹲；只作参考，不影响热度
    pub often: bool,
    /// 最近的击杀里有锚定的拦截泡泡，之后也没有被打掉的记录。没有记录不代表没有泡泡
    pub anchored_bubble: bool,
    /// 攻击者里有能放拦截泡泡的船
    pub bubble_ships: bool,
    /// 最近一次击杀的时间（秒级时间戳）
    pub last_at: i64,
    /// 最近几封击杀的 ID，新的在前
    pub kill_ids: Vec<i64>,
}

/// 一个星系近期的疑似投送。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SystemDrops {
    pub system_id: i64,
    /// 几次；同一星系相隔不到 15 分钟的击杀算一次
    pub drops: usize,
    /// 最近一次的时间（秒级时间戳）
    pub last_at: i64,
}

/// 近期的疑似投送，按击杀推断。没有列出的星系不代表安全；次数多的星系也可能只是跳的船多。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct KillDrops {
    /// 计算时间（秒级时间戳），也是窗口的终点
    pub generated_at: i64,
    /// 往前看了多少秒
    pub window_seconds: i64,
    /// 从这个时间（秒）起的击杀是完整的；晚于窗口起点时，次数可能偏少
    pub covered_from: i64,
    pub systems: Vec<SystemDrops>,
}

/// 近期在星门上的击杀。没有列出的星门不代表安全。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct KillCamps {
    /// 计算时间（秒级时间戳），也是窗口的终点
    pub generated_at: i64,
    /// 往前看了多少秒
    pub window_seconds: i64,
    /// 从这个时间（秒）起的击杀是完整的；晚于窗口起点时，更早的击杀可能没有列出
    pub covered_from: i64,
    /// 采集器最近一次追平实时击杀的时间（秒）；明显早于 generatedAt 时结果可能过时
    pub caught_up_at: i64,
    /// 热的在前
    pub camps: Vec<KillCamp>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct KillsStatus {
    /// 已处理到的 R2Z2 序号，还没开始时为 0
    pub last_sequence: i64,
    pub kill_count: i64,
    /// 最旧和最新击杀的时间（秒级时间戳），库为空时为 0
    pub oldest: i64,
    pub newest: i64,
    pub retention_days: u32,
    /// 从这个时间（秒）起的击杀都完整收到了：首次启动或序号断档时重置，也不早于保留期。
    /// 比它更早的窗口，后端数据不完整，调用方应该走别的来源。
    pub coverage_from: i64,
    /// 采集器最近一次追平实时流的时间（秒）。窗口结束时间晚于它，结果可能还缺最新的击杀。
    pub caught_up_at: i64,
    /// 已用 EVE Ref 归档补齐的完整天数
    pub archive_days: i64,
    /// 排队等着向 zKill 懒取 zkb（点数、价值等）的击杀数
    pub zkb_queue: i64,
    /// 已登记的角色、军团、联盟名称数
    pub names: i64,
    /// 其中还没取到名称的
    pub names_pending: i64,
    /// 其中等着慢速补齐的历史 id
    pub names_backlog: i64,
    /// 实时采集累计跳过的单个缺失序号数（R2Z2 中间缺文件；这些击杀由回填对账补回）
    pub holes_skipped: i64,
    /// 保留期内，库里击杀数还少于 zKill 当日总数的天数（0 表示都对上了）
    pub short_days: i64,
    /// 批量补 zkb 累计发出的请求数
    pub zkb_batch_fetches: i64,
    /// 批量查询累计补到 zkb 的封数
    pub zkb_batch_filled: i64,
    /// 批量查询累计新入库的封数
    pub zkb_batch_inserted: i64,
    /// 超时或出错、改走逐封的批量查询累计次数
    pub zkb_slow_queries: i64,
    /// 因此改走逐封的击杀累计封数
    pub zkb_slow_kills: i64,
    /// 其中已经补上的累计封数
    pub zkb_slow_filled: i64,
    /// 等着在后台重试一次的批量查询数
    pub zkb_retry_pending: i64,
    /// 保存的战报快照数
    pub shares: i64,
    /// 被快照引用、不会被保留期清理删掉的击杀数
    pub pinned_kills: i64,
    /// 还没存下 ESI 原文的击杀数
    pub missing_raw: i64,
}

/// 登记需要 zkb 的击杀。
#[derive(Debug, Clone, Deserialize, ToSchema)]
pub struct ZkbRequest {
    /// 击杀邮件 id，一次最多 5000 个
    pub ids: Vec<i64>,
}

/// 登记结果：后台会慢慢向 zKill 取，调用方隔一阵再重新读击杀即可。
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ZkbRequestResult {
    /// 给的 id 里库里有的击杀数（库里没有的，比如早于保留期，后端不会去取）
    pub known: i64,
    /// 其中仍缺 zkb、已排上队的击杀数；为 0 说明都齐了
    pub pending: i64,
    /// 后台总共排着多少封
    pub queue: i64,
}
