//! `/v1/models/*` 接口。

use std::sync::Arc;

use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use serde::Deserialize;
use utoipa::{IntoParams, OpenApi};

use crate::index::is_download_path;
use crate::service::{FileError, ModelsService};
use crate::shrink::SIZES;

type Shared = State<Arc<ModelsService>>;

fn error(status: StatusCode, message: &str) -> Response {
    let mut response = (status, Json(serde_json::json!({ "error": message }))).into_response();
    // 出错的回应不能让边缘缓存留着
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

#[derive(Debug, Deserialize, IntoParams)]
pub struct FolderQuery {
    /// 客户端里的目录，如 `res:/dx9/model/ship/minmatar/frigate/mf4`，不分大小写
    pub path: String,
}

/// 一个目录里有哪些文件：文件名 → [下载路径, 压缩后多少字节]。没有这个目录、或预览用不到时是空的。
#[utoipa::path(
    get,
    path = "/v1/models/folder",
    params(FolderQuery),
    responses(
        (status = 200, description = "文件名 → [下载路径, 压缩后多少字节]", body = serde_json::Value),
        (status = 502, description = "读不到客户端资源清单"),
    )
)]
async fn folder(
    State(service): Shared,
    Query(query): Query<FolderQuery>,
    headers: HeaderMap,
) -> Response {
    let Some(index) = service.index().await else {
        return error(StatusCode::BAD_GATEWAY, "resource list unavailable");
    };
    let etag = format!("W/\"{}\"", index.build);
    let same = headers
        .get(header::IF_NONE_MATCH)
        .is_some_and(|sent| sent.as_bytes() == etag.as_bytes());
    let mut response = if same {
        StatusCode::NOT_MODIFIED.into_response()
    } else {
        match index.folder(&query.path) {
            Some(files) => Json(files).into_response(),
            None => Json(serde_json::json!({})).into_response(),
        }
    };
    let headers = response.headers_mut();
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=600"),
    );
    if let Ok(value) = HeaderValue::from_str(&etag) {
        headers.insert(header::ETAG, value);
    }
    response
}

#[derive(Debug, Deserialize, IntoParams)]
pub struct FileQuery {
    /// 贴图只要边长不超过这么多的几级：256、512、1024 或 2048，写别的不起作用。不是贴图的照原样给
    pub max: Option<u32>,
}

/// 客户端里的一个文件，内容和 CCP 资源服务器上的一样。下载路径取自 `/v1/models/folder`，后面加 `.bin`：
/// Cloudflare 按扩展名决定缓存哪些文件，`.bin` 在默认名单里，不用另外加规则。
#[utoipa::path(
    get,
    path = "/v1/models/files/{folder}/{name}",
    params(
        ("folder" = String, Path, description = "下载路径的前两位目录"),
        ("name" = String, Path, description = "下载路径里的文件名加 `.bin`"),
        FileQuery,
    ),
    responses(
        (status = 200, description = "文件内容，多数带 `Content-Encoding: gzip`", body = [u8], content_type = "application/octet-stream"),
        (status = 404, description = "不在预览用得到的文件里"),
        (status = 429, description = "一分钟内要下载的新文件太多"),
        (status = 502, description = "从 CCP 下载失败"),
    )
)]
async fn file(
    State(service): Shared,
    Path((folder, name)): Path<(String, String)>,
    Query(query): Query<FileQuery>,
    headers: HeaderMap,
) -> Response {
    let path = name
        .strip_suffix(".bin")
        .map(|name| format!("{folder}/{name}"))
        .filter(|path| is_download_path(path));
    let Some(path) = path else {
        return error(StatusCode::NOT_FOUND, "not found");
    };
    let client = eve_core::net::client_ip(&headers);
    let found = match query.max.filter(|max| SIZES.contains(max)) {
        Some(max) => service.small(&path, max, &client).await,
        None => service.file(&path, &client).await,
    };
    let blob = match found {
        Ok(blob) => blob,
        Err(FileError::NotFound) => return error(StatusCode::NOT_FOUND, "not found"),
        Err(FileError::Limited) => {
            let mut response = error(StatusCode::TOO_MANY_REQUESTS, "rate_limited");
            response
                .headers_mut()
                .insert(header::RETRY_AFTER, HeaderValue::from_static("60"));
            return response;
        }
        Err(FileError::Unavailable) => {
            return error(StatusCode::BAD_GATEWAY, "client file unavailable")
        }
    };
    let mut response = blob.body.into_response();
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/octet-stream"),
    );
    // 文件名就是内容哈希，不会变
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=31536000, immutable, no-transform"),
    );
    if blob.gzip {
        headers.insert(header::CONTENT_ENCODING, HeaderValue::from_static("gzip"));
    }
    response
}

pub fn routes(service: Arc<ModelsService>) -> Router {
    Router::new()
        .route("/folder", get(folder))
        .route("/files/{folder}/{name}", get(file))
        .with_state(service)
}

#[derive(OpenApi)]
#[openapi(paths(folder, file))]
pub struct ModelsApi;
