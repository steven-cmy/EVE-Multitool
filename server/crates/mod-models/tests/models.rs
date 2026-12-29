use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::{
    body::Body,
    extract::{Path, State},
    http::{header, HeaderMap, Request, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use eve_core::{Config, Ctx, Module};
use eve_mod_models::{files::FileStore, upstream::Blob, ModelsModule};
use serde_json::{json, Value};
use tower::ServiceExt;

const HASH: &str = "00112233445566778899aabbccddeeff";

fn name(folder: &str) -> String {
    format!("{folder}/{folder}11223344556677_{HASH}")
}

struct Fake {
    build: Mutex<u32>,
    downloads: AtomicU32,
}

async fn info(State(fake): State<Arc<Fake>>) -> Json<Value> {
    Json(json!({ "build": fake.build.lock().unwrap().to_string() }))
}

/// 客户端清单，以及它指向的资源清单（用版本号区分）
async fn manifest(Path(file): Path<String>) -> String {
    let build = file
        .trim_start_matches("eveonline_")
        .trim_end_matches(".txt");
    format!("app:/other.txt,x\napp:/resfileindex.txt,{build}/{build}11223344556677_{HASH},x,1,1\n")
}

/// 11 版有 0a，12 版的 a.gr2 换成了 0b
async fn index(Path((build, _)): Path<(String, String)>) -> String {
    let first = name(if build == "11" { "0a" } else { "0b" });
    format!(
        "res:/dx9/model/ship/a.gr2,{first},x,100,4\n\
         res:/dx9/model/ship/plain.dds,{},x,5,5\n\
         res:/dx9/model/ship/gone.dds,{},x,5,5\n\
         res:/dx9/model/ship/big.dds,{},x,5,5\n\
         res:/audio/a.black,{},x,5,5\n",
        name("0c"),
        name("0d"),
        name("0f"),
        name("0e"),
    )
}

/// 4096×4 的 DXT1，三级：8192、4096（2048×2）、2048（1024×1）字节
fn texture() -> Vec<u8> {
    let mut body = vec![0; 128 + 8192 + 4096 + 2048];
    body[..4].copy_from_slice(b"DDS ");
    body[12] = 4;
    body[16..20].copy_from_slice(&4096u32.to_le_bytes());
    body[28] = 3;
    body[84..88].copy_from_slice(b"DXT1");
    body
}

async fn resource(
    State(fake): State<Arc<Fake>>,
    Path((folder, _)): Path<(String, String)>,
    headers: HeaderMap,
) -> Response {
    assert!(headers.get("priority").is_none());
    fake.downloads.fetch_add(1, Ordering::SeqCst);
    // 留出时间让并发的请求撞上
    tokio::time::sleep(Duration::from_millis(50)).await;
    match folder.as_str() {
        "0c" => "plain".into_response(),
        "0f" => texture().into_response(),
        "0d" => StatusCode::NOT_FOUND.into_response(),
        _ => (
            [(header::CONTENT_ENCODING, "gzip")],
            format!("gz{folder}").into_bytes(),
        )
            .into_response(),
    }
}

async fn serve(app: Router) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    base
}

struct Setup {
    fake: Arc<Fake>,
    config: Config,
}

impl Drop for Setup {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.config.data_dir);
    }
}

fn temp_dir(test: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("eve-models-{test}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    dir
}

async fn setup(test: &str) -> Setup {
    let fake = Arc::new(Fake {
        build: Mutex::new(11),
        downloads: AtomicU32::new(0),
    });
    let binaries = Router::new()
        .route("/info.json", get(info))
        .route("/{file}", get(manifest))
        .route("/{folder}/{name}", get(index))
        .with_state(Arc::clone(&fake));
    let resources = Router::new()
        .route("/{folder}/{name}", get(resource))
        .with_state(Arc::clone(&fake));
    let binaries = serve(binaries).await;
    let config = Config {
        data_dir: temp_dir(test).to_string_lossy().into_owned(),
        icons_client_info_url: format!("{binaries}/info.json"),
        client_binaries_base: binaries,
        client_resources_base: serve(resources).await,
        ..Config::default()
    };
    Setup { fake, config }
}

fn app(module: &ModelsModule, config: &Config) -> Router {
    module.routes(&Ctx {
        config: config.clone(),
        started_at: std::time::Instant::now(),
        build: "t".to_owned(),
        version: "0".to_owned(),
        mounted: Vec::new(),
    })
}

async fn ask(app: &Router, path: &str) -> (StatusCode, HeaderMap, Vec<u8>) {
    let request = Request::builder().uri(path).body(Body::empty()).unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    let (parts, body) = response.into_parts();
    let body = axum::body::to_bytes(body, usize::MAX).await.unwrap();
    (parts.status, parts.headers, body.to_vec())
}

fn file(folder: &str) -> String {
    format!("/files/{}.bin", name(folder))
}

#[tokio::test]
async fn lists_folders_and_forwards_the_original_bytes() {
    let setup = setup("forward").await;
    let module = ModelsModule::new(&setup.config);
    let app = app(&module, &setup.config);

    let (status, headers, body) = ask(&app, "/folder?path=res:/DX9/Model/Ship").await;
    assert_eq!(status, 200);
    assert!(headers.contains_key(header::ETAG));
    let folder: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(folder["a.gr2"], json!([name("0a"), 4]));
    let (status, _, body) = ask(&app, "/folder?path=res:/audio").await;
    assert_eq!((status.as_u16(), body.as_slice()), (200, &b"{}"[..]));

    let (status, headers, body) = ask(&app, &file("0a")).await;
    assert_eq!((status.as_u16(), body.as_slice()), (200, &b"gz0a"[..]));
    assert_eq!(headers[header::CONTENT_ENCODING], "gzip");
    assert!(headers[header::CACHE_CONTROL]
        .to_str()
        .unwrap()
        .contains("immutable"));
    let (_, headers, body) = ask(&app, &file("0c")).await;
    assert_eq!(body, b"plain");
    assert!(!headers.contains_key(header::CONTENT_ENCODING));
}

#[tokio::test]
async fn downloads_a_file_once_and_keeps_it_across_restarts() {
    let setup = setup("once").await;
    let module = ModelsModule::new(&setup.config);
    let routes = app(&module, &setup.config);
    let path = file("0a");
    let (a, b, c) = tokio::join!(
        ask(&routes, &path),
        ask(&routes, &path),
        ask(&routes, &path)
    );
    for (status, _, body) in [a, b, c] {
        assert_eq!((status.as_u16(), body.as_slice()), (200, &b"gz0a"[..]));
    }
    assert_eq!(setup.fake.downloads.load(Ordering::SeqCst), 1);

    let again = ModelsModule::new(&setup.config);
    // 清单也存在本机，重启后马上能用
    assert_eq!(again.service().current().unwrap().build, "11");
    let (_, headers, _) = ask(&app(&again, &setup.config), &path).await;
    assert_eq!(headers[header::CONTENT_ENCODING], "gzip");
    assert_eq!(setup.fake.downloads.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn sends_smaller_textures_when_asked() {
    let setup = setup("small").await;
    let module = ModelsModule::new(&setup.config);
    let app = app(&module, &setup.config);
    let path = file("0f");
    let (_, headers, whole) = ask(&app, &path).await;
    assert_eq!(whole, texture());
    assert!(!headers.contains_key(header::CONTENT_ENCODING));
    let (status, headers, small) = ask(&app, &format!("{path}?max=2048")).await;
    assert_eq!(status, 200);
    assert_eq!(headers[header::CONTENT_ENCODING], "gzip");
    assert!(small.len() < whole.len());
    let kept = module.service().status()["files"].clone();
    // 缩好的存着；别的大小和不是贴图的照原样
    assert_eq!(ask(&app, &format!("{path}?max=2048")).await.2, small);
    assert_eq!(ask(&app, &format!("{path}?max=77")).await.2, whole);
    assert_eq!(
        ask(&app, &format!("{}?max=1024", file("0c"))).await.2,
        b"plain"
    );
    assert_eq!(kept, json!(2));
    assert_eq!(setup.fake.downloads.load(Ordering::SeqCst), 2);
    assert_eq!(ask(&app, &format!("{}?max=1024", file("0e"))).await.0, 404);
}

#[tokio::test]
async fn refuses_what_is_not_listed() {
    let setup = setup("refuse").await;
    let module = ModelsModule::new(&setup.config);
    let app = app(&module, &setup.config);
    for path in [
        file("0e"),
        file("1f"),
        format!("/files/{}", name("0a")),
        "/files/..%2f..%2f/x.bin".to_owned(),
    ] {
        let (status, headers, _) = ask(&app, &path).await;
        assert_eq!(status, 404, "{path}");
        assert_eq!(headers[header::CACHE_CONTROL], "no-store");
    }
    assert_eq!(setup.fake.downloads.load(Ordering::SeqCst), 0);
    // CCP 那边没有的：502，短时间内不再去要
    assert_eq!(ask(&app, &file("0d")).await.0, 502);
    assert_eq!(ask(&app, &file("0d")).await.0, 502);
    assert_eq!(setup.fake.downloads.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn a_game_update_switches_the_list_and_still_serves_the_old_files() {
    let setup = setup("update").await;
    let module = ModelsModule::new(&setup.config);
    let folder = |wanted: &str| {
        std::fs::read_dir(PathBuf::from(&setup.config.data_dir).join("models"))
            .unwrap()
            .flatten()
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .filter(|name| name.starts_with(wanted))
            .collect::<Vec<_>>()
    };
    let root = PathBuf::from(&setup.config.data_dir).join("models");
    // 上一版程序存下的清单缺新目录，不接着用
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("index-11.txt"), "").unwrap();
    module.service().refresh().await.unwrap();
    assert_eq!(folder("index-").len(), 1);
    assert_eq!(folder("index-v2-").len(), 1);
    *setup.fake.build.lock().unwrap() = 12;
    module.service().refresh().await.unwrap();
    let app = app(&module, &setup.config);
    let (_, _, body) = ask(&app, "/folder?path=res:/dx9/model/ship").await;
    let folder: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(folder["a.gr2"][0], json!(name("0b")));
    assert_eq!(ask(&app, &file("0b")).await.0, 200);
    assert_eq!(ask(&app, &file("0a")).await.0, 200);
}

#[test]
fn drops_the_least_recently_used_files_over_the_limit() {
    let root = temp_dir("lru");
    let store = FileStore::open(root.clone(), 100);
    let blob = |size: usize| Blob {
        body: vec![0; size],
        gzip: true,
    };
    for key in ["aa/1", "aa/2", "aa/3"] {
        store.put(key, &blob(30)).unwrap();
        std::thread::sleep(Duration::from_millis(20));
    }
    assert!(store.get("aa/1").is_some());
    std::thread::sleep(Duration::from_millis(20));
    store.put("aa/4", &blob(30)).unwrap();
    assert!(store.get("aa/2").is_none(), "the oldest one goes first");
    assert!(store.get("aa/1").is_some() && store.get("aa/3").is_some());
    assert_eq!(store.totals(), (3, 90));
    assert_eq!(FileStore::open(root.clone(), 100).totals(), (3, 90));
    let _ = std::fs::remove_dir_all(root);
}
