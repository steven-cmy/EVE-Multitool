//! 独立主机名：请求的 Host 等于配置的图标主机名时，图标接口按根路径提供（不带 `/v1/icons`），
//! 和原来的图标服务（`/{typeID}_{size}.png`、`/` 返回接口描述）一致。
//!
//! 做法是把路径补上 `/v1/icons` 前缀再交给正常的路由；主机名只认 `Host` 头（反向代理要保留它）。

use axum::body::Body;
use axum::http::{header, Request, Uri};

/// 图标接口在公开路由里的前缀。
pub const PREFIX: &str = "/v1/icons";

/// 请求经过 [`rewrite_for_host`] 改写时放进请求扩展的标记：接口描述据此知道自己挂在根路径。
#[derive(Debug, Clone, Copy)]
pub struct RootMount;

/// 请求头里的主机名：小写，去掉端口。
pub fn request_host(request: &Request<Body>) -> Option<String> {
    let value = request.headers().get(header::HOST)?.to_str().ok()?.trim();
    let host = match value.strip_prefix('[') {
        // [::1]:8080
        Some(rest) => rest.split_once(']').map_or(value, |(inside, _)| inside),
        None => value.rsplit_once(':').map_or(value, |(host, _)| host),
    };
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    (!host.is_empty()).then_some(host)
}

/// Host 是图标主机名就把路径改写到 `/v1/icons` 下（查询串保留），并打上 [`RootMount`] 标记；
/// 其他请求原样返回。路径本身带 `//` 或不合法时不改写，交给后面的路由去 404。
pub fn rewrite_for_host(mut request: Request<Body>, icons_host: &str) -> Request<Body> {
    if request_host(&request).as_deref() != Some(icons_host) {
        return request;
    }
    let path = request.uri().path();
    let mut target = if path == "/" {
        PREFIX.to_owned()
    } else {
        format!("{PREFIX}{path}")
    };
    if let Some(query) = request.uri().query() {
        target.push('?');
        target.push_str(query);
    }
    let Ok(uri) = target.parse::<Uri>() else {
        return request;
    };
    *request.uri_mut() = uri;
    request.extensions_mut().insert(RootMount);
    request
}

/// 这个请求（改写之后）是不是图标接口：`/v1/icons` 或它下面的路径。
pub fn is_icons_path(path: &str) -> bool {
    path == PREFIX
        || path
            .strip_prefix(PREFIX)
            .is_some_and(|rest| rest.starts_with('/'))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(uri: &str, host: Option<&str>) -> Request<Body> {
        let mut builder = Request::get(uri);
        if let Some(host) = host {
            builder = builder.header(header::HOST, host);
        }
        builder.body(Body::empty()).unwrap()
    }

    #[test]
    fn host_is_lowercased_without_port() {
        assert_eq!(
            request_host(&request("/", Some("Icons.Example.com:8080"))).as_deref(),
            Some("icons.example.com")
        );
        assert_eq!(
            request_host(&request("/", Some("[::1]:8080"))).as_deref(),
            Some("::1")
        );
        assert_eq!(request_host(&request("/", None)), None);
    }

    #[test]
    fn only_the_icons_host_is_rewritten() {
        let rewritten = rewrite_for_host(
            request("/clean/34_64.png?add=meta-t2", Some("icons.example.com")),
            "icons.example.com",
        );
        assert_eq!(
            rewritten.uri().to_string(),
            "/v1/icons/clean/34_64.png?add=meta-t2"
        );
        assert!(rewritten.extensions().get::<RootMount>().is_some());
        let root = rewrite_for_host(request("/", Some("icons.example.com")), "icons.example.com");
        assert_eq!(root.uri().path(), "/v1/icons");

        let other = rewrite_for_host(
            request("/v1/icons/34_64.png", Some("api.example.com")),
            "icons.example.com",
        );
        assert_eq!(other.uri().path(), "/v1/icons/34_64.png");
        assert!(other.extensions().get::<RootMount>().is_none());
        let none = rewrite_for_host(request("/34_64.png", None), "icons.example.com");
        assert_eq!(none.uri().path(), "/34_64.png");
    }

    #[test]
    fn icons_paths_are_matched_by_segment() {
        assert!(is_icons_path("/v1/icons"));
        assert!(is_icons_path("/v1/icons/34_64.png"));
        assert!(!is_icons_path("/v1/iconsx"));
        assert!(!is_icons_path("/v1/market"));
    }
}
