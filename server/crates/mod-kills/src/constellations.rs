//! 星系所属的星座：取自 SDE `mapSolarSystems`，每天取一次，取不到沿用上次的结果。
//!
//! 同地点活动把星座当作一个“单元”：同一个星座里的星系算同一处。虫洞星系（ID 31000000–31999999）
//! 每个单独一个单元；库里没有星座信息的星系也各自一个单元。

use std::collections::HashMap;
use std::ops::RangeInclusive;
use std::sync::Arc;

use eve_mod_sde::service::{Key, SdeService};
use serde::Deserialize;
use sqlx::Row;
use tracing::warn;

use crate::db::KillsDb;

/// 虫洞空间的星系 ID 范围。
pub const WORMHOLE_SYSTEMS: RangeInclusive<i64> = 31_000_000..=31_999_999;

/// 星系 → 星座
pub type Constellations = HashMap<i64, i64>;

/// 一个单元：星座，或单独的星系。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Unit {
    Constellation(i64),
    System(i64),
}

impl Unit {
    /// 星系所在的单元。
    pub fn of(system: i64, constellations: &Constellations) -> Self {
        match constellations.get(&system) {
            Some(&constellation) if !WORMHOLE_SYSTEMS.contains(&system) => {
                Self::Constellation(constellation)
            }
            _ => Self::System(system),
        }
    }

    pub fn id(self) -> i64 {
        match self {
            Self::Constellation(id) | Self::System(id) => id,
        }
    }

    pub fn kind(self) -> &'static str {
        match self {
            Self::Constellation(_) => "constellation",
            Self::System(_) => "system",
        }
    }

    /// 存库用的编码：星座是正数，单独的星系取负。
    pub fn code(self) -> i64 {
        match self {
            Self::Constellation(id) => id,
            Self::System(id) => -id,
        }
    }

    pub fn from_code(code: i64) -> Self {
        if code >= 0 {
            Self::Constellation(code)
        } else {
            Self::System(-code)
        }
    }
}

#[derive(Deserialize)]
struct SolarSystem {
    #[serde(rename = "solarSystemID")]
    system_id: i64,
    #[serde(rename = "constellationID")]
    constellation_id: Option<i64>,
}

pub fn parse_systems(body: &[u8]) -> Option<Vec<[i64; 2]>> {
    let mut pairs: Vec<[i64; 2]> = String::from_utf8_lossy(body)
        .lines()
        .filter_map(|line| serde_json::from_str::<SolarSystem>(line).ok())
        .filter_map(|system| Some([system.system_id, system.constellation_id?]))
        .collect();
    pairs.sort_unstable();
    pairs.dedup();
    (!pairs.is_empty()).then_some(pairs)
}

impl KillsDb {
    /// 整张替换星系 → 星座表。
    pub async fn set_constellations(&self, pairs: &[[i64; 2]]) -> Result<(), sqlx::Error> {
        self.ready().await?;
        let mut transaction = self.pool().begin_with("BEGIN IMMEDIATE").await?;
        sqlx::query("DELETE FROM kills_constellation")
            .execute(&mut *transaction)
            .await?;
        for [system, constellation] in pairs {
            sqlx::query(
                "INSERT INTO kills_constellation (system_id, constellation_id) VALUES (?,?)",
            )
            .bind(system)
            .bind(constellation)
            .execute(&mut *transaction)
            .await?;
        }
        // 单元的人数缓存按旧划分算的，作废
        sqlx::query("DELETE FROM kills_unit_stat")
            .execute(&mut *transaction)
            .await?;
        transaction.commit().await
    }

    pub async fn constellations(&self) -> Result<Constellations, sqlx::Error> {
        self.ready().await?;
        let rows = sqlx::query("SELECT system_id, constellation_id FROM kills_constellation")
            .fetch_all(self.pool())
            .await?;
        Ok(rows.iter().map(|row| (row.get(0), row.get(1))).collect())
    }
}

/// 取一次并存库；返回是否成功。
pub async fn refresh(sde: &Arc<SdeService>, db: &KillsDb) -> bool {
    let pairs = match sde
        .get(&Key::Table {
            table: "mapSolarSystems",
        })
        .await
    {
        Ok(served) => parse_systems(&served.body),
        Err(error) => {
            warn!(?error, "cannot fetch the solar systems table");
            None
        }
    };
    let Some(pairs) = pairs else { return false };
    match db.set_constellations(&pairs).await {
        Ok(()) => true,
        Err(error) => {
            warn!(%error, "cannot save the constellations");
            false
        }
    }
}
