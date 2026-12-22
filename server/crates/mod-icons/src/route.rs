//! URL 解析与校验（和原图标服务一致）。
//!
//! - `/{风格}/{typeID}_{尺寸}[_bpo|_bpc].png`，风格缺省为 `old`；
//! - `?overlays=meta,module,clone,meta-t2,…`（只有 `clean` 风格）选类型自带的角标；
//! - `?add=meta-t2,…`（只有 `clean` 风格）无论类型有没有都画上；
//! - `?badges=old|new` 选角标样式；
//! - `/compose/{尺寸}.png?icon=…&background=…&overlay=…&badges=…` 自由组合各图层；
//! - `/types/{typeID}.json`、`/build.json`、`/badges.json`；
//! - `/badges/{old|new}/{角标名}.png` 单个角标（16x16），角标名见 `/badges.json`。

use std::collections::HashMap;

use crate::layout::{
    badge_family, is_badge_name, BADGE_CATALOG, BADGE_FAMILIES, BADGE_SETS, BASE_STYLE,
    BLUEPRINT_KINDS, DEFAULT_STYLE, SIZES, STYLES,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IconRequest {
    pub style: String,
    pub type_id: u32,
    pub size: u32,
    /// `icon`、`bpo` 或 `bpc`
    pub variant: String,
    pub families: Vec<String>,
    pub badges: Vec<String>,
    pub add: Vec<String>,
    pub badge_set: String,
}

impl IconRequest {
    pub fn is_custom(&self) -> bool {
        !self.families.is_empty() || !self.badges.is_empty() || !self.add.is_empty()
    }

    /// 内存缓存用的键：`add` 的顺序有意义（后画的盖在先画的上面）。
    pub fn cache_key(&self) -> String {
        let mut families = self.families.clone();
        families.sort();
        let mut badges = self.badges.clone();
        badges.sort();
        format!(
            "{}/{}_{}_{}?{}{}&{}&{}",
            self.style,
            self.type_id,
            self.size,
            self.variant,
            families.join(","),
            if badges.is_empty() {
                String::new()
            } else {
                format!(",{}", badges.join(","))
            },
            self.add.join(","),
            self.badge_set
        )
    }
}

/// 自由组合：每一层都只能从现有素材里选，每个位置最多一个角标，所以组合数有上限。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ComposeRequest {
    pub size: u32,
    pub icon: Option<u32>,
    /// `bpo` 或 `bpc`
    pub background: Option<String>,
    /// `bpo` 或 `bpc`
    pub overlay: Option<String>,
    /// （样式 old|new，角标名），每个家族（位置）最多一个
    pub badges: Vec<(String, String)>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Route {
    Icon(IconRequest),
    Compose(ComposeRequest),
    Type(u32),
    Info,
    Build,
    Badges,
    /// 单个角标图：（样式 old|new，角标名）
    Badge(String, String),
    Error(u16, String),
}

const MAX_TOKENS: usize = 16;

fn error(status: u16, message: impl Into<String>) -> Route {
    Route::Error(status, message.into())
}

fn badge_list() -> String {
    BADGE_CATALOG
        .iter()
        .map(|(name, _)| *name)
        .collect::<Vec<_>>()
        .join(", ")
}

fn parse_overlays(value: &str) -> Result<(Vec<String>, Vec<String>), String> {
    let tokens: Vec<&str> = value.split(',').collect();
    if tokens.len() > MAX_TOKENS {
        return Err("Too many overlays".to_owned());
    }
    let (mut families, mut badges) = (Vec::new(), Vec::new());
    for raw in tokens {
        let token = raw.trim().to_ascii_lowercase();
        if token.is_empty() || token == "none" {
            continue;
        }
        if BADGE_FAMILIES.contains(&token.as_str()) {
            if !families.contains(&token) {
                families.push(token);
            }
        } else if is_badge_name(&token) {
            if !badges.contains(&token) {
                badges.push(token);
            }
        } else {
            return Err(format!(
                "Unknown overlay \"{token}\". Use meta, module, clone, or one of: {}",
                badge_list()
            ));
        }
    }
    Ok((families, badges))
}

fn parse_add(value: &str) -> Result<Vec<String>, String> {
    let tokens: Vec<&str> = value.split(',').collect();
    if tokens.len() > MAX_TOKENS {
        return Err("Too many badges".to_owned());
    }
    let mut add = Vec::new();
    for raw in tokens {
        let token = raw.trim().to_ascii_lowercase();
        if token.is_empty() || token == "none" {
            continue;
        }
        if !is_badge_name(&token) {
            return Err(format!(
                "Unknown badge \"{token}\". Available: {}",
                badge_list()
            ));
        }
        if !add.contains(&token) {
            add.push(token);
        }
    }
    Ok(add)
}

fn digits(text: &str, max: usize) -> Option<u32> {
    (!text.is_empty() && text.len() <= max && text.bytes().all(|b| b.is_ascii_digit()))
        .then(|| text.parse().ok())
        .flatten()
}

pub fn parse_query(query: Option<&str>) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for pair in query
        .unwrap_or("")
        .split('&')
        .filter(|pair| !pair.is_empty())
    {
        let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
        let decode = |text: &str| {
            text.replace('+', " ")
                .replace("%2C", ",")
                .replace("%2c", ",")
                .replace("%3A", ":")
                .replace("%3a", ":")
        };
        map.entry(decode(key)).or_insert_with(|| decode(value));
    }
    map
}

fn check_size(size: u32) -> Result<u32, Route> {
    if SIZES.contains(&size) {
        return Ok(size);
    }
    let sizes: Vec<String> = SIZES.iter().map(u32::to_string).collect();
    Err(error(
        400,
        format!(
            "Unsupported size {size}. Supported sizes: {}",
            sizes.join(", ")
        ),
    ))
}

/// `none`、空值和不写一样，表示没有这一层。
fn parse_layer(params: &HashMap<String, String>, key: &str) -> Result<Option<String>, String> {
    match params.get(key).map(String::as_str) {
        None | Some("" | "none") => Ok(None),
        Some(kind) if BLUEPRINT_KINDS.contains(&kind) => Ok(Some(kind.to_owned())),
        Some(other) => Err(format!(
            "Unknown {key} \"{other}\". Use {} or none",
            BLUEPRINT_KINDS.join(", ")
        )),
    }
}

/// `样式:角标名`，逗号分隔；三个位置（左上、右上、右下）各最多一个。
fn parse_placed_badges(value: &str) -> Result<Vec<(String, String)>, String> {
    let mut badges: Vec<(String, String)> = Vec::new();
    for token in value.split(',').map(str::trim) {
        if token.is_empty() || token == "none" {
            continue;
        }
        let known = token.split_once(':').filter(|(set, name)| {
            BADGE_SETS.contains(set) && BADGE_CATALOG.iter().any(|(n, _)| n == name)
        });
        let Some((set, name)) = known else {
            return Err(format!(
                "Unknown badge \"{token}\". Use old:NAME or new:NAME with one of: {}",
                badge_list()
            ));
        };
        if badges
            .iter()
            .any(|(_, other)| badge_family(other) == badge_family(name))
        {
            return Err(format!(
                "Only one {} badge is allowed: they share a corner",
                badge_family(name)
            ));
        }
        badges.push((set.to_owned(), name.to_owned()));
    }
    Ok(badges)
}

fn parse_compose(file: &str, query: Option<&str>) -> Route {
    let Some(size) = file.strip_suffix(".png").and_then(|size| digits(size, 4)) else {
        return error(404, "Not found");
    };
    let size = match check_size(size) {
        Ok(size) => size,
        Err(route) => return route,
    };
    let params = parse_query(query);
    let icon = match params.get("icon").map(String::as_str) {
        None | Some("" | "none") => None,
        Some(id) => match digits(id, 9).filter(|id| *id > 0) {
            Some(id) => Some(id),
            None => return error(400, "\"icon\" must be a type ID or none"),
        },
    };
    let layers = parse_layer(&params, "background").and_then(|background| {
        let overlay = parse_layer(&params, "overlay")?;
        let badges = parse_placed_badges(params.get("badges").map_or("", String::as_str))?;
        Ok((background, overlay, badges))
    });
    let (background, overlay, badges) = match layers {
        Ok(layers) => layers,
        Err(message) => return error(400, message),
    };
    // 叠加层只给下面的图加颜色，单独画出来是全透明的
    if icon.is_none() && background.is_none() {
        if overlay.is_some() {
            return error(400, "\"overlay\" needs an icon or a background below it");
        }
        if badges.is_empty() {
            return error(400, "Nothing to draw: give icon, background or badges");
        }
    }
    Route::Compose(ComposeRequest {
        size,
        icon,
        background,
        overlay,
        badges,
    })
}

pub fn parse(path: &str, query: Option<&str>) -> Route {
    if path == "/" || path.is_empty() || path == "/openapi.json" {
        return Route::Info;
    }
    if path == "/build.json" {
        return Route::Build;
    }
    if path == "/badges.json" {
        return Route::Badges;
    }
    if let Some(rest) = path.strip_prefix("/badges/") {
        let parsed = rest.split_once('/').and_then(|(set, file)| {
            let name = file.strip_suffix(".png")?;
            (BADGE_SETS.contains(&set)
                && is_badge_name(name)
                && BADGE_CATALOG.iter().any(|(n, _)| *n == name))
            .then(|| (set.to_owned(), name.to_owned()))
        });
        return match parsed {
            Some((set, name)) => Route::Badge(set, name),
            None => error(404, format!("Unknown badge. Available: {}", badge_list())),
        };
    }
    if let Some(rest) = path.strip_prefix("/compose/") {
        return parse_compose(rest, query);
    }
    if let Some(rest) = path.strip_prefix("/types/") {
        if let Some(id) = rest.strip_suffix(".json").and_then(|id| digits(id, 9)) {
            return Route::Type(id);
        }
        return error(404, "Not found");
    }

    // /[style/]{id}_{size}[_bpo|_bpc].png
    let trimmed = path.trim_start_matches('/');
    let (style, file) = match trimmed.split_once('/') {
        Some((style, file)) if STYLES.contains(&style) && !file.contains('/') => (style, file),
        Some(_) => return error(404, "Not found"),
        None => (DEFAULT_STYLE, trimmed),
    };
    let Some(stem) = file.strip_suffix(".png") else {
        return error(404, "Not found");
    };
    let mut parts = stem.split('_');
    let (Some(id), Some(size)) = (parts.next(), parts.next()) else {
        return error(404, "Not found");
    };
    let variant = match parts.next() {
        None => "icon",
        Some("bpo") => "bpo",
        Some("bpc") => "bpc",
        Some(_) => return error(404, "Not found"),
    };
    if parts.next().is_some() {
        return error(404, "Not found");
    }
    let (Some(type_id), Some(size)) = (digits(id, 9), digits(size, 4)) else {
        return error(404, "Not found");
    };
    if type_id == 0 {
        return error(404, "Not found");
    }
    if let Err(route) = check_size(size) {
        return route;
    }

    let params = parse_query(query);
    if (params.contains_key("overlays") || params.contains_key("add")) && style != BASE_STYLE {
        return error(
            400,
            format!("\"overlays\" and \"add\" are only supported on the {BASE_STYLE} style"),
        );
    }
    let (mut families, mut badges, mut add) = (Vec::new(), Vec::new(), Vec::new());
    if let Some(value) = params.get("overlays") {
        match parse_overlays(value) {
            Ok(parsed) => (families, badges) = parsed,
            Err(message) => return error(400, message),
        }
    }
    if let Some(value) = params.get("add") {
        match parse_add(value) {
            Ok(parsed) => add = parsed,
            Err(message) => return error(400, message),
        }
    }
    let badge_set = match params.get("badges").map(String::as_str) {
        None => "old",
        Some(set @ ("old" | "new")) => set,
        Some(other) => return error(400, format!("Unknown badge set \"{other}\"")),
    };

    Route::Icon(IconRequest {
        style: style.to_owned(),
        type_id,
        size,
        variant: variant.to_owned(),
        families,
        badges,
        add,
        badge_set: badge_set.to_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn icon(path: &str, query: Option<&str>) -> IconRequest {
        match parse(path, query) {
            Route::Icon(request) => request,
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn single_badge_paths() {
        assert_eq!(
            parse("/badges/new/meta-t2.png", None),
            Route::Badge("new".to_owned(), "meta-t2".to_owned())
        );
        assert!(matches!(
            parse("/badges/old/meta-nope.png", None),
            Route::Error(404, _)
        ));
        assert!(matches!(
            parse("/badges/bonus/meta-t2.png", None),
            Route::Error(404, _)
        ));
        assert!(matches!(
            parse("/badges/old/meta-t2", None),
            Route::Error(404, _)
        ));
        assert!(matches!(
            parse("/badges/old/../x.png", None),
            Route::Error(404, _)
        ));
    }

    #[test]
    fn plain_paths_default_to_the_old_style() {
        let request = icon("/34_64.png", None);
        assert_eq!(
            (request.style.as_str(), request.type_id, request.size),
            ("old", 34, 64)
        );
        assert_eq!(request.variant, "icon");
        assert_eq!(icon("/clean/983_128_bpc.png", None).variant, "bpc");
    }

    #[test]
    fn rejects_bad_paths_sizes_and_overlay_use() {
        assert!(matches!(parse("/34_65.png", None), Route::Error(400, _)));
        assert_eq!(icon("/34_1024.png", None).size, 1024);
        assert_eq!(icon("/34_512.png", None).size, 512);
        assert!(matches!(
            parse("/nope/34_64.png", None),
            Route::Error(404, _)
        ));
        assert!(matches!(parse("/0_64.png", None), Route::Error(404, _)));
        assert!(matches!(parse("/34_64_x.png", None), Route::Error(404, _)));
        assert!(matches!(
            parse("/old/34_64.png", Some("overlays=meta")),
            Route::Error(400, _)
        ));
        assert!(matches!(
            parse("/clean/34_64.png", Some("add=bogus")),
            Route::Error(400, _)
        ));
        assert!(matches!(
            parse("/clean/34_64.png", Some("badges=huge")),
            Route::Error(400, _)
        ));
    }

    #[test]
    fn parses_overlays_add_and_badge_set() {
        let request = icon(
            "/clean/34_64.png",
            Some("overlays=meta,module-high,none&add=clone-omega,meta-t2&badges=new"),
        );
        assert_eq!(request.families, ["meta"]);
        assert_eq!(request.badges, ["module-high"]);
        assert_eq!(request.add, ["clone-omega", "meta-t2"]);
        assert_eq!(request.badge_set, "new");
        assert!(request.is_custom());
        assert!(!icon("/clean/34_64.png", None).is_custom());
    }

    #[test]
    fn compose_accepts_only_known_layers_and_one_badge_per_corner() {
        let full = "icon=34&background=bpc&overlay=bpo&badges=old:meta-t2,new%3Aclone-omega";
        assert_eq!(
            parse("/compose/128.png", Some(full)),
            Route::Compose(ComposeRequest {
                size: 128,
                icon: Some(34),
                background: Some("bpc".to_owned()),
                overlay: Some("bpo".to_owned()),
                badges: vec![
                    ("old".to_owned(), "meta-t2".to_owned()),
                    ("new".to_owned(), "clone-omega".to_owned()),
                ],
            })
        );
        assert!(matches!(
            parse("/compose/64.png", Some("badges=new:meta-t2")),
            Route::Compose(_)
        ));
        for query in [
            "",
            "icon=none&background=none",
            "overlay=bpo",
            "icon=x",
            "icon=0",
            "icon=34&background=../bpo",
            "icon=34&overlay=bpo_overlay",
            "icon=34&badges=meta-t2",
            "icon=34&badges=huge:meta-t2",
            "icon=34&badges=old:meta-nope",
            "icon=34&badges=old:meta-t2,new:meta-t3",
        ] {
            assert!(
                matches!(parse("/compose/64.png", Some(query)), Route::Error(400, _)),
                "{query}"
            );
        }
        assert!(matches!(
            parse("/compose/65.png", Some("icon=34")),
            Route::Error(400, _)
        ));
        assert!(matches!(
            parse("/compose/64", Some("icon=34")),
            Route::Error(404, _)
        ));
    }

    #[test]
    fn other_routes() {
        assert_eq!(parse("/", None), Route::Info);
        assert_eq!(parse("/build.json", None), Route::Build);
        assert_eq!(parse("/badges.json", None), Route::Badges);
        assert_eq!(parse("/types/34.json", None), Route::Type(34));
    }
}
