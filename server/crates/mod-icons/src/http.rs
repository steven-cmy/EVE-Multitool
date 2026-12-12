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
use crate::route::{self, IconRequest, Route};
use crate::store::Store;

const CACHE_CONTROL: &str = "public, max-age=86400, stale-while-revalidate=604800";
/// 内存里最多留这么多张渲染好的图，满了清空重来。
const RENDERED_LIMIT: usize = 4096;

pub struct IconsState {
    pub store: Store,
    shards: Mutex<HashMap<String, Option<Arc<Shard>>>>,
    rendered: Mutex<HashMap<String, Arc<Vec<u8>>>>,
}

impl IconsState {
    pub fn new(store: Store) -> Self {
        Self {
            store,
            shards: Mutex::new(HashMap::new()),
            rendered: Mutex::new(HashMap::new()),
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

    if let (Plan::Stored(file), false) = (&chosen, custom) {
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
        .header(header::CACHE_CONTROL, CACHE_CONTROL);
    if let Some(etag) = etag {
        if let Ok(value) = HeaderValue::from_str(&format!("\"{etag}\"")) {
            response = response.header(header::ETAG, value);
        }
    }
    response.body(Body::from(bytes)).unwrap_or_default()
}

async fn handle(State(state): State<Arc<IconsState>>, request: Request) -> Response {
    if request.method() != Method::GET && request.method() != Method::HEAD {
        let mut response = text(405, "Method not allowed");
        response
            .headers_mut()
            .insert(header::ALLOW, HeaderValue::from_static("GET, HEAD"));
        return response;
    }
    let parsed = route::parse(request.uri().path(), request.uri().query());
    match parsed {
        Route::Error(status, message) => text(status, &message),
        Route::Info => json(
            serde_json::to_vec(&serde_json::json!({
                "name": "eve-icons (local)",
                "paths": [
                    "/{style}/{typeID}_{size}[_bpo|_bpc].png",
                    "/badges/{old|new}/{name}.png", "/types/{typeID}.json", "/build.json", "/badges.json"
                ],
                "styles": crate::layout::STYLES,
                "sizes": crate::layout::SIZES,
                "query": ["overlays", "add", "badges"],
            }))
            .unwrap_or_default(),
            "public, max-age=3600",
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
        Route::Icon(icon) => {
            let key = icon.cache_key();
            let hit = state
                .rendered
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .get(&key)
                .cloned();
            if let Some(bytes) = hit {
                return png((*bytes).clone(), None);
            }
            let worker = Arc::clone(&state);
            let result = tokio::task::spawn_blocking(move || render(&worker, &icon)).await;
            match result {
                Ok(Ok((bytes, etag))) => {
                    let mut rendered = state.rendered.lock().unwrap_or_else(|e| e.into_inner());
                    if rendered.len() >= RENDERED_LIMIT {
                        rendered.clear();
                    }
                    rendered.insert(key, Arc::new(bytes.clone()));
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
