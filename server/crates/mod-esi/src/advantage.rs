//! 势力战争里双方在每个星系的优势值（`/v1/warzone/advantage`）。
//!
//! ESI 只有占领方和胜利点；优势值来自 EVE 官网自己用的 `/api/warzone/status`（见 website.rs）。

use std::sync::Arc;

use axum::{extract::State, response::Response, routing::get, Router};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::website::{Feed, WebsiteData};

pub const URL: &str = "https://www.eveonline.com/api/warzone/status";
const MAX_ADVANTAGE: u8 = 100;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FactionAdvantage {
    pub faction_id: i64,
    /// 0 到 100
    pub total: u8,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SystemAdvantage {
    pub system_id: i64,
    /// 没有列出的势力是 0；海盗势力也可能在里面
    pub factions: Vec<FactionAdvantage>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct Advantages {
    /// 从官网取到这份数据的时间，秒级时间戳
    pub fetched_at: u64,
    /// 所有参战的星系
    pub systems: Vec<SystemAdvantage>,
}

// 官网的格式：只写用得到的字段，多出来的不管，少了或类型不对就算格式变了

#[derive(Deserialize)]
struct RawSystem {
    #[serde(rename = "solarsystemID")]
    system_id: i64,
    advantage: Vec<RawAdvantage>,
}

#[derive(Deserialize)]
struct RawAdvantage {
    #[serde(rename = "factionID")]
    faction_id: i64,
    #[serde(rename = "totalAmount")]
    total: u8,
}

impl WebsiteData for Advantages {
    const NAME: &'static str = "advantage";

    fn parse(body: &[u8], fetched_at: u64) -> Result<Self, String> {
        let raw: Vec<RawSystem> =
            serde_json::from_slice(body).map_err(|error| format!("unexpected format: {error}"))?;
        if raw.is_empty() {
            return Err("no systems".to_owned());
        }
        let systems = raw
            .into_iter()
            .map(|row| {
                if row.system_id <= 0 {
                    return Err("invalid solar system id".to_owned());
                }
                let factions = row
                    .advantage
                    .into_iter()
                    .map(|RawAdvantage { faction_id, total }| {
                        if faction_id <= 0 || total > MAX_ADVANTAGE {
                            return Err(format!("advantage {total} of {faction_id} is invalid"));
                        }
                        Ok(FactionAdvantage { faction_id, total })
                    })
                    .collect::<Result<_, _>>()?;
                Ok(SystemAdvantage {
                    system_id: row.system_id,
                    factions,
                })
            })
            .collect::<Result<_, String>>()?;
        Ok(Self {
            fetched_at,
            systems,
        })
    }

    fn fetched_at(&self) -> u64 {
        self.fetched_at
    }

    fn count(&self) -> usize {
        self.systems.len()
    }
}

/// 势力战争双方在每个参战星系的优势值。
#[utoipa::path(
    get,
    path = "/v1/warzone/advantage",
    responses((status = 200, description = "最近一次取到的数据，时间见 fetchedAt", body = Advantages), (status = 503, description = "还没有取到过"))
)]
pub(crate) async fn advantage(State(feed): State<Arc<Feed<Advantages>>>) -> Response {
    feed.response()
}

pub fn routes(feed: Arc<Feed<Advantages>>) -> Router {
    Router::new()
        .route("/advantage", get(advantage))
        .with_state(feed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    fn parse(body: &Value) -> Result<Advantages, String> {
        Advantages::parse(body.to_string().as_bytes(), 7)
    }

    /// 官网 2026-12-26 的真实格式，只留一个星系
    fn sample() -> Value {
        json!([{
            "solarsystemID": 30_002_057,
            "ownerFaction": 500_002,
            "occupierFaction": 500_002,
            "contestedStatus": "Contested",
            "contestedAmount": 0.0811,
            "advantage": [
                { "factionID": 500_002, "terrainAmount": 20, "dynamicAmount": 54, "totalAmount": 74 },
                { "factionID": 500_003, "terrainAmount": 10, "dynamicAmount": 75, "totalAmount": 85 }
            ]
        }])
    }

    #[test]
    fn reads_the_total_of_each_faction() {
        let data = parse(&sample()).unwrap();
        assert_eq!(
            serde_json::to_value(data).unwrap(),
            json!({ "fetchedAt": 7, "systems": [{ "systemId": 30_002_057, "factions": [
                { "factionId": 500_002, "total": 74 }, { "factionId": 500_003, "total": 85 }
            ] }] })
        );
    }

    #[test]
    fn rejects_a_changed_format() {
        assert!(parse(&json!([])).is_err());
        assert!(parse(&json!({ "systems": [] })).is_err());
        for (path, value) in [
            ("/0/solarsystemID", json!(0)),
            ("/0/advantage", json!(null)),
            ("/0/advantage/0/totalAmount", json!(101)),
            ("/0/advantage/0/totalAmount", json!(-1)),
            ("/0/advantage/0/factionID", json!("500002")),
        ] {
            let mut body = sample();
            *body.pointer_mut(path).unwrap() = value.clone();
            assert!(parse(&body).is_err(), "{path} = {value}");
        }
    }
}
