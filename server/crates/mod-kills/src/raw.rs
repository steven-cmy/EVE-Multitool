//! 击杀原文：各来源收到的 JSON 一个字段都不删，聚合成一个对象，zstd 压缩后存进 `kills_kill.raw`。
//!
//! `{ "esi": <ESI 击杀原文>, "zkb": <zKill 附加信息>, "r2z2": <R2Z2 条目里其余的外层字段>,
//!    "sources": ["everef", "r2z2"] }`

use std::io;

use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;
use tracing::warn;

const LEVEL: i32 = 3;

/// 一次收到的原文。
#[derive(Debug, Clone, Default)]
pub struct RawParts {
    pub esi: Option<Box<RawValue>>,
    pub zkb: Option<Box<RawValue>>,
    pub r2z2: Option<Box<RawValue>>,
}

/// 库里存的聚合对象。
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Aggregate {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub esi: Option<Box<RawValue>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub zkb: Option<Box<RawValue>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub r2z2: Option<Box<RawValue>>,
    /// 同一封击杀后来收到的、和已存的不一样的原文（按理不会发生）
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub esi_conflicts: Vec<Box<RawValue>>,
    /// 出现过的来源，按首次出现顺序
    #[serde(default)]
    pub sources: Vec<String>,
}

fn same_json(a: &RawValue, b: &RawValue) -> bool {
    let parse = |raw: &RawValue| serde_json::from_str::<serde_json::Value>(raw.get()).ok();
    a.get() == b.get() || parse(a) == parse(b)
}

impl Aggregate {
    /// 只补上还没有的部分，已有的不动；返回有没有变化。
    pub fn merge(&mut self, kill_id: i64, source: &str, parts: &RawParts) -> bool {
        let mut changed = false;
        match (&self.esi, &parts.esi) {
            (None, Some(new)) => {
                self.esi = Some(new.clone());
                changed = true;
            }
            (Some(old), Some(new))
                if !same_json(old, new)
                    && !self.esi_conflicts.iter().any(|seen| same_json(seen, new)) =>
            {
                warn!(kill_id, source, "killmail differs from the stored original");
                self.esi_conflicts.push(new.clone());
                changed = true;
            }
            _ => {}
        }
        if self.zkb.is_none() && parts.zkb.is_some() {
            self.zkb.clone_from(&parts.zkb);
            changed = true;
        }
        if self.r2z2.is_none() && parts.r2z2.is_some() {
            self.r2z2.clone_from(&parts.r2z2);
            changed = true;
        }
        if !self.sources.iter().any(|seen| seen == source) {
            self.sources.push(source.to_owned());
            changed = true;
        }
        changed
    }

    pub fn compress(&self) -> io::Result<Vec<u8>> {
        let json = serde_json::to_vec(self)?;
        zstd::encode_all(json.as_slice(), LEVEL)
    }

    pub fn decompress(bytes: &[u8]) -> io::Result<Self> {
        let json = zstd::decode_all(bytes)?;
        Ok(serde_json::from_slice(&json)?)
    }
}
