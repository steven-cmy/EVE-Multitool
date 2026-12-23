/**
 * 生成 public/sde/wormholes.json（虫洞工具用）：虫洞星系的等级、环境效应、恒星、是否破碎，
 * 虫洞类型的质量与寿命，以及各级环境效应的数值。全部来自 SDE。
 *
 * SDE 不含固定洞，那部分是社区整理的数据，见 scripts/build-wormhole-statics.mjs。
 * 这里只做收集与整理，下载由 build-sde-index.mjs 负责。
 */

/** 虫洞空间的星系 ID 段：https://developers.eveonline.com/docs/guides/id-ranges/ */
const isWormholeSystem = (id) => id >= 31_000_000 && id < 32_000_000;

const WORMHOLE_GROUP = 988;
const BEACON_GROUP = 920;
/** 虫洞物品的属性：目标等级、寿命（分钟）、总质量、质量恢复、单次质量 */
const ATTR = { target: 1381, minutes: 1382, mass: 1383, regen: 1384, jump: 1385 };
/** 效应恒星（Secondary Sun）分组：各种效应的官方名称就是这些恒星的名称 */
const SECONDARY_SUN_GROUP = 995;
const DRIFTER_FACTION = 500024;
const POCHVEN_REGION = 10000070;
const SHATTERED = 'SHATTEREDWORMHOLE_OVERLAY';

/** 效应信标的英文名（Class 3 Wolf Rayet Effects）→ 效应键 */
const EFFECT_KEYS = {
  'Black Hole': 'blackHole',
  'Cataclysmic Variable': 'cataclysmic',
  Magnetar: 'magnetar',
  Pulsar: 'pulsar',
  'Red Giant': 'redGiant',
  'Wolf Rayet': 'wolfRayet',
  // 恒星的英文名写法和信标不同
  'Wolf-Rayet Star': 'wolfRayet',
};

const byFirst = (a, b) => a[0] - b[0];

export function createWormholesCollector() {
  /** typeID → 虫洞代码 */
  const codes = new Map();
  /** typeID → [效应键, 等级] */
  const beacons = new Map();
  const dogma = new Map();
  /** attributeID → 各语言名称 */
  const attributeNames = new Map();
  /** 效应、流浪者、波赫文的官方名称：键 → 各语言名称 */
  const terms = {};
  const systems = [];
  const constellations = new Map();
  const regions = new Map();
  /** solarSystemID → 效应信标 typeID */
  const beaconOf = new Map();
  /** solarSystemID → 恒星 typeID */
  const starOf = new Map();

  return {
    addType(record) {
      const name = record.name?.en ?? '';
      if (record.groupID === WORMHOLE_GROUP) {
        // 只要正式的虫洞代码，跳过 QA 测试用的
        const code = /^Wormhole ([A-Z]\d{3})$/.exec(name)?.[1];
        if (code) codes.set(record.typeID, code);
      } else if (record.groupID === SECONDARY_SUN_GROUP) {
        if (EFFECT_KEYS[name]) terms[EFFECT_KEYS[name]] = record.name;
      } else if (record.groupID === BEACON_GROUP) {
        const match = /^Class (\d) (.+) Effects$/.exec(name);
        const key = match && EFFECT_KEYS[match[2]];
        if (key) beacons.set(record.typeID, [key, Number(match[1])]);
      }
    },
    addAttribute(record) {
      if (record.displayName) attributeNames.set(record.attributeID, record.displayName);
    },
    addDogma(record) {
      if (codes.has(record.typeID) || beacons.has(record.typeID)) {
        dogma.set(record.typeID, record.dogmaAttributes ?? []);
      }
    },
    addSystem(record) {
      if (isWormholeSystem(record.solarSystemID)) systems.push(record);
    },
    addConstellation(record) {
      constellations.set(record.constellationID, record);
    },
    addFaction(record) {
      if (record.factionID === DRIFTER_FACTION && record.name) terms.drifter = record.name;
    },
    addRegion(record) {
      if (record.regionID === POCHVEN_REGION && record.name) terms.pochven = record.name;
      regions.set(record.regionID, record);
    },
    addSecondarySun(record) {
      if (record.effectBeaconTypeID) beaconOf.set(record.solarSystemID, record.effectBeaconTypeID);
    },
    addStar(record) {
      if (isWormholeSystem(record.solarSystemID)) starOf.set(record.solarSystemID, record.typeID);
    },
    finish() {
      const usedConstellations = new Set(systems.map((s) => s.constellationID));
      const usedAttributes = new Set(
        [...beacons.keys()].flatMap((id) => (dogma.get(id) ?? []).map((a) => a.attributeID)),
      );
      const usedRegions = new Set(systems.map((s) => s.regionID));
      /** 代码 → 类型；同一代码有多个物品（J244、C729、F216）时取最小的 typeID */
      const types = new Map();
      for (const [typeID, code] of [...codes].sort(byFirst)) {
        if (types.has(code)) continue;
        const values = new Map((dogma.get(typeID) ?? []).map((a) => [a.attributeID, a.value]));
        types.set(code, [
          code,
          typeID,
          values.get(ATTR.target) ?? 0,
          values.get(ATTR.minutes) ?? 0,
          values.get(ATTR.mass) ?? 0,
          values.get(ATTR.jump) ?? 0,
          values.get(ATTR.regen) ?? 0,
        ]);
      }
      /** 名称因语言而异的星系（席拉和流浪者虫洞）；J 开头的各语言都一样 */
      const names = Object.fromEntries(
        systems
          .filter((s) => new Set(Object.values(s.name ?? {})).size > 1)
          .map((s) => [s.solarSystemID, s.name]),
      );
      return {
        names,
        terms,
        // 等级：星系自己写了就用自己的（流浪者虫洞），否则沿用星域的
        systems: systems
          .map((s) => [
            s.solarSystemID,
            s.name?.en ?? String(s.solarSystemID),
            s.wormholeClassID ??
              constellations.get(s.constellationID)?.wormholeClassID ??
              regions.get(s.regionID)?.wormholeClassID ??
              0,
            beaconOf.get(s.solarSystemID) ?? 0,
            s.visualEffect === SHATTERED ? 1 : 0,
            s.constellationID,
            starOf.get(s.solarSystemID) ?? 0,
          ])
          .sort(byFirst),
        constellations: [...usedConstellations]
          .map((id) => [
            id,
            constellations.get(id)?.name?.en ?? String(id),
            constellations.get(id)?.regionID ?? 0,
          ])
          .sort(byFirst),
        regions: [...usedRegions]
          .map((id) => [id, regions.get(id)?.name?.en ?? String(id)])
          .sort(byFirst),
        types: [...types.values()],
        attributes: [...usedAttributes]
          .filter((id) => attributeNames.has(id))
          .map((id) => [id, attributeNames.get(id)])
          .sort(byFirst),
        effects: [...beacons]
          .map(([typeID, [key, level]]) => [
            typeID,
            key,
            level,
            (dogma.get(typeID) ?? []).map((a) => [a.attributeID, a.value]),
          ])
          .sort(byFirst),
      };
    },
  };
}
