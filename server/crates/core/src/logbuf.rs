//! 内存里的日志环形缓冲：保留最近几千条，供只读运维接口查询。
//! 和控制台输出共用同一套过滤规则，所以这里只会有已经决定要输出的日志。

use std::collections::VecDeque;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::{Map, Value};
use tracing::field::{Field, Visit};
use tracing::{Event, Level, Subscriber};
use tracing_subscriber::layer::Context;
use tracing_subscriber::Layer;

pub const CAPACITY: usize = 5000;
pub const MAX_LIMIT: usize = 1000;

#[derive(Debug, Clone, Serialize)]
pub struct LogEntry {
    /// 毫秒时间戳
    pub ts: i64,
    pub level: String,
    pub target: String,
    pub message: String,
    pub fields: Map<String, Value>,
}

#[derive(Debug, Default, Clone)]
pub struct LogQuery {
    /// 最低级别：error、warn、info、debug、trace
    pub min_level: Option<String>,
    /// 消息或字段里包含这段文字（不区分大小写）
    pub contains: Option<String>,
    /// 只要这个时间之后的（毫秒时间戳）
    pub since_ms: Option<i64>,
    pub limit: usize,
}

fn rank(level: &str) -> u8 {
    match level.to_ascii_lowercase().as_str() {
        "error" => 0,
        "warn" => 1,
        "info" => 2,
        "debug" => 3,
        _ => 4,
    }
}

pub struct LogBuffer {
    entries: Mutex<VecDeque<LogEntry>>,
    capacity: usize,
}

impl LogBuffer {
    pub fn new(capacity: usize) -> Self {
        Self {
            entries: Mutex::new(VecDeque::with_capacity(capacity)),
            capacity,
        }
    }

    pub fn push(&self, entry: LogEntry) {
        let mut entries = self.entries.lock().expect("log buffer lock");
        if entries.len() >= self.capacity {
            entries.pop_front();
        }
        entries.push_back(entry);
    }

    pub fn len(&self) -> usize {
        self.entries.lock().expect("log buffer lock").len()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    pub fn capacity(&self) -> usize {
        self.capacity
    }

    /// 符合条件的最近 `limit` 条，按时间从旧到新。
    pub fn query(&self, query: &LogQuery) -> Vec<LogEntry> {
        let limit = query.limit.clamp(1, MAX_LIMIT);
        let max_rank = query.min_level.as_deref().map_or(4, rank);
        let needle = query.contains.as_deref().map(str::to_lowercase);
        let entries = self.entries.lock().expect("log buffer lock");
        let mut found: Vec<LogEntry> = entries
            .iter()
            .rev()
            .filter(|entry| rank(&entry.level) <= max_rank)
            .filter(|entry| query.since_ms.is_none_or(|since| entry.ts >= since))
            .filter(|entry| {
                needle.as_ref().is_none_or(|needle| {
                    entry.message.to_lowercase().contains(needle)
                        || Value::Object(entry.fields.clone())
                            .to_string()
                            .to_lowercase()
                            .contains(needle)
                })
            })
            .take(limit)
            .cloned()
            .collect();
        found.reverse();
        found
    }
}

/// 全进程共用的缓冲。
pub fn global() -> Arc<LogBuffer> {
    static BUFFER: OnceLock<Arc<LogBuffer>> = OnceLock::new();
    Arc::clone(BUFFER.get_or_init(|| Arc::new(LogBuffer::new(CAPACITY))))
}

#[derive(Default)]
struct FieldCollector {
    message: String,
    fields: Map<String, Value>,
}

impl Visit for FieldCollector {
    fn record_debug(&mut self, field: &Field, value: &dyn std::fmt::Debug) {
        if field.name() == "message" {
            self.message = format!("{value:?}");
        } else {
            self.fields
                .insert(field.name().to_owned(), Value::String(format!("{value:?}")));
        }
    }

    fn record_str(&mut self, field: &Field, value: &str) {
        if field.name() == "message" {
            value.clone_into(&mut self.message);
        } else {
            self.fields
                .insert(field.name().to_owned(), Value::String(value.to_owned()));
        }
    }

    fn record_i64(&mut self, field: &Field, value: i64) {
        self.fields
            .insert(field.name().to_owned(), Value::from(value));
    }

    fn record_u64(&mut self, field: &Field, value: u64) {
        self.fields
            .insert(field.name().to_owned(), Value::from(value));
    }

    fn record_bool(&mut self, field: &Field, value: bool) {
        self.fields
            .insert(field.name().to_owned(), Value::from(value));
    }
}

/// 把日志事件写进缓冲的 tracing 层。
pub struct BufferLayer {
    buffer: Arc<LogBuffer>,
}

impl BufferLayer {
    pub fn new(buffer: Arc<LogBuffer>) -> Self {
        Self { buffer }
    }
}

impl<S: Subscriber> Layer<S> for BufferLayer {
    fn on_event(&self, event: &Event<'_>, _ctx: Context<'_, S>) {
        let mut collector = FieldCollector::default();
        event.record(&mut collector);
        let metadata = event.metadata();
        let level = match *metadata.level() {
            Level::ERROR => "ERROR",
            Level::WARN => "WARN",
            Level::INFO => "INFO",
            Level::DEBUG => "DEBUG",
            Level::TRACE => "TRACE",
        };
        self.buffer.push(LogEntry {
            ts: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map_or(0, |elapsed| {
                    i64::try_from(elapsed.as_millis()).unwrap_or(i64::MAX)
                }),
            level: level.to_owned(),
            target: metadata.target().to_owned(),
            message: collector.message,
            fields: collector.fields,
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tracing_subscriber::layer::SubscriberExt;

    fn entry(level: &str, message: &str, ts: i64) -> LogEntry {
        LogEntry {
            ts,
            level: level.to_owned(),
            target: "t".to_owned(),
            message: message.to_owned(),
            fields: Map::new(),
        }
    }

    #[test]
    fn keeps_only_the_newest_entries() {
        let buffer = LogBuffer::new(3);
        for index in 0..5 {
            buffer.push(entry("INFO", &format!("m{index}"), index));
        }
        let all = buffer.query(&LogQuery {
            limit: 10,
            ..LogQuery::default()
        });
        assert_eq!(
            all.iter().map(|e| e.message.as_str()).collect::<Vec<_>>(),
            ["m2", "m3", "m4"]
        );
    }

    #[test]
    fn filters_by_level_text_and_time_and_limits_to_the_latest() {
        let buffer = LogBuffer::new(100);
        buffer.push(entry("DEBUG", "debug line", 1));
        buffer.push(entry("INFO", "market refreshed", 2));
        buffer.push(entry("WARN", "esi throttled", 3));
        buffer.push(entry("ERROR", "kills failed", 4));
        let warn_up = buffer.query(&LogQuery {
            min_level: Some("warn".into()),
            limit: 10,
            ..LogQuery::default()
        });
        assert_eq!(warn_up.len(), 2);
        let text = buffer.query(&LogQuery {
            contains: Some("MARKET".into()),
            limit: 10,
            ..LogQuery::default()
        });
        assert_eq!(text.len(), 1);
        let since = buffer.query(&LogQuery {
            since_ms: Some(3),
            limit: 10,
            ..LogQuery::default()
        });
        assert_eq!(since.len(), 2);
        let latest = buffer.query(&LogQuery {
            limit: 1,
            ..LogQuery::default()
        });
        assert_eq!(latest[0].message, "kills failed");
    }

    #[test]
    fn layer_captures_message_and_fields() {
        let buffer = Arc::new(LogBuffer::new(10));
        let subscriber = tracing_subscriber::registry().with(BufferLayer::new(Arc::clone(&buffer)));
        tracing::subscriber::with_default(subscriber, || {
            tracing::warn!(
                region = 10_000_002_u32,
                ok = true,
                name = "forge",
                "refresh slow"
            );
        });
        let entries = buffer.query(&LogQuery {
            limit: 5,
            ..LogQuery::default()
        });
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].level, "WARN");
        assert_eq!(entries[0].message, "refresh slow");
        assert_eq!(entries[0].fields["region"], 10_000_002);
        assert_eq!(entries[0].fields["ok"], true);
        assert_eq!(entries[0].fields["name"], "forge");
    }
}
