use std::io::Write;
use std::path::Path;

use eve_mod_icons::import::import;
use eve_mod_icons::layout::{BuildInfo, Shard, BUILD_KEY, OLD_T4_BADGE};
use eve_mod_icons::run::{is_current, stored_build};
use eve_mod_icons::store::Store;
use serde_json::json;

fn write_zip(path: &Path, files: &[(&str, Vec<u8>)]) {
    let mut zip = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
    let options = zip::write::SimpleFileOptions::default();
    for (name, bytes) in files {
        zip.start_file(*name, options).unwrap();
        zip.write_all(bytes).unwrap();
    }
    zip.finish().unwrap();
}

fn png(tag: u8) -> Vec<u8> {
    vec![0x89, b'P', b'N', b'G', tag]
}

fn bundles(dir: &Path, clean_icon: &str) {
    let meta = json!({
        "34": { "icon": "AAA.png" },
        "983": { "icon": clean_icon, "bp": clean_icon, "bpc": "BPC.png" },
        "45000": { "icon": "RE.png", "reaction": "RE.png", "bp": "RE.png" },
        "600": { "render": "x.jpg" }
    });
    for style in ["old", "new", "bonus"] {
        write_zip(
            &dir.join(format!("{style}.zip")),
            &[
                ("service_metadata.json", meta.to_string().into_bytes()),
                ("AAA.png", png(1)),
                (clean_icon, png(2)),
                ("BPC.png", png(3)),
                ("RE.png", png(4)),
            ],
        );
    }
    let overlays = json!({ "34": ["module-high", "meta-t2"], "983": [] });
    write_zip(
        &dir.join("clean.zip"),
        &[
            ("service_metadata.json", meta.to_string().into_bytes()),
            ("overlay_metadata.json", overlays.to_string().into_bytes()),
            ("AAA.png", png(1)),
            (clean_icon, png(2)),
            ("BPC.png", png(3)),
            ("RE.png", png(4)),
            ("overlay/old/meta-t2.png", png(10)),
            ("overlay/new/meta-t2.png", png(11)),
        ],
    );
    write_zip(
        &dir.join("blueprint-assets.zip"),
        &[
            ("bpo.png", png(20)),
            ("bpo_overlay.png", png(21)),
            ("bpc.png", png(22)),
            ("bpc_overlay.png", png(23)),
            ("badge-new-meta-t4.png", png(24)),
            ("badge-old-meta-early-t1.png", png(25)),
        ],
    );
}

#[test]
fn imports_blobs_badges_assets_index_and_build_marker() {
    let tmp = tempdir("import-a");
    bundles(&tmp, "BBB.png");
    let store = Store::new(tmp.join("store"));
    let report = import(&store, &tmp, 3000, 3, "2026-12-10T11:15:00Z").unwrap();
    assert_eq!(report.new_blobs, 4);
    assert_eq!(report.types["clean"], 3);

    assert_eq!(store.get("blobs/AAA.png").unwrap().unwrap(), png(1));
    assert_eq!(
        store.get("badges/old/meta-t2.png").unwrap().unwrap(),
        png(10)
    );
    assert_eq!(
        store.get("badges/new/meta-t2.png").unwrap().unwrap(),
        png(11)
    );
    assert_eq!(
        store.get("assets/bpc_overlay.png").unwrap().unwrap(),
        png(23)
    );

    // 没有物品使用的角标；客户端里没有的（这里缺 early-t2、early-t3）跳过，不影响发布
    assert_eq!(
        store.get("badges/new/meta-t4.png").unwrap().unwrap(),
        png(24)
    );
    assert_eq!(
        store.get("badges/old/meta-early-t1.png").unwrap().unwrap(),
        png(25)
    );
    assert_eq!(
        store.get("badges/old/meta-t4.png").unwrap().unwrap(),
        OLD_T4_BADGE
    );
    assert!(!store.exists("badges/old/meta-early-t2.png"));

    let shard: Shard =
        serde_json::from_slice(&store.get("index/clean/0.json").unwrap().unwrap()).unwrap();
    assert_eq!(shard["34"].i, "AAA.png");
    assert_eq!(
        shard["34"].o.as_deref(),
        Some(&["meta-t2".to_owned(), "module-high".to_owned()][..])
    );
    let shard_one: Shard =
        serde_json::from_slice(&store.get("index/old/1.json").unwrap().unwrap()).unwrap();
    assert_eq!(shard_one["983"].k.as_deref(), Some("bp"));
    assert_eq!(shard_one["983"].c.as_deref(), Some("BPC.png"));
    assert!(
        shard_one["983"].o.is_none(),
        "badges only in the clean index"
    );
    let far: Shard =
        serde_json::from_slice(&store.get("index/new/87.json").unwrap().unwrap()).unwrap();
    assert_eq!(
        far["45000"].k.as_deref(),
        Some("re"),
        "reactions are checked before blueprints"
    );

    let info: BuildInfo = serde_json::from_slice(&store.get(BUILD_KEY).unwrap().unwrap()).unwrap();
    assert_eq!(info.build, 3000);

    // 客户端版本相同，但仓库是用旧的导出清单生成的：要重新生成
    assert!(is_current(&store, 3000));
    assert!(!is_current(&store, 3001));
    let before = json!({ "build": 3000, "generatedAt": "t", "types": {} });
    store.put(BUILD_KEY, before.to_string().as_bytes()).unwrap();
    assert_eq!(stored_build(&store), Some(3000));
    assert!(!is_current(&store, 3000));
}

#[test]
fn second_import_adds_files_and_never_deletes_old_ones() {
    let tmp = tempdir("import-b");
    bundles(&tmp, "BBB.png");
    let store = Store::new(tmp.join("store"));
    import(&store, &tmp, 3000, 3, "t").unwrap();

    // 一个图标变了：新哈希，旧文件保留，索引指向新的
    bundles(&tmp, "CCC.png");
    let report = import(&store, &tmp, 3001, 3, "t").unwrap();
    assert_eq!(report.new_blobs, 1);
    assert!(store.exists("blobs/BBB.png"), "old files are kept");
    assert!(store.exists("blobs/CCC.png"));
    let shard: Shard =
        serde_json::from_slice(&store.get("index/old/1.json").unwrap().unwrap()).unwrap();
    assert_eq!(shard["983"].i, "CCC.png");
    let info: BuildInfo = serde_json::from_slice(&store.get(BUILD_KEY).unwrap().unwrap()).unwrap();
    assert_eq!(info.build, 3001);
}

#[test]
fn refuses_a_bundle_with_too_few_types_and_writes_nothing() {
    let tmp = tempdir("import-c");
    bundles(&tmp, "BBB.png");
    let store = Store::new(tmp.join("store"));
    let error = import(&store, &tmp, 3000, 20_000, "t").unwrap_err();
    assert!(error.contains("refusing to publish"), "{error}");
    assert!(!store.exists("meta/build.json"));
    assert!(!store.exists("blobs/AAA.png"));
}

#[test]
fn refuses_when_the_index_points_at_a_missing_file() {
    let tmp = tempdir("import-d");
    bundles(&tmp, "BBB.png");
    write_zip(
        &tmp.join("old.zip"),
        &[(
            "service_metadata.json",
            json!({ "34": { "icon": "NOPE.png" } })
                .to_string()
                .into_bytes(),
        )],
    );
    let store = Store::new(tmp.join("store"));
    let error = import(&store, &tmp, 3000, 1, "t").unwrap_err();
    assert!(error.contains("NOPE.png"), "{error}");
}

fn tempdir(name: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("eve-icons-test-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}
