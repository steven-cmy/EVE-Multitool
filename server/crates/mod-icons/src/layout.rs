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
/// 图标是 64 像素，有原生大图的类型在大于 64 的尺寸用大图，其余尺寸都是重采样；512 和 1024 是老 Worker 因免费套餐的 CPU 限制没开的尺寸（CCP 官方图片服务也提供）。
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
    /// 客户端自带的 128 像素原图（在 `blobs/` 下，只在 `clean` 索引里有），128 像素用它。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub m: Option<String>,
    /// 同上，更大的原图（通常 512 像素），256 及以上用它。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub l: Option<String>,
}

impl TypeEntry {
    /// 这个尺寸该用哪张原生大图；没有就用 64 像素图标。
    pub fn large(&self, size: u32) -> Option<&str> {
        match size {
            0..=NATIVE_SIZE => None,
            65..=128 => self.m.as_deref(),
            _ => self.l.as_deref(),
        }
    }
}

pub type Shard = BTreeMap<String, TypeEntry>;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BuildInfo {
    pub build: u64,
    #[serde(rename = "generatedAt")]
    pub generated_at: String,
    pub types: BTreeMap<String, usize>,
    /// 生成时的 `RECIPE`；早先的文件里没有，算 0。
    #[serde(default)]
    pub recipe: u32,
}

/// 游戏自带的角标。
pub const BADGE_CATALOG: [(&str, &str); 26] = [
    ("meta-t1", "Tech I"),
    ("meta-t2", "Tech II"),
    ("meta-t3", "Tech III"),
    ("meta-t4", "Tech IV (not used by any item)"),
    ("meta-early-t1", "Tech I, earliest artwork (old set only)"),
    ("meta-early-t2", "Tech II, earliest artwork (old set only)"),
    ("meta-early-t3", "Tech III, earliest artwork (old set only)"),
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

/// 客户端里有、但没有物品使用的角标：生成器不导出它们，由 `utility-list.txt` 按 `badge-{套}-{名称}` 导出。
pub const EXTRA_BADGES: [(&str, &str); 4] = [
    ("new", "meta-t4"),
    ("old", "meta-early-t1"),
    ("old", "meta-early-t2"),
    ("old", "meta-early-t3"),
];

/// 旧版 T4 角标：当前客户端已经没有旧版图案，用生成器自带的那张（它没有用到）。
pub const OLD_T4_BADGE: &[u8] =
    include_bytes!("../../../vendor/turtletools/eveicongenerator/src/rsc/overlay/old/Tech 4.png");

/// 生成内容的版本：导出的文件有增减时加一，客户端版本没变也会重新生成一次。
pub const RECIPE: u32 = 2;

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
