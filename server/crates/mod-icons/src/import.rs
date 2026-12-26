//! 把生成器产出的服务包（每个风格一个 zip）导入图标仓库。
//! 顺序和原来的 `sync.ts` 一致：先写图标，再角标和蓝图图层，再索引分片，`build.json` 最后写，
//! 读的人不会看到指向缺失文件的索引。图标文件按内容哈希命名，已有的不重写，旧的不删。

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::File;
use std::io::Read;
use std::path::Path;

use serde::Deserialize;

use crate::layout::{
    asset_key, badge_key, blob_key, shard_index, shard_key, BuildInfo, Shard, TypeEntry,
    BADGE_SETS, BLUEPRINT_ASSETS, BUILD_KEY, EXTRA_BADGES, OLD_T4_BADGE, RECIPE, STYLES,
};
use crate::store::Store;

/// 一个风格至少要有这么多类型才发布，防止生成器出了问题把空索引发出去。
pub const MIN_TYPES: usize = 20_000;

#[derive(Debug, Default, Deserialize)]
struct Kinds {
    icon: Option<String>,
    bp: Option<String>,
    bpc: Option<String>,
    reaction: Option<String>,
    relic: Option<String>,
}

type ServiceMetadata = HashMap<String, Kinds>;
type OverlayMetadata = HashMap<String, Vec<String>>;
/// typeID → 尺寸档（`128`、`512`）→ 文件名。
type LargeMetadata = HashMap<String, HashMap<String, String>>;

#[derive(Debug, Default, PartialEq, Eq)]
pub struct ImportReport {
    pub new_blobs: usize,
    pub shards_written: usize,
    pub types: BTreeMap<String, usize>,
}

fn open(path: &Path) -> Result<zip::ZipArchive<File>, String> {
    let file = File::open(path).map_err(|error| format!("{}: {error}", path.display()))?;
    zip::ZipArchive::new(file).map_err(|error| format!("{}: {error}", path.display()))
}

/// 读条目时预分配缓冲的上限（64 MiB）。
const MAX_PREALLOC: u64 = 64 * 1024 * 1024;

fn read_entry(archive: &mut zip::ZipArchive<File>, name: &str) -> Result<Vec<u8>, String> {
    let mut entry = archive
        .by_name(name)
        .map_err(|error| format!("{name}: {error}"))?;
    // 声明的大小来自压缩包，不可信：预分配设上限，真实数据照常增长。
    let mut bytes = Vec::with_capacity(entry.size().min(MAX_PREALLOC) as usize);
    entry
        .read_to_end(&mut bytes)
        .map_err(|error| format!("{name}: {error}"))?;
    Ok(bytes)
}

/// 元数据 → 索引分片，以及分片用到的图标文件名。
fn build_index(
    style: &str,
    meta: &ServiceMetadata,
    overlays: Option<&OverlayMetadata>,
    large: Option<&LargeMetadata>,
) -> (BTreeMap<u32, Shard>, HashSet<String>, usize) {
    let mut shards: BTreeMap<u32, Shard> = BTreeMap::new();
    let mut files = HashSet::new();
    let mut count = 0;
    let mut ids: Vec<u32> = meta.keys().filter_map(|id| id.parse().ok()).collect();
    ids.sort_unstable();
    for id in ids.into_iter().filter(|id| *id > 0) {
        let kinds = &meta[&id.to_string()];
        let Some(icon) = kinds.icon.clone().filter(|name| !name.is_empty()) else {
            continue;
        };
        let mut entry = TypeEntry {
            i: icon.clone(),
            ..TypeEntry::default()
        };
        // 反应公式也会列出一个 `bp` 图标（同一张图），所以先判断反应。
        entry.k = if kinds.reaction.is_some() {
            Some("re".to_owned())
        } else if kinds.relic.is_some() {
            Some("rl".to_owned())
        } else if kinds.bp.is_some() {
            Some("bp".to_owned())
        } else {
            None
        };
        files.insert(icon);
        if let Some(copy) = kinds.bpc.clone().filter(|name| !name.is_empty()) {
            files.insert(copy.clone());
            entry.c = Some(copy);
        }
        if style == "clean" {
            if let Some(badges) = overlays.and_then(|all| all.get(&id.to_string())) {
                if !badges.is_empty() {
                    let mut sorted = badges.clone();
                    sorted.sort();
                    entry.o = Some(sorted);
                }
            }
            if let Some(sources) = large.and_then(|all| all.get(&id.to_string())) {
                entry.m = sources.get("128").cloned();
                entry.l = sources.get("512").cloned();
                files.extend(sources.values().cloned());
            }
        }
        shards
            .entry(shard_index(id))
            .or_default()
            .insert(id.to_string(), entry);
        count += 1;
    }
    (shards, files, count)
}

pub fn import(
    store: &Store,
    bundles: &Path,
    build: u64,
    min_types: usize,
    generated_at: &str,
) -> Result<ImportReport, String> {
    let mut report = ImportReport::default();
    let mut indexes = Vec::new();

    // 先读完四个风格并检查，再写任何东西。
    for style in STYLES {
        let mut archive = open(&bundles.join(format!("{style}.zip")))?;
        let meta: ServiceMetadata =
            serde_json::from_slice(&read_entry(&mut archive, "service_metadata.json")?)
                .map_err(|error| format!("{style}: service_metadata.json: {error}"))?;
        let overlays: Option<OverlayMetadata> = if style == "clean" {
            Some(
                serde_json::from_slice(&read_entry(&mut archive, "overlay_metadata.json")?)
                    .map_err(|error| format!("{style}: overlay_metadata.json: {error}"))?,
            )
        } else {
            None
        };
        // 旧版生成器不导出大图清单：照常发布，只是没有大图
        let large: Option<LargeMetadata> = match read_entry(&mut archive, "large_metadata.json") {
            Ok(bytes) if style == "clean" => Some(
                serde_json::from_slice(&bytes)
                    .map_err(|error| format!("{style}: large_metadata.json: {error}"))?,
            ),
            Err(error) if style == "clean" => {
                tracing::warn!(%error, "the generator exported no large icons");
                None
            }
            _ => None,
        };
        let (shards, files, count) = build_index(style, &meta, overlays.as_ref(), large.as_ref());
        if count < min_types {
            return Err(format!(
                "{style}: only {count} types, refusing to publish (expected at least {min_types})"
            ));
        }
        let present: HashSet<String> = archive
            .file_names()
            .map(|name| name.map(|n| n.into_owned()))
            .collect::<Result<_, _>>()
            .map_err(|error| format!("{style}.zip: {error}"))?;
        if let Some(missing) = files.iter().find(|name| !present.contains(*name)) {
            return Err(format!("{style}: {missing} is missing from the bundle"));
        }
        report.types.insert(style.to_owned(), count);
        indexes.push((style, shards, files));
    }

    // 1. 还没有的图标
    for (style, _, files) in &indexes {
        let mut archive = open(&bundles.join(format!("{style}.zip")))?;
        for name in files {
            let key = blob_key(name);
            if !store.exists(&key) {
                store
                    .put(&key, &read_entry(&mut archive, name)?)
                    .map_err(|error| format!("{key}: {error}"))?;
                report.new_blobs += 1;
            }
        }
    }

    // 2. 角标（在 clean 包的 overlay/ 下）
    let mut clean = open(&bundles.join("clean.zip"))?;
    for set in BADGE_SETS {
        let prefix = format!("overlay/{set}/");
        let names: Vec<String> = clean
            .file_names()
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| format!("clean.zip: {error}"))?
            .into_iter()
            .filter(|name| name.starts_with(&prefix) && name.ends_with(".png"))
            .map(|name| name.into_owned())
            .collect();
        if names.is_empty() {
            return Err(format!("no {set} badges in the clean bundle"));
        }
        for name in names {
            let badge = name[prefix.len()..name.len() - 4].to_owned();
            store
                .put_if_changed(&badge_key(set, &badge), &read_entry(&mut clean, &name)?)
                .map_err(|error| error.to_string())?;
        }
    }

    // 2b. 蓝图外观图层
    let mut assets = open(&bundles.join("blueprint-assets.zip"))?;
    for name in BLUEPRINT_ASSETS {
        let bytes = read_entry(&mut assets, &format!("{name}.png"))?;
        store
            .put_if_changed(&asset_key(name), &bytes)
            .map_err(|error| error.to_string())?;
    }

    // 2c. 没有物品使用的角标。客户端以后可能删掉它们，缺了只警告，不影响其他图标发布
    store
        .put_if_changed(&badge_key("old", "meta-t4"), OLD_T4_BADGE)
        .map_err(|error| error.to_string())?;
    for (set, name) in EXTRA_BADGES {
        match read_entry(&mut assets, &format!("badge-{set}-{name}.png")) {
            Ok(bytes) => {
                store
                    .put_if_changed(&badge_key(set, name), &bytes)
                    .map_err(|error| error.to_string())?;
            }
            Err(error) => tracing::warn!(set, name, %error, "unused badge is not in the client"),
        }
    }

    // 3. 变了的索引分片
    for (style, shards, _) in &indexes {
        for (number, shard) in shards {
            let body = serde_json::to_vec(shard).map_err(|error| error.to_string())?;
            let key = shard_key(style, number * crate::layout::SHARD_SIZE);
            if store
                .put_if_changed(&key, &body)
                .map_err(|error| error.to_string())?
            {
                report.shards_written += 1;
            }
        }
    }

    // 4. 最后写 build.json
    let info = BuildInfo {
        build,
        generated_at: generated_at.to_owned(),
        types: report.types.clone(),
        recipe: RECIPE,
    };
    store
        .put(
            BUILD_KEY,
            &serde_json::to_vec(&info).map_err(|error| error.to_string())?,
        )
        .map_err(|error| error.to_string())?;
    Ok(report)
}
