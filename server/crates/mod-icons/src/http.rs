//! 图标接口：挂在 `/v1/icons/`，路径和原图标服务一致（见 `route`）。

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{header, HeaderValue, Method, StatusCode};
use axum::response::Response;
use axum::Router;

use crate::compose::{self, Badge, BlueprintLayers};
use crate::layout::{
    asset_key, badge_key, blob_key, shard_key, Shard, TypeEntry, BADGE_CATALOG, BASE_STYLE,
    BUILD_KEY, NATIVE_SIZE,
};
use crate::route::{self, ComposeRequest, IconRequest, Route};
use crate::store::Store;

/// 类型信息、角标目录：随游戏版本变，缓存一天。
const CACHE_CONTROL: &str = "public, max-age=86400, stale-while-revalidate=604800";
/// 找不到的图短缓存，避免同一个不存在的地址反复打到源站，又不会在新物品上线后挂太久。
const NOT_FOUND_CACHE: &str = "public, max-age=300";
/// 内存里最多留这么多张渲染好的图，满了清空重来。
const RENDERED_LIMIT: usize = 4096;
/// 自由组合同时最多画几张；多出来的排队，不挤占普通图标。
const COMPOSE_SLOTS: usize = 4;

/// 渲染好的图和它的 ETag。
type RenderedImage = (Vec<u8>, Option<String>);

pub struct IconsState {
    pub store: Store,
    shards: Mutex<HashMap<String, Option<Arc<Shard>>>>,
    rendered: Mutex<HashMap<String, Arc<RenderedImage>>>,
    compose_slots: tokio::sync::Semaphore,
}

impl IconsState {
    pub fn new(store: Store) -> Self {
        Self {
            store,
            shards: Mutex::new(HashMap::new()),
            rendered: Mutex::new(HashMap::new()),
            compose_slots: tokio::sync::Semaphore::new(COMPOSE_SLOTS),
        }
    }

    /// 导入新版本之后清掉索引和渲染缓存。
    pub fn clear(&self) {
        self.shards
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clear();
        self.rendered
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clear();
    }

    fn entry(&self, style: &str, type_id: u32) -> Option<TypeEntry> {
        let key = shard_key(style, type_id);
        let cached = self
            .shards
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(&key)
            .cloned();
        let shard = match cached {
            Some(shard) => shard,
            None => {
                let loaded = self
                    .store
                    .get(&key)
                    .ok()
                    .flatten()
                    .and_then(|bytes| serde_json::from_slice::<Shard>(&bytes).ok())
                    .map(Arc::new);
                self.shards
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .insert(key, loaded.clone());
                loaded
            }
        };
        shard?.get(&type_id.to_string()).cloned()
    }
}

enum Plan {
    Stored(String),
    Synth,
    None,
}

/// 图像从哪来：`Stored` 是现成的文件，`Synth` 用普通图标画出来。
fn plan(entry: &TypeEntry, variant: &str) -> Plan {
    match variant {
        "bpo" => match entry.k.as_deref() {
            Some("bp" | "re") => Plan::Stored(entry.i.clone()),
            Some(_) => Plan::None,
            None => Plan::Synth,
        },
        "bpc" => match entry.k.as_deref() {
            Some("bp") => entry.c.clone().map_or(Plan::None, Plan::Stored),
            Some(_) => Plan::None,
            None => Plan::Synth,
        },
        _ => Plan::Stored(entry.i.clone()),
    }
}

type Rendered = Result<(Vec<u8>, Option<String>), (u16, String)>;

fn render(state: &IconsState, request: &IconRequest) -> Rendered {
    let store = &state.store;
    let custom = request.is_custom();
    let bytes = |key: String| store.get(&key).ok().flatten();
    let not_found = |message: &str| Err((404, message.to_owned()));

    let Some(entry) = state.entry(&request.style, request.type_id) else {
        return not_found("No icon for this type");
    };
    let chosen = plan(&entry, &request.variant);
    if matches!(chosen, Plan::None) {
        return not_found("No such variant for this type");
    }

    // 普通物品（不带蓝图、反应、遗物背景）有原生大图时，大尺寸用大图画
    let large = (request.variant == "icon" && entry.k.is_none())
        .then(|| state.entry(BASE_STYLE, request.type_id))
        .flatten()
        .and_then(|clean| bytes(blob_key(clean.large(request.size)?)));

    if let (Plan::Stored(file), false, None) = (&chosen, custom, &large) {
        let Some(png) = bytes(blob_key(file)) else {
            return not_found("No icon for this type");
        };
        let png = compose::resize_icon(&png, request.size).map_err(|error| (500, error))?;
        let etag = (request.size == NATIVE_SIZE).then(|| file.clone());
        return Ok((png, etag));
    }

    // 其余的都用普通图标画。
    let clean = if request.style == BASE_STYLE {
        Some(entry.clone())
    } else {
        state.entry(BASE_STYLE, request.type_id)
    };
    let Some(clean) = clean else {
        return not_found("No icon for this type");
    };
    let base_file = if matches!(chosen, Plan::Stored(_)) && request.variant == "bpc" {
        clean.c.clone()
    } else {
        Some(clean.i.clone())
    };
    let Some(base) = base_file.and_then(|file| bytes(blob_key(&file))) else {
        return not_found("No icon for this type");
    };

    // 画哪些角标、用哪套角标图
    let recipe: Option<(&str, &[&str])> = match request.style.as_str() {
        "old" => Some(("old", &["meta"])),
        "new" => Some(("new", &["meta"])),
        "bonus" => Some(("new", &["meta", "module", "clone"])),
        _ => None,
    };
    let own_badges = clean.o.clone().unwrap_or_default();
    let (set, own) = if custom {
        (
            request.badge_set.as_str(),
            compose::select_badges(&own_badges, &request.families, &request.badges),
        )
    } else if let Some((set, families)) = recipe {
        let families: Vec<String> = families.iter().map(|f| (*f).to_owned()).collect();
        (set, compose::select_badges(&own_badges, &families, &[]))
    } else {
        (request.badge_set.as_str(), Vec::new())
    };
    let mut names = own.clone();
    names.extend(
        request
            .add
            .iter()
            .filter(|name| !own.contains(name))
            .cloned(),
    );
    let mut found: HashMap<String, Vec<u8>> = HashMap::new();
    for name in &names {
        if let Some(png) = bytes(badge_key(set, name)) {
            found.insert(name.clone(), png);
        }
    }
    if let Some(unknown) = request.add.iter().find(|name| !found.contains_key(*name)) {
        let available: Vec<&str> = BADGE_CATALOG.iter().map(|(name, _)| *name).collect();
        return Err((
            400,
            format!(
                "Unknown badge \"{unknown}\". Available: {}",
                available.join(", ")
            ),
        ));
    }
    let badges: Vec<Badge> = names
        .iter()
        .filter_map(|name| {
            found.get(name).map(|png| Badge {
                name: name.clone(),
                png: png.clone(),
            })
        })
        .collect();

    if let Some(large) = large {
        return compose::compose_large(&large, &badges, request.size)
            .map(|png| (png, None))
            .map_err(|error| (500, error));
    }
    if matches!(chosen, Plan::Stored(_)) || request.variant == "icon" {
        return compose::compose_icon(&base, &badges, request.size)
            .map(|png| (png, None))
            .map_err(|error| (500, error));
    }
    let kind = request.variant.as_str();
    let (Some(background), Some(overlay)) = (
        bytes(asset_key(kind)),
        bytes(asset_key(&format!("{kind}_overlay"))),
    ) else {
        return Err((503, "Blueprint artwork is not available".to_owned()));
    };
    compose::compose_blueprint(
        &base,
        &BlueprintLayers {
            background,
            overlay,
        },
        &badges,
        request.size,
    )
    .map(|png| (png, None))
    .map_err(|error| (500, error))
}

fn render_compose(state: &IconsState, request: &ComposeRequest) -> Result<Vec<u8>, (u16, String)> {
    let bytes = |key: String| state.store.get(&key).ok().flatten();
    let icon = match request.icon {
        None => None,
        Some(id) => Some(
            state
                .entry(BASE_STYLE, id)
                .and_then(|entry| bytes(blob_key(&entry.i)))
                .ok_or((404, "No icon for this type".to_owned()))?,
        ),
    };
    let layer = |name: Option<String>| match name {
        None => Ok(None),
        Some(name) => bytes(asset_key(&name))
            .map(Some)
            .ok_or((503, "Blueprint artwork is not available".to_owned())),
    };
    let background = layer(request.background.clone())?;
    let overlay = layer(
        request
            .overlay
            .as_ref()
            .map(|kind| format!("{kind}_overlay")),
    )?;
    let mut badges = Vec::new();
    for (set, name) in &request.badges {
        let png = bytes(badge_key(set, name))
            .ok_or_else(|| (404, format!("No {set} badge \"{name}\" in this build")))?;
        badges.push(Badge {
            name: name.clone(),
            png,
        });
    }
    // 只有图标和角标时，大尺寸同样用原生大图
    if background.is_none() && overlay.is_none() {
        let large = request
            .icon
            .and_then(|id| state.entry(BASE_STYLE, id))
            .filter(|entry| entry.k.is_none())
            .and_then(|entry| bytes(blob_key(entry.large(request.size)?)));
        if let Some(large) = large {
            return compose::compose_large(&large, &badges, request.size)
                .map_err(|error| (500, error));
        }
    }
    compose::compose_layers(
        background.as_deref(),
        icon.as_deref(),
        overlay.as_deref(),
        &badges,
        request.size,
    )
    .map_err(|error| (500, error))
}

fn text(status: u16, message: &str) -> Response {
    Response::builder()
        .status(StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR))
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .body(Body::from(format!("{message}\n")))
        .unwrap_or_default()
}

fn json(body: Vec<u8>, cache: &'static str) -> Response {
    Response::builder()
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::CACHE_CONTROL, cache)
        .body(Body::from(body))
        .unwrap_or_default()
}

fn png(bytes: Vec<u8>, etag: Option<String>) -> Response {
    let mut response = Response::builder()
        .header(header::CONTENT_TYPE, "image/png")
        .header(header::CACHE_CONTROL, crate::spec::IMAGE_CACHE);
    if let Some(etag) = etag {
        if let Ok(value) = HeaderValue::from_str(&format!("\"{etag}\"")) {
            response = response.header(header::ETAG, value);
        }
    }
    response.body(Body::from(bytes)).unwrap_or_default()
}

/// 公开接口：任何来源都能用，不受全局的 `CORS_ORIGINS` 限制；找不到的短缓存。
async fn handle(State(state): State<Arc<IconsState>>, request: Request) -> Response {
    let mut response = respond(state, request).await;
    let headers = response.headers_mut();
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_ORIGIN,
        HeaderValue::from_static("*"),
    );
    if response.status() == StatusCode::NOT_FOUND
        && !response.headers().contains_key(header::CACHE_CONTROL)
    {
        response.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static(NOT_FOUND_CACHE),
        );
    }
    response
}

/// 接口描述里的服务根：挂在根路径（独立主机名）时是 `https://主机`，否则带 `/v1/icons`。
fn server_url(request: &Request) -> String {
    let prefix = if request
        .extensions()
        .get::<crate::host::RootMount>()
        .is_some()
    {
        ""
    } else {
        crate::host::PREFIX
    };
    let Some(host) = request
        .headers()
        .get(header::HOST)
        .and_then(|value| value.to_str().ok())
        .map(str::trim)
        .filter(|value| !value.is_empty())
    else {
        return if prefix.is_empty() {
            "/".to_owned()
        } else {
            prefix.to_owned()
        };
    };
    let forwarded = request
        .headers()
        .get("x-forwarded-proto")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(',').next())
        .map(|value| value.trim().to_ascii_lowercase());
    let local = host.starts_with("localhost") || host.starts_with("127.") || host.starts_with('[');
    let scheme = match forwarded.as_deref() {
        Some(scheme @ ("http" | "https")) => scheme,
        _ if local => "http",
        _ => "https",
    };
    format!("{scheme}://{host}{prefix}")
}

async fn respond(state: Arc<IconsState>, request: Request) -> Response {
    if request.method() != Method::GET && request.method() != Method::HEAD {
        let mut response = text(405, "Method not allowed");
        response
            .headers_mut()
            .insert(header::ALLOW, HeaderValue::from_static("GET, HEAD"));
        return response;
    }
    // 接口描述挂在 /v1/icons 或根路径，路由匹配里不带前缀；先取好要用的东西再解析
    let base_path = request.uri().path().to_owned();
    let parsed = route::parse(&base_path, request.uri().query());
    match parsed {
        Route::Error(status, message) => text(status, &message),
        Route::Info => json(
            serde_json::to_vec(&crate::spec::openapi(&server_url(&request))).unwrap_or_default(),
            crate::spec::JSON_CACHE,
        ),
        Route::Build => match state.store.get(BUILD_KEY).ok().flatten() {
            Some(bytes) => json(bytes, "public, max-age=300"),
            None => text(404, "No build information"),
        },
        Route::Badge(set, name) => match state.store.get(&badge_key(&set, &name)).ok().flatten() {
            Some(bytes) => png(bytes, None),
            None => text(404, "No such badge in this build"),
        },
        Route::Badges => json(
            serde_json::to_vec(&serde_json::json!({
                "badges": BADGE_CATALOG.iter().copied().collect::<std::collections::BTreeMap<_, _>>()
            }))
            .unwrap_or_default(),
            CACHE_CONTROL,
        ),
        Route::Type(type_id) => {
            let state = Arc::clone(&state);
            let entry = tokio::task::spawn_blocking(move || state.entry(BASE_STYLE, type_id))
                .await
                .ok()
                .flatten();
            match entry {
                None => text(404, "Unknown type"),
                Some(entry) => json(
                    serde_json::to_vec(&serde_json::json!({
                        "typeId": type_id,
                        "kind": entry.k,
                        "blueprintCopy": entry.c.is_some(),
                        "badges": entry.o.unwrap_or_default(),
                    }))
                    .unwrap_or_default(),
                    CACHE_CONTROL,
                ),
            }
        }
        // 组合太多，不进内存缓存（会把普通图标挤出去），靠浏览器和 CDN 缓存
        Route::Compose(compose) => {
            let Ok(_slot) = state.compose_slots.acquire().await else {
                return text(503, "Render unavailable");
            };
            let worker = Arc::clone(&state);
            match tokio::task::spawn_blocking(move || render_compose(&worker, &compose)).await {
                Ok(Ok(bytes)) => png(bytes, None),
                Ok(Err((status, message))) => text(status, &message),
                Err(_) => text(500, "Render failed"),
            }
        }
        Route::Icon(icon) => {
            let key = icon.cache_key();
            let hit = state
                .rendered
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .get(&key)
                .cloned();
            if let Some(hit) = hit {
                return png(hit.0.clone(), hit.1.clone());
            }
            let size = icon.size;
            let worker = Arc::clone(&state);
            let result = tokio::task::spawn_blocking(move || render(&worker, &icon)).await;
            match result {
                Ok(Ok((bytes, etag))) if size > crate::layout::MEMORY_CACHE_MAX_SIZE => {
                    png(bytes, etag)
                }
                Ok(Ok((bytes, etag))) => {
                    let mut rendered = state.rendered.lock().unwrap_or_else(|e| e.into_inner());
                    if rendered.len() >= RENDERED_LIMIT {
                        rendered.clear();
                    }
                    rendered.insert(key, Arc::new((bytes.clone(), etag.clone())));
                    drop(rendered);
                    png(bytes, etag)
                }
                Ok(Err((status, message))) => text(status, &message),
                Err(_) => text(500, "Render failed"),
            }
        }
    }
}

pub fn routes(state: Arc<IconsState>) -> Router {
    Router::new()
        .route("/", axum::routing::get(handle))
        .fallback(handle)
        .with_state(state)
}
