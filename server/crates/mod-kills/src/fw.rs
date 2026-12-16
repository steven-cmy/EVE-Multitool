//! 势力战争数据：敌对对子取自 ESI `GET /fw/wars/`，民兵军团取自 SDE `factions` 表。
//! 每天取一次，取不到沿用上次的结果。

use std::collections::BTreeMap;
use std::sync::Arc;

use eve_mod_esi::client::UpstreamClient;
use eve_mod_sde::service::{Key, SdeService};
use serde::{Deserialize, Serialize};
use tracing::warn;
use utoipa::ToSchema;

use crate::db::KillsDb;
use crate::time::format_iso;

pub const WARS_KEY: &str = "fw_wars";
pub const MILITIA_KEY: &str = "fw_militia";

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FactionWarfare {
    /// 有向敌对对子 `[势力, 敌对势力]`
    pub wars: Vec<[i64; 2]>,
    /// 势力 ID → 民兵军团 ID
    pub militia: BTreeMap<String, i64>,
    /// 两份数据里较旧那份的取得时间
    pub fetched_at: String,
}

#[derive(Deserialize)]
struct War {
    faction_id: i64,
    against_id: i64,
}

#[derive(Deserialize)]
struct SdeFaction {
    #[serde(rename = "factionID", alias = "_key")]
    faction_id: i64,
    #[serde(rename = "militiaCorporationID")]
    militia_corporation_id: Option<i64>,
}

pub fn parse_wars(body: &[u8]) -> Option<Vec<[i64; 2]>> {
    let wars: Vec<War> = serde_json::from_slice(body).ok()?;
    let mut pairs: Vec<[i64; 2]> = wars
        .into_iter()
        .map(|war| [war.faction_id, war.against_id])
        .collect();
    pairs.sort_unstable();
    (!pairs.is_empty()).then_some(pairs)
}

pub fn parse_militia(body: &[u8]) -> Option<BTreeMap<String, i64>> {
    let militia: BTreeMap<String, i64> = String::from_utf8_lossy(body)
        .lines()
        .filter_map(|line| serde_json::from_str::<SdeFaction>(line).ok())
        .filter_map(|faction| {
            Some((
                faction.faction_id.to_string(),
                faction.militia_corporation_id?,
            ))
        })
        .collect();
    (!militia.is_empty()).then_some(militia)
}

/// 取一次两份数据，取到哪份存哪份；返回是否两份都取到了。
pub async fn refresh(esi: &UpstreamClient, sde: &Arc<SdeService>, db: &KillsDb, now: i64) -> bool {
    let wars = match esi.get("/fw/wars/").await {
        Ok(upstream) => parse_wars(&upstream.body),
        Err(error) => {
            warn!(%error, "cannot fetch faction wars");
            None
        }
    };
    let militia = match sde.get(&Key::Table { table: "factions" }).await {
        Ok(served) => parse_militia(&served.body),
        Err(error) => {
            warn!(?error, "cannot fetch the factions table");
            None
        }
    };
    let complete = wars.is_some() && militia.is_some();
    let found = [
        (
            WARS_KEY,
            wars.and_then(|wars| serde_json::to_string(&wars).ok()),
        ),
        (
            MILITIA_KEY,
            militia.and_then(|militia| serde_json::to_string(&militia).ok()),
        ),
    ];
    for (key, value) in found {
        let Some(value) = value else { continue };
        if let Err(error) = db.set_doc(key, &value, now).await {
            warn!(%error, key, "cannot save faction warfare data");
        }
    }
    complete
}

/// 库里存的结果；一份都还没有时返回 None。
pub async fn stored(db: &KillsDb) -> Result<Option<FactionWarfare>, sqlx::Error> {
    let wars = db.doc(WARS_KEY).await?;
    let militia = db.doc(MILITIA_KEY).await?;
    let oldest = [&wars, &militia]
        .into_iter()
        .flatten()
        .map(|(_, at)| *at)
        .min();
    let Some(oldest) = oldest else {
        return Ok(None);
    };
    Ok(Some(FactionWarfare {
        wars: wars
            .and_then(|(text, _)| serde_json::from_str(&text).ok())
            .unwrap_or_default(),
        militia: militia
            .and_then(|(text, _)| serde_json::from_str(&text).ok())
            .unwrap_or_default(),
        fetched_at: format_iso(oldest),
    }))
}
