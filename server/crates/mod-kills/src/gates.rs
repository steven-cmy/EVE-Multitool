//! 星门连接图：取自 SDE `mapStargates`，只存无向边的星系对。每天取一次，取不到沿用上次的结果。

use std::collections::{BTreeSet, HashMap, HashSet};
use std::sync::Arc;

use eve_mod_sde::service::{Key, SdeService};
use serde::Deserialize;
use tracing::warn;

use crate::db::KillsDb;

pub const GATES_KEY: &str = "stargates";

/// 星系 → 有星门直达的星系
pub type GateGraph = HashMap<i64, Vec<i64>>;

#[derive(Deserialize)]
struct Stargate {
    #[serde(rename = "solarSystemID")]
    system_id: i64,
    destination: Destination,
}

#[derive(Deserialize)]
struct Destination {
    #[serde(rename = "solarSystemID")]
    system_id: i64,
}

pub fn parse_gates(body: &[u8]) -> Option<Vec<[i64; 2]>> {
    let edges: BTreeSet<[i64; 2]> = String::from_utf8_lossy(body)
        .lines()
        .filter_map(|line| serde_json::from_str::<Stargate>(line).ok())
        .map(|gate| {
            let (a, b) = (gate.system_id, gate.destination.system_id);
            [a.min(b), a.max(b)]
        })
        .filter(|[a, b]| a != b)
        .collect();
    (!edges.is_empty()).then(|| edges.into_iter().collect())
}

/// 取一次并存库；返回是否成功。
pub async fn refresh(sde: &Arc<SdeService>, db: &KillsDb, now: i64) -> bool {
    let edges = match sde
        .get(&Key::Table {
            table: "mapStargates",
        })
        .await
    {
        Ok(served) => parse_gates(&served.body),
        Err(error) => {
            warn!(?error, "cannot fetch the stargates table");
            None
        }
    };
    let Some(text) = edges.and_then(|edges| serde_json::to_string(&edges).ok()) else {
        return false;
    };
    match db.set_doc(GATES_KEY, &text, now).await {
        Ok(()) => true,
        Err(error) => {
            warn!(%error, "cannot save the stargates table");
            false
        }
    }
}

/// 库里存的图；还没取到过时是空图（每个星系各自一块）。
pub async fn stored(db: &KillsDb) -> Result<GateGraph, sqlx::Error> {
    let edges: Vec<[i64; 2]> = db
        .doc(GATES_KEY)
        .await?
        .and_then(|(text, _)| serde_json::from_str(&text).ok())
        .unwrap_or_default();
    let mut graph = GateGraph::new();
    for [a, b] in edges {
        graph.entry(a).or_default().push(b);
        graph.entry(b).or_default().push(a);
    }
    Ok(graph)
}

/// 把一组星系按“星门直接相连”分成连通块（只走组内的星系）；块内和块间都按星系 id 排序。
pub fn areas(systems: impl IntoIterator<Item = i64>, graph: &GateGraph) -> Vec<Vec<i64>> {
    let mut left: HashSet<i64> = systems.into_iter().collect();
    let mut ordered: Vec<i64> = left.iter().copied().collect();
    ordered.sort_unstable();
    let mut found = Vec::new();
    for start in ordered {
        if !left.remove(&start) {
            continue;
        }
        let mut area = vec![start];
        let mut next = 0;
        while next < area.len() {
            for &other in graph.get(&area[next]).into_iter().flatten() {
                if left.remove(&other) {
                    area.push(other);
                }
            }
            next += 1;
        }
        area.sort_unstable();
        found.push(area);
    }
    found
}
