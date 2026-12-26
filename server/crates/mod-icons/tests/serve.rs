use std::io::Write;
use std::sync::Arc;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use axum::Router;
use eve_mod_icons::http::{routes, IconsState};
use eve_mod_icons::import::import;
use eve_mod_icons::store::Store;
use image::{ImageFormat, Rgba, RgbaImage};
use serde_json::json;
use tower::ServiceExt;

fn solid(size: u32, color: [u8; 4]) -> Vec<u8> {
    let mut out = std::io::Cursor::new(Vec::new());
    RgbaImage::from_pixel(size, size, Rgba(color))
        .write_to(&mut out, ImageFormat::Png)
        .unwrap();
    out.into_inner()
}

fn jpeg(size: u32, color: [u8; 3]) -> Vec<u8> {
    let mut out = std::io::Cursor::new(Vec::new());
    image::RgbImage::from_pixel(size, size, image::Rgb(color))
        .write_to(&mut out, ImageFormat::Jpeg)
        .unwrap();
    out.into_inner()
}

/// 左半透明、右半红的 64x64 图标
fn half_icon() -> Vec<u8> {
    let mut image = RgbaImage::new(64, 64);
    for y in 0..64 {
        for x in 32..64 {
            image.put_pixel(x, y, Rgba([200, 0, 0, 255]));
        }
    }
    let mut out = std::io::Cursor::new(Vec::new());
    image.write_to(&mut out, ImageFormat::Png).unwrap();
    out.into_inner()
}

fn write_zip(path: &std::path::Path, files: &[(&str, Vec<u8>)]) {
    let mut zip = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
    for (name, bytes) in files {
        zip.start_file(*name, zip::write::SimpleFileOptions::default())
            .unwrap();
        zip.write_all(bytes).unwrap();
    }
    zip.finish().unwrap();
}

fn setup(name: &str) -> Router {
    let dir = std::env::temp_dir().join(format!("eve-icons-serve-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let meta = json!({
        "34": { "icon": "ICON.png" },
        "983": { "icon": "BP.png", "bp": "BP.png", "bpc": "BPC.png" },
        "587": { "icon": "ICON.png" },
    })
    .to_string()
    .into_bytes();
    let files = |extra: Vec<(&'static str, Vec<u8>)>| {
        let mut all = vec![
            ("service_metadata.json", meta.clone()),
            ("ICON.png", half_icon()),
            ("BP.png", solid(64, [0, 0, 200, 255])),
            ("BPC.png", solid(64, [0, 200, 200, 255])),
        ];
        all.extend(extra);
        all
    };
    for style in ["old", "new", "bonus"] {
        write_zip(&dir.join(format!("{style}.zip")), &files(vec![]));
    }
    write_zip(
        &dir.join("clean.zip"),
        &files(vec![
            (
                "overlay_metadata.json",
                json!({ "34": ["meta-t2", "module-high"] })
                    .to_string()
                    .into_bytes(),
            ),
            ("overlay/old/meta-t2.png", solid(16, [0, 255, 0, 255])),
            ("overlay/old/module-high.png", solid(16, [255, 255, 0, 255])),
            ("overlay/old/clone-omega.png", solid(16, [255, 0, 255, 255])),
            ("overlay/new/meta-t2.png", solid(16, [0, 100, 0, 255])),
            (
                "large_metadata.json",
                json!({ "587": { "128": "MID.png", "512": "BIG.jpg" } })
                    .to_string()
                    .into_bytes(),
            ),
            ("MID.png", solid(128, [0, 0, 250, 255])),
            ("BIG.jpg", jpeg(512, [250, 0, 0])),
        ]),
    );
    write_zip(
        &dir.join("blueprint-assets.zip"),
        &[
            ("bpo.png", solid(64, [10, 20, 30, 255])),
            ("bpo_overlay.png", solid(64, [0, 0, 0, 0])),
            ("bpc.png", solid(64, [40, 50, 60, 255])),
            ("bpc_overlay.png", solid(64, [0, 0, 0, 0])),
            ("badge-new-meta-t4.png", solid(16, [120, 0, 0, 255])),
            ("badge-old-meta-early-t1.png", solid(16, [1, 2, 3, 255])),
        ],
    );
    let store = Store::new(dir.join("store"));
    import(&store, &dir, 4242, 1, "t").unwrap();
    // 和真实挂载一样放在 /v1/icons 下，顺便验证嵌套后路径解析正确
    Router::new().nest("/v1/icons", routes(Arc::new(IconsState::new(store))))
}

async fn get_full(app: &Router, uri: &str) -> (StatusCode, axum::http::HeaderMap, Vec<u8>) {
    let response = app
        .clone()
        .oneshot(Request::get(uri).body(Body::empty()).unwrap())
        .await
        .unwrap();
    let (parts, body) = response.into_parts();
    let bytes = axum::body::to_bytes(body, 1 << 24).await.unwrap();
    (parts.status, parts.headers, bytes.to_vec())
}

async fn get(app: &Router, uri: &str) -> (StatusCode, Vec<u8>) {
    let response = app
        .clone()
        .oneshot(Request::get(uri).body(Body::empty()).unwrap())
        .await
        .unwrap();
    let status = response.status();
    let bytes = axum::body::to_bytes(response.into_body(), 1 << 24)
        .await
        .unwrap();
    (status, bytes.to_vec())
}

fn pixel(png: &[u8], x: u32, y: u32) -> [u8; 4] {
    image::load_from_memory(png)
        .unwrap()
        .to_rgba8()
        .get_pixel(x, y)
        .0
}

fn size(png: &[u8]) -> (u32, u32) {
    let image = image::load_from_memory(png).unwrap();
    (image.width(), image.height())
}

#[tokio::test]
async fn large_sizes_use_the_native_artwork() {
    let app = setup("large");
    // 64 及以下仍用图标本身
    let (_, small) = get(&app, "/v1/icons/clean/587_64.png").await;
    assert_eq!(pixel(&small, 40, 40), [200, 0, 0, 255]);
    let (_, mid) = get(&app, "/v1/icons/clean/587_128.png").await;
    assert_eq!(size(&mid), (128, 128));
    assert_eq!(pixel(&mid, 80, 80), [0, 0, 250, 255]);
    for wanted in [256, 512, 1024] {
        let (status, big) = get(&app, &format!("/v1/icons/587_{wanted}.png")).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(size(&big), (wanted, wanted));
        let [r, _, b, _] = pixel(&big, wanted / 2, wanted / 2);
        assert!(r > 240 && b < 10, "{wanted}");
    }
    // 角标按比例放大：16x16 在 128 像素上是 32x32
    let (_, badged) = get(&app, "/v1/icons/clean/587_128.png?add=meta-t2").await;
    assert_eq!(pixel(&badged, 30, 30), [0, 255, 0, 255]);
    assert_eq!(pixel(&badged, 33, 33), [0, 0, 250, 255]);
    let (_, composed) = get(&app, "/v1/icons/compose/128.png?icon=587").await;
    assert_eq!(pixel(&composed, 80, 80), [0, 0, 250, 255]);
    // 蓝图外观仍按 64 像素画
    let (_, blueprint) = get(&app, "/v1/icons/clean/587_128_bpc.png").await;
    assert_ne!(pixel(&blueprint, 80, 80), [0, 0, 250, 255]);
}

#[tokio::test]
async fn serves_icons_in_each_size_with_style_badges() {
    let app = setup("a");
    // 预设风格的现成图标原样返回（生成器已经把角标画进去了）
    let (status, png) = get(&app, "/v1/icons/34_64.png").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(size(&png), (64, 64));
    assert_eq!(pixel(&png, 3, 3), [0, 0, 0, 0]);
    // 用蓝图外观合成时才按风格补画角标：old 风格只画 meta（左上角）
    let (_, drawn) = get(&app, "/v1/icons/old/34_64_bpo.png").await;
    assert_eq!(
        pixel(&drawn, 3, 3),
        [0, 255, 0, 255],
        "meta badge at the top left"
    );
    assert_eq!(
        pixel(&drawn, 60, 60),
        [200, 0, 0, 255],
        "module badge is not part of the old style"
    );
    assert_eq!(size(&get(&app, "/v1/icons/34_128.png").await.1), (128, 128));
    assert_eq!(size(&get(&app, "/v1/icons/34_32.png").await.1), (32, 32));
    // 老 Worker 没开的大尺寸：普通图标、带角标的合成图、蓝图外观都能出
    for edge in [512, 1024] {
        let (status, big) = get(&app, &format!("/v1/icons/34_{edge}.png")).await;
        assert_eq!(status, StatusCode::OK, "{edge}");
        assert_eq!(size(&big), (edge, edge));
        let (_, drawn) = get(
            &app,
            &format!("/v1/icons/clean/34_{edge}_bpo.png?add=meta-t2"),
        )
        .await;
        assert_eq!(size(&drawn), (edge, edge));
    }
    assert_eq!(
        get(&app, "/v1/icons/34_2048.png").await.0,
        StatusCode::BAD_REQUEST
    );
    // clean 风格：不画角标
    let (_, clean) = get(&app, "/v1/icons/clean/34_64.png").await;
    assert_eq!(pixel(&clean, 3, 3), [0, 0, 0, 0]);
}

#[tokio::test]
async fn custom_badges_blueprints_and_errors() {
    let app = setup("b");
    // overlays=module：画类型自带的 module-high 在右下角
    let (_, custom) = get(&app, "/v1/icons/clean/34_64.png?overlays=module").await;
    assert_eq!(pixel(&custom, 60, 60), [255, 255, 0, 255]);
    assert_eq!(pixel(&custom, 3, 3), [0, 0, 0, 0]);
    // add：无论类型有没有，画在右上角（clone 家族）
    let (_, added) = get(&app, "/v1/icons/clean/34_64.png?add=clone-omega").await;
    assert_eq!(pixel(&added, 60, 3), [255, 0, 255, 255]);
    // 不存在的角标
    assert_eq!(
        get(&app, "/v1/icons/clean/34_64.png?add=clone-alpha")
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
    // 合成蓝图外观：背景在图标透明的地方露出来，右半边是图标
    let (status, bpo) = get(&app, "/v1/icons/clean/34_64_bpo.png").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(pixel(&bpo, 5, 40), [10, 20, 30, 255]);
    assert_eq!(pixel(&bpo, 50, 40), [200, 0, 0, 255]);
    // 本身就是蓝图的类型：bpo 直接用原图，bpc 用副本图标
    assert_eq!(
        pixel(&get(&app, "/v1/icons/clean/983_64_bpo.png").await.1, 5, 5),
        [0, 0, 200, 255]
    );
    assert_eq!(
        pixel(&get(&app, "/v1/icons/clean/983_64_bpc.png").await.1, 5, 5),
        [0, 200, 200, 255]
    );
    // 非蓝图类型的副本是合成的
    assert_eq!(
        pixel(&get(&app, "/v1/icons/clean/34_64_bpc.png").await.1, 5, 40),
        [40, 50, 60, 255]
    );

    assert_eq!(
        get(&app, "/v1/icons/999_64.png").await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        get(&app, "/v1/icons/34_65.png").await.0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        get(&app, "/v1/icons/old/34_64.png?overlays=meta").await.0,
        StatusCode::BAD_REQUEST
    );
}

#[tokio::test]
async fn composes_free_layer_combinations() {
    let app = setup("compose");
    // 只有图标：和 clean 风格逐字节相同（64 像素以外的尺寸都重新编码）
    let (status, icon) = get(&app, "/v1/icons/compose/128.png?icon=34").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(icon, get(&app, "/v1/icons/clean/34_128.png").await.1);
    // 背景加叠加层加角标：和蓝图外观的现有链接相同
    let (_, full) = get(
        &app,
        "/v1/icons/compose/64.png?icon=34&background=bpc&overlay=bpc&badges=old:meta-t2",
    )
    .await;
    assert_eq!(
        full,
        get(&app, "/v1/icons/clean/34_64_bpc.png?add=meta-t2")
            .await
            .1
    );
    // 没有图标、两套角标混用：背景露出来，角标在各自的角上
    let (_, mixed) = get(
        &app,
        "/v1/icons/compose/64.png?background=bpo&badges=new:meta-t2,old:clone-omega",
    )
    .await;
    assert_eq!(pixel(&mixed, 30, 30), [10, 20, 30, 255]);
    assert_eq!(pixel(&mixed, 3, 3), [0, 100, 0, 255]);
    assert_eq!(pixel(&mixed, 60, 3), [255, 0, 255, 255]);
    // 只有角标：其余透明
    let (_, badge) = get(&app, "/v1/icons/compose/64.png?badges=old:module-high").await;
    assert_eq!(pixel(&badge, 60, 60), [255, 255, 0, 255]);
    assert_eq!(pixel(&badge, 3, 3), [0, 0, 0, 0]);

    for (uri, expected) in [
        ("64.png", StatusCode::BAD_REQUEST),
        ("65.png?icon=34", StatusCode::BAD_REQUEST),
        ("64.png?icon=34&background=xl", StatusCode::BAD_REQUEST),
        ("64.png?icon=999", StatusCode::NOT_FOUND),
        ("64.png?badges=new:clone-omega", StatusCode::NOT_FOUND),
    ] {
        let (status, _) = get(&app, &format!("/v1/icons/compose/{uri}")).await;
        assert_eq!(status, expected, "{uri}");
    }
}

#[tokio::test]
async fn serves_single_badges() {
    let app = setup("badge");
    let (status, png) = get(&app, "/v1/icons/badges/old/meta-t2.png").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(size(&png), (16, 16));
    assert_eq!(pixel(&png, 3, 3), [0, 255, 0, 255]);
    let (_, new) = get(&app, "/v1/icons/badges/new/meta-t2.png").await;
    assert_eq!(pixel(&new, 3, 3), [0, 100, 0, 255]);
    // 目录里有但这次构建没带的角标、目录里没有的名字、不存在的样式
    assert_eq!(
        get(&app, "/v1/icons/badges/old/meta-t3.png").await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        get(&app, "/v1/icons/badges/old/meta-nope.png").await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        get(&app, "/v1/icons/badges/clean/meta-t2.png").await.0,
        StatusCode::NOT_FOUND
    );
}

/// 没有物品使用的角标也能单独取图、单独画，并列在角标目录和接口说明里。
#[tokio::test]
async fn serves_badges_that_no_item_uses() {
    let app = setup("unused-badge");
    for (path, color) in [
        ("new/meta-t4", [120, 0, 0, 255]),
        ("old/meta-early-t1", [1, 2, 3, 255]),
    ] {
        let (status, png) = get(&app, &format!("/v1/icons/badges/{path}.png")).await;
        assert_eq!(status, StatusCode::OK, "{path}");
        assert_eq!(size(&png), (16, 16));
        assert_eq!(pixel(&png, 3, 3), color);
        let badge = path.replace('/', ":");
        let (status, png) = get(&app, &format!("/v1/icons/compose/64.png?badges={badge}")).await;
        assert_eq!(status, StatusCode::OK, "{badge}");
        assert_eq!(pixel(&png, 3, 3), color);
    }
    let (status, png) = get(&app, "/v1/icons/badges/old/meta-t4.png").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(size(&png), (16, 16));

    let list: serde_json::Value =
        serde_json::from_slice(&get(&app, "/v1/icons/badges.json").await.1).unwrap();
    let doc: serde_json::Value = serde_json::from_slice(&get(&app, "/v1/icons").await.1).unwrap();
    for name in ["meta-t4", "meta-early-t1", "meta-early-t2", "meta-early-t3"] {
        assert!(list["badges"][name].is_string(), "{name}");
        assert!(doc["x-badges"][name].is_string(), "{name}");
    }
}

#[tokio::test]
async fn info_routes() {
    let app = setup("c");
    let (status, build) = get(&app, "/v1/icons/build.json").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&build).unwrap()["build"],
        4242
    );
    let (_, kind) = get(&app, "/v1/icons/types/983.json").await;
    let kind: serde_json::Value = serde_json::from_slice(&kind).unwrap();
    assert_eq!(kind["kind"], "bp");
    assert_eq!(kind["blueprintCopy"], true);
    let (_, ty) = get(&app, "/v1/icons/types/34.json").await;
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&ty).unwrap()["badges"],
        json!(["meta-t2", "module-high"])
    );
    assert_eq!(get(&app, "/v1/icons/badges.json").await.0, StatusCode::OK);
    assert_eq!(get(&app, "/v1/icons").await.0, StatusCode::OK);
}

#[tokio::test]
async fn root_returns_the_openapi_spec_with_usage_and_license() {
    let app = setup("spec");
    for uri in ["/v1/icons", "/v1/icons/openapi.json"] {
        let (status, headers, body) = get_full(&app, uri).await;
        assert_eq!(status, StatusCode::OK, "{uri}");
        assert_eq!(headers["content-type"], "application/json");
        let doc: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(doc["openapi"], "3.0.3");
        assert!(doc["paths"]["/badges/{set}/{name}.png"].is_object());
        assert!(doc["paths"]["/{style}/{typeId}_{size}.png"].is_object());
        assert!(doc["paths"]["/compose/{size}.png"].is_object());
        assert!(doc["info"]["description"]
            .as_str()
            .unwrap()
            .contains("CCP hf"));
        assert_eq!(doc["x-badges"]["clone-omega"], "Omega clone");
    }
    // 没有反向代理头、Host 不是本机时按 https 写；挂在 /v1/icons 下所以带前缀
    let response = app
        .clone()
        .oneshot(
            Request::get("/v1/icons")
                .header("host", "api.example.com")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let bytes = axum::body::to_bytes(response.into_body(), 1 << 20)
        .await
        .unwrap();
    let doc: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(doc["servers"][0]["url"], "https://api.example.com/v1/icons");
}

#[tokio::test]
async fn public_headers_cors_long_cache_and_short_cached_404() {
    let app = setup("headers");
    let (_, first, _) = get_full(&app, "/v1/icons/34_64.png").await;
    assert_eq!(first["access-control-allow-origin"], "*");
    assert_eq!(
        first["cache-control"],
        "public, max-age=86400, stale-while-revalidate=2592000"
    );
    assert_eq!(first["content-type"], "image/png");
    let etag = first["etag"].clone();
    // 第二次走内存里渲染好的缓存，响应头保持一致（含 ETag）
    let (_, second, _) = get_full(&app, "/v1/icons/34_64.png").await;
    assert_eq!(second["etag"], etag);
    assert_eq!(second["cache-control"], first["cache-control"]);
    // 合成出来的图和单个角标也一样长缓存
    let (_, badge, _) = get_full(&app, "/v1/icons/badges/old/meta-t2.png").await;
    assert_eq!(
        badge["cache-control"],
        "public, max-age=86400, stale-while-revalidate=2592000"
    );
    assert_eq!(badge["access-control-allow-origin"], "*");
    // 找不到的短缓存，错误也带 CORS
    let (status, missing, _) = get_full(&app, "/v1/icons/999_64.png").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(missing["cache-control"], "public, max-age=300");
    assert_eq!(missing["access-control-allow-origin"], "*");
    let (status, bad, _) = get_full(&app, "/v1/icons/34_65.png").await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(bad.get("cache-control").is_none());
    assert_eq!(bad["access-control-allow-origin"], "*");
}
