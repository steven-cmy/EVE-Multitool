//! URL 解析与校验（和原图标服务一致）。
//!
//! - `/{风格}/{typeID}_{尺寸}[_bpo|_bpc].png`，风格缺省为 `old`；
//! - `?overlays=meta,module,clone,meta-t2,…`（只有 `clean` 风格）选类型自带的角标；
//! - `?add=meta-t2,…`（只有 `clean` 风格）无论类型有没有都画上；
//! - `?badges=old|new` 选角标样式；
//! - `/types/{typeID}.json`、`/build.json`、`/badges.json`；
//! - `/badges/{old|new}/{角标名}.png` 单个角标（16x16），角标名见 `/badges.json`。

use std::collections::HashMap;

use crate::layout::{
    is_badge_name, BADGE_CATALOG, BADGE_FAMILIES, BADGE_SETS, BASE_STYLE, DEFAULT_STYLE, SIZES,
    STYLES,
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

#[derive(Debug, PartialEq, Eq)]
pub enum Route {
    Icon(IconRequest),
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
        };
        map.entry(decode(key)).or_insert_with(|| decode(value));
    }
    map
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
    if !SIZES.contains(&size) {
        let sizes: Vec<String> = SIZES.iter().map(u32::to_string).collect();
        return error(
            400,
            format!(
                "Unsupported size {size}. Supported sizes: {}",
                sizes.join(", ")
            ),
        );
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
    fn other_routes() {
        assert_eq!(parse("/", None), Route::Info);
        assert_eq!(parse("/build.json", None), Route::Build);
        assert_eq!(parse("/badges.json", None), Route::Badges);
        assert_eq!(parse("/types/34.json", None), Route::Type(34));
    }
}
