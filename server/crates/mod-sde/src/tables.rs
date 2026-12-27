//! 允许缓存的 SDE 表。只有这里列出的表名才会被转发，其余一律拒绝，
//! 所以后端不可能被当成通用代理。

/// 可以按 id 取单条记录的表（键是整数）。
pub const RECORD_TABLES: &[&str] = &[
    "types",
    "groups",
    "categories",
    "marketGroups",
    "typeDogma",
    "dogmaEffects",
    "dogmaAttributes",
    "typeBonus",
    "typeLists",
    "typeMaterials",
    "blueprints",
    "mapSolarSystems",
    "mapRegions",
    "mapConstellations",
    "mapPlanets",
    "mapMoons",
    "mapAsteroidBelts",
    "mapStargates",
    "mapStars",
    "mapSecondarySuns",
    "graphics",
    "npcStations",
    "npcCorporations",
    "stationOperations",
    "stationServices",
    "planetSchematics",
    "factions",
];

/// 可以整表取的小表（整表 jsonl 不超过几 MB）。`types`、`typeDogma` 这类大表绝不能整表取。
pub const TABLE_TABLES: &[&str] = &[
    "categories",
    "groups",
    "marketGroups",
    "dogmaAttributes",
    "dogmaAttributeCategories",
    "dogmaUnits",
    "mapRegions",
    "mapStargates",
    "typeMaterials",
    "compressibleTypes",
    "blueprints",
    "planetSchematics",
    "factions",
];

pub fn is_record_table(name: &str) -> bool {
    RECORD_TABLES.contains(&name)
}

pub fn is_whole_table(name: &str) -> bool {
    TABLE_TABLES.contains(&name)
}

/// 记录 id：只接受不超过 10 位的纯数字。
pub fn parse_id(text: &str) -> Option<u32> {
    if text.is_empty() || text.len() > 10 || !text.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    text.parse().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_are_plain_numbers() {
        assert_eq!(parse_id("587"), Some(587));
        for bad in ["", "-1", "1.5", "5/../x", "abc", "99999999999", "٣"] {
            assert_eq!(parse_id(bad), None, "{bad}");
        }
    }

    #[test]
    fn big_tables_are_never_served_whole() {
        for big in [
            "types",
            "typeDogma",
            "mapSolarSystems",
            "mapMoons",
            "npcStations",
        ] {
            assert!(!is_whole_table(big));
        }
    }
}
