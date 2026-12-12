//! 线路协议（与前端 `relayProtocol.ts` 对应）。只传每秒聚合桶，不传原始日志行。

use std::collections::HashMap;

use serde::{Deserialize, Serialize};

pub const PROTOCOL_VERSION: u32 = 1;
/// 单条消息上限（字节）。
pub const MAX_MESSAGE_BYTES: usize = 2048;

/// 控制/压制的一项（一秒内同一来源的周期数）。
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct CtlEntry {
    pub dir: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub other: String,
    #[serde(default)]
    pub n: u32,
    #[serde(default)]
    pub gj: f64,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct SecondBin {
    pub char: String,
    pub t: i64,
    pub seq: u64,
    pub dmg_out: HashMap<String, f64>,
    pub deflected: f64,
    pub hits_out: u32,
    pub miss_out: u32,
    pub dmg_in: f64,
    pub hits_in: u32,
    pub miss_in: u32,
    pub rep_out: HashMap<String, f64>,
    pub rep_in: HashMap<String, f64>,
    pub cap_out: f64,
    pub cap_in: f64,
    pub ctl: Vec<CtlEntry>,
}

#[derive(Debug, Deserialize)]
pub struct HelloChar {
    pub char: String,
    #[serde(default)]
    pub name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ClientMsg {
    Hello {
        v: u32,
        #[serde(default)]
        client: String,
        #[serde(default)]
        chars: Vec<HelloChar>,
    },
    Bins {
        bins: Vec<SecondBin>,
    },
    Gap {
        char: String,
        #[serde(rename = "fromT")]
        from_t: i64,
        #[serde(rename = "toT")]
        to_t: i64,
    },
    /// 订阅（观看端）：`every` 秒一次（1 到 10），`detail` 为 `members` 或 `team`。
    Sub {
        #[serde(default = "one")]
        every: u32,
        #[serde(default)]
        detail: Detail,
    },
}

fn one() -> u32 {
    1
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Detail {
    #[default]
    Members,
    Team,
}

#[derive(Debug, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ServerMsg<'a> {
    Ack {
        char: &'a str,
        #[serde(rename = "upTo")]
        up_to: u64,
    },
    Error {
        code: &'a str,
    },
    Welcome {
        v: u32,
        room: &'a str,
    },
}

/// 单个成员的汇总行（数值取整，减少字节也减少“没变化”的误报）。
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MemberRow {
    pub char: String,
    pub name: String,
    /// 最近 10/30/60 秒的伤害速率
    pub dps: [i64; 3],
    pub hps30: i64,
    pub taken10: i64,
    pub dmg_out: i64,
    pub rep_out: i64,
    /// 最近 30 秒的电容速率（GJ/s，取整）：毁电、吸电、传电给出，被毁电、被吸电、收到传电。
    pub cap: [i64; 6],
    /// 最后一次收到数据距现在的秒数
    pub idle: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct TargetRow {
    pub key: String,
    pub damage: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct CtlRow {
    pub char: String,
    pub dir: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub other: String,
    pub start: i64,
    pub end: i64,
    pub count: u32,
}

/// 某个目标上我方累计的毁电/吸电量（GJ）。键是日志里对方的名字。
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct EnergyRow {
    pub key: String,
    pub neut: i64,
    pub nos: i64,
}

/// 毁空警告：某成员对某目标的毁电/吸电量为 0 或接近 0。
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct DryRow {
    pub char: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub other: String,
    /// 窗口内平均每周期量与该成员见过的满额周期量（GJ，一位小数）
    pub per: f64,
    pub full: f64,
    pub cycles: u32,
    pub start: i64,
    pub end: i64,
}

/// 广播给观看端的快照。`full=false` 时 `members` 只含相比上次发生变化的成员；
/// `targets`/`ctl` 缺省表示与上一条相同。
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub t: i64,
    pub full: bool,
    pub count: usize,
    pub team_dps: [i64; 3],
    pub team_hps30: i64,
    pub team_cap: [i64; 6],
    pub focus: f64,
    pub members: Vec<MemberRow>,
    pub removed: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub targets: Option<Vec<TargetRow>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ctl: Option<Vec<CtlRow>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dry: Option<Vec<DryRow>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub energy: Option<Vec<EnergyRow>>,
}
