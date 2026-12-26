//! 根路径（`/`、`/openapi.json`）返回的接口描述：OpenAPI 3 文档，内容来自代码里的常量，
//! 写明用法、角标服务和 CCP 图片的版权说明。格式沿用原图标服务（见 README 的 URL 表）。

use serde_json::{json, Value};

use crate::layout::{
    BADGE_CATALOG, BADGE_SETS, BASE_STYLE, BLUEPRINT_KINDS, DEFAULT_STYLE, SIZES, STYLES,
};

const REPO: &str = "https://github.com/steven-cmy/EVE-Multitool";
const MAX_ENTRIES: u32 = 16;

/// 图片响应的缓存头：30 天内浏览器都直接用本地缓存显示；超过一天的会同时在后台取一次新的，
/// 所以游戏更新换了图标，再看一次就是新图。地址里没有版本号，不能用 `immutable`：那样旧图会一直留到过期。
pub const IMAGE_CACHE: &str = "public, max-age=86400, stale-while-revalidate=2592000";
/// JSON 和接口描述的缓存头（内容会随版本变，不能放太久）。
pub const JSON_CACHE: &str = "public, max-age=3600";

fn text_error(description: &str) -> Value {
    json!({ "description": description, "content": { "text/plain": { "schema": { "type": "string" } } } })
}

fn png(description: &str) -> Value {
    json!({
        "description": description,
        "headers": {
            "Cache-Control": { "schema": { "type": "string", "example": IMAGE_CACHE } },
            "ETag": { "schema": { "type": "string" } },
            "Access-Control-Allow-Origin": { "schema": { "type": "string", "example": "*" } },
        },
        "content": { "image/png": { "schema": { "type": "string", "format": "binary" } } },
    })
}

fn json_response(description: &str, schema: Value) -> Value {
    json!({ "description": description, "content": { "application/json": { "schema": schema } } })
}

fn icon_operation(summary: &str, parameters: Vec<Value>, custom: bool) -> Value {
    let mut parameters = parameters;
    if custom {
        parameters.extend(custom_parameters());
    }
    json!({ "get": {
        "summary": summary,
        "parameters": parameters,
        "responses": {
            "200": png("The icon"),
            "400": text_error("Unsupported size, unknown badge, or overlays/add used on a style other than clean. The message lists valid values."),
            "404": text_error("No such type, no icon, or the variant does not exist for this type."),
            "503": text_error("Blueprint artwork is not available yet."),
        },
    } })
}

fn custom_parameters() -> Vec<Value> {
    let names: Vec<&str> = BADGE_CATALOG.iter().map(|(name, _)| *name).collect();
    vec![
        json!({
            "name": "overlays", "in": "query", "required": false,
            "schema": { "type": "string" },
            "description": format!("Only on the `{BASE_STYLE}` style. Comma separated (max {MAX_ENTRIES}): badge families (meta, module, clone) or single badge names. Draws badges that belong to the item; `none` draws nothing."),
            "example": "meta,module",
        }),
        json!({
            "name": "add", "in": "query", "required": false,
            "schema": { "type": "array", "items": { "type": "string", "enum": names }, "maxItems": MAX_ENTRIES },
            "style": "form", "explode": false,
            "description": format!("Only on the `{BASE_STYLE}` style. Comma separated badge names drawn on the item whatever it is, in the given order (later badges cover earlier ones in the same corner)."),
            "example": "meta-faction,clone-omega",
        }),
        json!({
            "name": "badges", "in": "query", "required": false,
            "schema": { "type": "string", "enum": BADGE_SETS, "default": "old" },
            "description": "Badge artwork used for custom badges.",
        }),
    ]
}

fn compose_operation(size: Value) -> Value {
    let layer = |name: &str, description: &str| json!({ "name": name, "in": "query", "required": false, "schema": { "type": "string", "enum": [BLUEPRINT_KINDS[0], BLUEPRINT_KINDS[1], "none"], "default": "none" }, "description": description });
    json!({ "get": {
        "summary": "Free combination of a background, an item icon, an overlay and badges",
        "description": "Every layer is optional, but there must be something to draw. Layers are drawn in this order: background, icon, overlay, badges.",
        "parameters": [
            size,
            { "name": "icon", "in": "query", "required": false, "schema": { "type": "integer", "minimum": 1 }, "description": "EVE type ID whose clean icon is drawn." },
            layer("background", "Blueprint original (bpo) or copy (bpc) background."),
            layer("overlay", "Blueprint original (bpo) or copy (bpc) overlay. Needs an icon or a background below it."),
            { "name": "badges", "in": "query", "required": false, "schema": { "type": "string" }, "description": "Comma separated `set:name`, where set is old or new and name is listed in /badges.json. At most one badge per corner (meta top left, clone top right, module bottom right).", "example": "old:meta-t2,new:clone-omega" },
        ],
        "responses": {
            "200": png("The combined icon"),
            "400": text_error("Unsupported size, unknown layer or badge, two badges in one corner, or nothing to draw."),
            "404": text_error("No icon for this type, or the badge is not in this build."),
            "503": text_error("Blueprint artwork is not available yet."),
        },
    } })
}

/// `server_url` 是这个服务的根（根路径部署时是 `https://主机`，挂在后端时带 `/v1/icons`）。
pub fn openapi(server_url: &str) -> Value {
    let type_id = json!({ "name": "typeId", "in": "path", "required": true, "schema": { "type": "integer", "minimum": 1 }, "description": "EVE type ID" });
    let size = json!({ "name": "size", "in": "path", "required": true, "schema": { "type": "integer", "enum": SIZES }, "description": "Pixel size. Icons are 64 px; items with larger artwork in the game client (ships, drones, structures and the like) use it above 64 px, other sizes are resampled." });
    let style = json!({ "name": "style", "in": "path", "required": true, "schema": { "type": "string", "enum": STYLES }, "description": format!("Icon style. Leave the segment out for `{DEFAULT_STYLE}`.") });
    let variant = json!({ "name": "variant", "in": "path", "required": true, "schema": { "type": "string", "enum": ["bpo", "bpc"] }, "description": "Draw the item as a blueprint original (bpo) or copy (bpc)." });
    let set = json!({ "name": "set", "in": "path", "required": true, "schema": { "type": "string", "enum": BADGE_SETS }, "description": "Badge artwork: the old glossy set or the one the game shows today." });
    let badge = json!({ "name": "name", "in": "path", "required": true, "schema": { "type": "string", "enum": BADGE_CATALOG.iter().map(|(n, _)| *n).collect::<Vec<_>>() }, "description": "Badge name, see /badges.json." });
    let badges: serde_json::Map<String, Value> = BADGE_CATALOG
        .iter()
        .map(|(name, meaning)| ((*name).to_owned(), json!(meaning)))
        .collect();

    json!({
        "openapi": "3.0.3",
        "info": {
            "title": "EVE icon service",
            "version": "1",
            "description": format!(
                "EVE Online item icons by type ID, plus the game's badges as separate images. Styles: {} (default {DEFAULT_STYLE}). Sizes: {}. \
                 Custom badge combinations (overlays, add) work on the {BASE_STYLE} style only. \
                 Errors are one line of plain text with the HTTP status. \
                 Responses allow any origin and are meant to be cached for a long time (public, max-age=86400, stale-while-revalidate=2592000). \
                 Icons are CCP's assets used under the EVE Online Developer License Agreement (https://developers.eveonline.com/license-agreement): non-commercial use only. \
                 EVE Online, the EVE logo and all related images are registered trademarks or property of CCP hf.",
                STYLES.join(", "),
                SIZES.iter().map(u32::to_string).collect::<Vec<_>>().join(", "),
            ),
            "license": { "name": "GPL-3.0 (code)", "url": format!("{REPO}/blob/main/LICENSE") },
        },
        "externalDocs": { "description": "Source and documentation", "url": REPO },
        "servers": [{ "url": server_url }],
        "paths": {
            "/{typeId}_{size}.png": icon_operation(&format!("Icon in the default style ({DEFAULT_STYLE})"), vec![type_id.clone(), size.clone()], false),
            "/{typeId}_{size}_{variant}.png": icon_operation("Default style, drawn as a blueprint original or copy", vec![type_id.clone(), size.clone(), variant.clone()], false),
            "/{style}/{typeId}_{size}.png": icon_operation("Icon in a chosen style. Query parameters apply to clean only.", vec![style.clone(), type_id.clone(), size.clone()], true),
            "/{style}/{typeId}_{size}_{variant}.png": icon_operation("Chosen style, drawn as a blueprint original or copy. Query parameters apply to clean only.", vec![style, type_id.clone(), size.clone(), variant], true),
            "/compose/{size}.png": compose_operation(size.clone()),
            "/badges/{set}/{name}.png": { "get": {
                "summary": "One badge as a 16x16 image",
                "parameters": [set, badge],
                "responses": { "200": png("The badge"), "404": text_error("Unknown badge, or not in this build.") },
            } },
            "/types/{typeId}.json": { "get": {
                "summary": "What kind of item a type is and which badges it has",
                "parameters": [type_id],
                "responses": {
                    "200": json_response("Type information", json!({
                        "type": "object",
                        "properties": {
                            "typeId": { "type": "integer" },
                            "kind": { "type": "string", "nullable": true, "enum": ["bp", "re", "rl", null], "description": "bp blueprint, re reaction formula, rl relic" },
                            "blueprintCopy": { "type": "boolean" },
                            "badges": { "type": "array", "items": { "type": "string" } },
                        },
                    })),
                    "404": text_error("Unknown type"),
                },
            } },
            "/badges.json": { "get": {
                "summary": "Badge names usable in add and overlays",
                "responses": { "200": json_response("Badge names and meanings", json!({ "type": "object", "properties": { "badges": { "type": "object", "additionalProperties": { "type": "string" } } } })) },
            } },
            "/build.json": { "get": {
                "summary": "Game build the data was generated from",
                "responses": {
                    "200": json_response("Build information", json!({
                        "type": "object",
                        "properties": {
                            "build": { "type": "integer" },
                            "generatedAt": { "type": "string", "format": "date-time" },
                            "types": { "type": "object", "additionalProperties": { "type": "integer" } },
                        },
                    })),
                    "404": text_error("No build information yet."),
                },
            } },
            "/": { "get": { "summary": "This description (alias: /openapi.json)", "responses": { "200": json_response("OpenAPI 3 document", json!({ "type": "object" })) } } },
        },
        "x-badges": badges,
        "x-badge-positions": { "meta": [0, 0], "module": [48, 48], "clone": [48, 0] },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn describes_every_route_and_the_license() {
        let doc = openapi("https://icons.example.com");
        assert_eq!(doc["openapi"], "3.0.3");
        assert_eq!(doc["servers"][0]["url"], "https://icons.example.com");
        for path in [
            "/{typeId}_{size}.png",
            "/{style}/{typeId}_{size}_{variant}.png",
            "/badges/{set}/{name}.png",
            "/types/{typeId}.json",
            "/badges.json",
            "/build.json",
            "/",
        ] {
            assert!(doc["paths"][path].is_object(), "{path}");
        }
        let description = doc["info"]["description"].as_str().unwrap();
        assert!(description.contains("CCP hf"));
        assert!(description.contains("non-commercial"));
        assert_eq!(doc["x-badges"]["meta-t2"], "Tech II");
    }
}
