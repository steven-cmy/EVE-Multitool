/**
 * 生成 public/sde/starbases.json（母星工具用）：控制塔、其他母星建筑和燃料表。全部来自 SDE。
 * 这里只做收集与整理，下载由 build-sde-index.mjs 负责。
 */

const STARBASE_CATEGORY = 23;
const CONTROL_TOWER_GROUP = 365;
/** controlTowerResources 的 purpose：1 是平时在线消耗，4 是增强时消耗 */
const PURPOSE = { online: 1, reinforced: 4 };
const ATTR = {
  hull: 9,
  powerOutput: 11,
  power: 30,
  cpuOutput: 48,
  cpu: 50,
  shield: 263,
  armor: 265,
  /** 控制塔尺寸：1 小、2 中、3 大 */
  size: 1031,
  securityMax: 1032,
  /** 锶包合物舱容量（普通燃料舱是物品自带的 capacity） */
  strontiumBay: 1233,
  securityMin: 1946,
};
/** 电磁、热能、动能、爆炸：控制塔护盾的承伤比例，以及强化阵列的倍率 */
const SHIELD_RESONANCE = [271, 274, 273, 272];
const RESONANCE_MULTIPLIER = [133, 130, 131, 132];

export function createStarbasesCollector() {
  /** groupID → 各语言名称 */
  const groups = new Map();
  const types = new Map();
  const dogma = new Map();
  /** 全部已发布物品的体积；燃料属于别的分类，读到燃料表时才知道要哪些 */
  const volumes = new Map();
  /** typeID → 燃料表 */
  const resources = new Map();

  return {
    addGroup(record) {
      if (record.categoryID === STARBASE_CATEGORY) groups.set(record.groupID, record.name ?? {});
    },
    /** 要在 addGroup 之后调用 */
    addType(record) {
      if (record.published !== true) return;
      volumes.set(record.typeID, record.volume ?? 0);
      if (groups.has(record.groupID)) types.set(record.typeID, record);
    },
    addDogma(record) {
      if (types.has(record.typeID)) {
        dogma.set(
          record.typeID,
          new Map((record.dogmaAttributes ?? []).map((a) => [a.attributeID, a.value])),
        );
      }
    },
    addResources(record) {
      if (types.has(record.typeID)) resources.set(record.typeID, record.resources ?? []);
    },
    finish() {
      const towers = [];
      const structures = [];
      const usedVolumes = {};
      const fuelOf = (row) => {
        usedVolumes[row.resourceTypeID] = volumes.get(row.resourceTypeID) ?? 0;
        return { typeID: row.resourceTypeID, perHour: row.quantity };
      };
      for (const [typeID, record] of [...types].sort((a, b) => a[0] - b[0])) {
        const values = dogma.get(typeID) ?? new Map();
        const get = (id, fallback = 0) => values.get(id) ?? fallback;
        if (record.groupID !== CONTROL_TOWER_GROUP) {
          const multipliers = RESONANCE_MULTIPLIER.map((id) => get(id, 1));
          structures.push({
            typeID,
            groupID: record.groupID,
            cpu: get(ATTR.cpu),
            power: get(ATTR.power),
            ...(values.has(ATTR.securityMax) ? { securityMax: get(ATTR.securityMax) } : {}),
            ...(values.has(ATTR.securityMin) ? { securityMin: get(ATTR.securityMin) } : {}),
            ...(multipliers.some((value) => value !== 1) ? { resonance: multipliers } : {}),
          });
          continue;
        }
        const rows = resources.get(typeID) ?? [];
        const online = rows.filter((row) => row.purpose === PURPOSE.online);
        const fuel = online.find((row) => !row.factionID);
        const strontium = rows.find((row) => row.purpose === PURPOSE.reinforced);
        // 没有燃料表的控制塔算不了消耗，不收
        if (!fuel || !strontium) continue;
        towers.push({
          typeID,
          size: get(ATTR.size),
          cpu: get(ATTR.cpuOutput),
          power: get(ATTR.powerOutput),
          shield: get(ATTR.shield),
          armor: get(ATTR.armor),
          hull: get(ATTR.hull),
          resonance: SHIELD_RESONANCE.map((id) => get(id, 1)),
          fuelBay: record.capacity ?? 0,
          strontiumBay: get(ATTR.strontiumBay),
          fuel: fuelOf(fuel),
          strontium: fuelOf(strontium),
          /** 只有在这个势力的主权星系、安全等级不低于 minSecurity 时才消耗的宪章 */
          charters: online
            .filter((row) => row.factionID)
            .map((row) => ({
              ...fuelOf(row),
              factionID: row.factionID,
              minSecurity: row.minSecurityLevel ?? 0,
            }))
            .sort((a, b) => a.factionID - b.factionID),
        });
      }
      const usedGroups = new Set(structures.map((row) => row.groupID));
      return {
        groups: Object.fromEntries([...groups].filter(([id]) => usedGroups.has(id))),
        towers,
        structures,
        volumes: usedVolumes,
      };
    },
  };
}
