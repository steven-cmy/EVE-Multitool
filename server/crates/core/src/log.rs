//! 日志约定。
//!
//! - 一律用 `tracing` 的结构化字段（`info!(status = 200, "...")`），不要拼字符串。
//! - **不记录令牌、授权头、cookie、查询串里的密钥**。请求日志只记路径，不记查询串和请求头；
//!   上游调用日志里的地址一律先过 [`redact_url`]。

/// 日志输出格式。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LogFormat {
    Json,
    Pretty,
}

impl LogFormat {
    /// 认不出的值一律回到 `json`，不让配置错误导致启动失败。
    pub fn parse(value: &str) -> Self {
        match value.trim().to_ascii_lowercase().as_str() {
            "pretty" | "text" | "plain" => Self::Pretty,
            _ => Self::Json,
        }
    }
}

/// 选日志过滤规则：`RUST_LOG` 有内容就用它，**空串当作没设**（compose 里写 `RUST_LOG: ${RUST_LOG:-}` 会传一个空串，
/// 过滤器遇到空规则会退回只输出 error，启动日志和请求日志全被吞掉），否则用 `LOG_LEVEL`。
pub fn filter_directives(rust_log: Option<&str>, level: &str) -> String {
    match rust_log.map(str::trim) {
        Some(value) if !value.is_empty() => value.to_owned(),
        _ => level.to_owned(),
    }
}

const SENSITIVE_KEYS: &[&str] = &[
    "token",
    "access_token",
    "refresh_token",
    "id_token",
    "code",
    "key",
    "secret",
    "password",
    "authorization",
    "client_secret",
    "sig",
    "signature",
];

/// 把地址里敏感查询参数的值替换成 `***`，其余原样保留，用于日志。
pub fn redact_url(url: &str) -> String {
    let Some((base, rest)) = url.split_once('?') else {
        return url.to_owned();
    };
    let (query, fragment) = match rest.split_once('#') {
        Some((query, fragment)) => (query, Some(fragment)),
        None => (rest, None),
    };
    let query = query
        .split('&')
        .map(|pair| match pair.split_once('=') {
            Some((name, _)) if SENSITIVE_KEYS.contains(&name.to_ascii_lowercase().as_str()) => {
                format!("{name}=***")
            }
            _ => pair.to_owned(),
        })
        .collect::<Vec<_>>()
        .join("&");
    match fragment {
        Some(fragment) => format!("{base}?{query}#{fragment}"),
        None => format!("{base}?{query}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_format_with_json_as_the_fallback() {
        assert_eq!(LogFormat::parse("Pretty"), LogFormat::Pretty);
        assert_eq!(LogFormat::parse(" text "), LogFormat::Pretty);
        assert_eq!(LogFormat::parse("json"), LogFormat::Json);
        assert_eq!(LogFormat::parse("???"), LogFormat::Json);
    }

    #[test]
    fn blank_rust_log_falls_back_to_the_level() {
        assert_eq!(filter_directives(None, "info"), "info");
        assert_eq!(filter_directives(Some(""), "info"), "info");
        assert_eq!(filter_directives(Some("  "), "debug"), "debug");
        assert_eq!(
            filter_directives(Some("warn,request=debug"), "info"),
            "warn,request=debug"
        );
    }

    #[test]
    fn redacts_sensitive_query_values_only() {
        assert_eq!(
            redact_url("https://x.example/a?page=2&access_token=abc&Code=zzz"),
            "https://x.example/a?page=2&access_token=***&Code=***"
        );
        assert_eq!(redact_url("https://x.example/a"), "https://x.example/a");
        assert_eq!(
            redact_url("https://x.example/a?t=1#frag"),
            "https://x.example/a?t=1#frag"
        );
    }
}
