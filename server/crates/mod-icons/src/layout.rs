//! 存储布局与 URL 约定（和原图标服务 `eve-icons` 的 R2 布局一致）。
//!
//! ```text
//! blobs/{文件}.png                 按内容哈希命名的图标，所有风格共用，只增不删
//! index/{风格}/{n}.json            分片 n = typeID / 512：{ "<typeID>": 条目 }
//! badges/{old|new}/{名称}.png      16x16 角标
//! assets/{bpo,bpo_overlay,bpc,bpc_overlay}.png   蓝图外观的图层
//! meta/build.json                  { build, generatedAt, types }，最后写
//! ```

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

pub const STYLES: [&str; 4] = ["old", "new", "bonus", "clean"];
/// 根路径上的默认风格。
pub const DEFAULT_STYLE: &str = "old";
/// 自定义角标组合用这个风格的基础图标。
pub const BASE_STYLE: &str = "clean";
/// 源图是 64 像素，其他尺寸都是重采样；512 和 1024 是老 Worker 因免费套餐的 CPU 限制没开的尺寸（CCP 官方图片服务也提供）。
pub const SIZES: [u32; 6] = [32, 64, 128, 256, 512, 1024];
/// 内存里只缓存不超过这个尺寸的渲染结果：大尺寸的图每张可能有几百 KB，交给 Cloudflare 缓存。
pub const MEMORY_CACHE_MAX_SIZE: u32 = 256;
pub const NATIVE_SIZE: u32 = 64;
pub const SHARD_SIZE: u32 = 512;
pub const BUILD_KEY: &str = "meta/build.json";
pub const BLUEPRINT_ASSETS: [&str; 4] = ["bpo", "bpo_overlay", "bpc", "bpc_overlay"];
pub const BADGE_SETS: [&str; 2] = ["old", "new"];
/// 蓝图外观的种类：背景 `{kind}` 和叠加层 `{kind}_overlay`。
pub const BLUEPRINT_KINDS: [&str; 2] = ["bpo", "bpc"];
pub const BADGE_FAMILIES: [&str; 3] = ["meta", "module", "clone"];

pub fn shard_index(type_id: u32) -> u32 {
    type_id / SHARD_SIZE
}

pub fn shard_key(style: &str, type_id: u32) -> String {
    format!("index/{style}/{}.json", shard_index(type_id))
}

pub fn blob_key(file: &str) -> String {
    format!("blobs/{file}")
}

pub fn badge_key(set: &str, name: &str) -> String {
    format!("badges/{set}/{name}.png")
}

pub fn asset_key(name: &str) -> String {
    format!("assets/{name}.png")
}

/// 索引分片里的一个类型。
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct TypeEntry {
    /// 图标文件名（在 `blobs/` 下）。
    pub i: String,
    /// 图标本身已经带蓝图（`bp`）、反应公式（`re`）、遗物（`rl`）背景时设置。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub k: Option<String>,
    /// 蓝图副本图标的文件名。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub c: Option<String>,
    /// 这个类型自带的角标（只在 `clean` 索引里有）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub o: Option<Vec<String>>,
}

pub type Shard = BTreeMap<String, TypeEntry>;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BuildInfo {
    pub build: u64,
    #[serde(rename = "generatedAt")]
    pub generated_at: String,
    pub types: BTreeMap<String, usize>,
}

/// 游戏自带的角标。
pub const BADGE_CATALOG: [(&str, &str); 22] = [
    ("meta-t1", "Tech I"),
    ("meta-t2", "Tech II"),
    ("meta-t3", "Tech III"),
    ("meta-faction", "Faction"),
    ("meta-deadspace", "Deadspace"),
    ("meta-officer", "Officer"),
    ("meta-storyline", "Storyline"),
    ("meta-abyssal", "Abyssal"),
    ("meta-aberrant", "Aberrant"),
    ("meta-academy", "Academy"),
    ("meta-nes", "New Eden Store"),
    ("meta-timelimited", "Time-limited"),
    ("meta-structure-t1", "Structure Tech I"),
    ("meta-structure-t2", "Structure Tech II"),
    ("meta-structure-faction", "Structure Faction"),
    ("module-high", "High slot"),
    ("module-medium", "Mid slot"),
    ("module-low", "Low slot"),
    ("module-rig", "Rig slot"),
    ("module-subsystem", "Subsystem slot"),
    ("clone-alpha", "Alpha clone"),
    ("clone-omega", "Omega clone"),
];

/// 角标名：`family-xxx[-yyy]`，只含小写字母数字。
pub fn is_badge_name(name: &str) -> bool {
    let mut parts = name.split('-');
    match parts.next() {
        Some(family) if BADGE_FAMILIES.contains(&family) => {}
        _ => return false,
    }
    let rest: Vec<&str> = parts.collect();
    !rest.is_empty()
        && rest.iter().all(|part| {
            !part.is_empty()
                && part
                    .chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        })
}

pub fn badge_family(name: &str) -> &str {
    name.split('-').next().unwrap_or("")
}
