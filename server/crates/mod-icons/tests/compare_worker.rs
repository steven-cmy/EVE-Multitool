//! 把本地出图和线上的图标服务逐像素比较。要联网和一个真实的图标仓库，所以默认不跑：
//! `ICONS_TEST_STORE=<仓库目录> ICONS_TEST_REMOTE=https://icons.itworks.cc cargo test -p eve-mod-icons --test compare_worker -- --ignored --nocapture`

use std::sync::Arc;

use axum::body::Body;
use axum::http::Request;
use eve_mod_icons::http::{routes, IconsState};
use eve_mod_icons::store::Store;
use tower::ServiceExt;

const CASES: &[&str] = &[
    "/old/34_64.png",
    "/new/587_64.png",
    "/bonus/2048_64.png",
    "/clean/2048_64.png",
    "/old/11184_128.png",
    "/clean/983_64.png",
    "/clean/983_64_bpc.png",
    "/clean/34_64_bpo.png",
    "/clean/34_64_bpc.png",
    "/clean/2048_64_bpo.png",
    "/old/2048_64_bpc.png",
    "/clean/2048_64.png?overlays=meta,module",
    "/clean/2048_64.png?overlays=meta&badges=new",
    "/clean/34_64.png?add=meta-t2,clone-omega",
    "/clean/587_64_bpo.png?add=meta-t2",
    "/clean/2048_256.png?overlays=meta,module,clone",
    "/clean/2048_128.png",
    "/clean/34_32.png",
    "/bonus/11184_256.png",
    "/clean/2048_128_bpo.png",
];

#[tokio::test]
#[ignore]
async fn matches_the_worker() {
    let store = std::env::var("ICONS_TEST_STORE").expect("ICONS_TEST_STORE");
    let remote = std::env::var("ICONS_TEST_REMOTE").expect("ICONS_TEST_REMOTE");
    let app = routes(Arc::new(IconsState::new(Store::new(store))));
    let client = reqwest::Client::builder()
        .user_agent("eve-multitool-icon-compare")
        .build()
        .unwrap();
    let mut worst = 0usize;
    for case in CASES {
        let theirs = client.get(format!("{remote}{case}")).send().await.unwrap();
        let status = theirs.status();
        let theirs = theirs.bytes().await.unwrap();
        let ours = app
            .clone()
            .oneshot(Request::get(*case).body(Body::empty()).unwrap())
            .await
            .unwrap();
        let ours_status = ours.status();
        let ours = axum::body::to_bytes(ours.into_body(), 1 << 24)
            .await
            .unwrap();
        if !status.is_success() || !ours_status.is_success() {
            println!("{case}: remote {status}, local {ours_status}");
            assert_eq!(status.as_u16(), ours_status.as_u16(), "{case}");
            continue;
        }
        let a = image::load_from_memory(&theirs).unwrap().to_rgba8();
        let b = image::load_from_memory(&ours).unwrap().to_rgba8();
        assert_eq!(a.dimensions(), b.dimensions(), "{case}");
        let mut different = 0usize;
        let mut max_delta = 0u8;
        for (x, y) in a.pixels().zip(b.pixels()) {
            let delta = (0..4).map(|c| x.0[c].abs_diff(y.0[c])).max().unwrap_or(0);
            if delta > 0 {
                different += 1;
                max_delta = max_delta.max(delta);
            }
        }
        println!(
            "{case}: {different}/{} pixels differ, max channel delta {max_delta}",
            a.pixels().len()
        );
        worst = worst.max(different);
    }
    println!("worst: {worst}");
}
