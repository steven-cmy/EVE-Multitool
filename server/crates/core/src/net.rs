//! 请求来源的公共判断，给需要按客户端限流的模块共用。

use std::net::IpAddr;

use axum::http::HeaderMap;

/// 客户端 IP：部署在 Cloudflare 隧道后面，取 CF-Connecting-IP；没有时取 X-Forwarded-For 的第一项，
/// 再没有（或不是合法 IP）就共用一个桶 `unknown`（更严格）。
pub fn client_ip(headers: &HeaderMap) -> String {
    let pick = |name: &str| {
        headers
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(|v| v.split(',').next().unwrap_or("").trim().to_owned())
    };
    pick("cf-connecting-ip")
        .or_else(|| pick("x-forwarded-for"))
        .filter(|s| s.parse::<IpAddr>().is_ok())
        .unwrap_or_else(|| "unknown".to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn headers(pairs: &[(&'static str, &'static str)]) -> HeaderMap {
        let mut map = HeaderMap::new();
        for (name, value) in pairs {
            map.insert(*name, value.parse().unwrap());
        }
        map
    }

    #[test]
    fn prefers_cloudflare_then_forwarded_then_shared_bucket() {
        assert_eq!(
            client_ip(&headers(&[
                ("cf-connecting-ip", "203.0.113.5"),
                ("x-forwarded-for", "198.51.100.1")
            ])),
            "203.0.113.5"
        );
        assert_eq!(
            client_ip(&headers(&[("x-forwarded-for", "198.51.100.1, 10.0.0.1")])),
            "198.51.100.1"
        );
        assert_eq!(client_ip(&headers(&[])), "unknown");
        assert_eq!(
            client_ip(&headers(&[("cf-connecting-ip", "not-an-ip")])),
            "unknown"
        );
    }
}
