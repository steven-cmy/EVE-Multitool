/**
 * 副本里的怪的数值，全部来自 SDE 的 typeDogma：dungeon-npcs.json，只含 wiki 上配到的怪和全部炮台。
 *
 * 距离、几率、持续时间用哪个属性，看效果记录自己写的；强度用哪个属性，效果记录多半没写，列在 ABILITIES。
 * 效果的几率属性是 0 的，等于没有这个能力。
 */

import fs from 'node:fs';

/** wiki 上整理出来的怪（scripts/dungeon-wiki/build.mjs 生成），这里只看里面有哪些编号 */
const SPAWNS = new URL('../src/modules/dungeon/data/spawns.json', import.meta.url);
export const readSpawns = () => JSON.parse(fs.readFileSync(SPAWNS, 'utf8'));
/** 副本 → wiki 页面里这一版的标题 */
export const titlesOf = ({ dungeons }) =>
  new Map(
    Object.entries(dungeons).flatMap(([id, { title }]) => (title ? [[Number(id), title]] : [])),
  );

const ENTITY = 11;
const CHARGE = 8;

/** 能力 → { 新旧两套 AI 的效果编号：强度属性（按先后显示，取有的） } */
export const ABILITIES = {
  scram: { 5928: [105], 6745: [2509] },
  disrupt: { 563: [105], 3713: [105], 39: [105], 6744: [2510] },
  web: { 575: [20], 3714: [20], 6743: [20] },
  neut: { 6691: [97], 6756: [97], 6187: [97] },
  nos: { 6882: [90] },
  paint: { 1879: [554], 6754: [554] },
  damp: { 1878: [237, 565], 6755: [309, 566] },
  track: { 6846: [767, 351, 349], 6747: [767, 351, 349] },
  guide: { 6746: [847, 848, 547, 596] },
  ecm: { 6695: [238, 239, 240, 241], 6757: [238, 239, 240, 241], 3710: [238, 239, 240, 241] },
  armor: { 3852: [1455], 6165: [1455], 6741: [2494] },
  shield: { 3855: [1460], 6742: [2498] },
};
/** 旧的感应抑制写的是倍数（0.85），和新的一样换成百分比 */
const OLD_DAMP = '1878';
const GUNS = [10, 6995];
const MISSILE = 569;
/** 周期比一小时还长的炮等于不开火（有的怪写 20,000,000） */
const NEVER = 3600e3;
/** 四种伤害、三层抗性，都按电磁、热能、动能、爆炸的次序 */
const DAMAGE = [114, 118, 117, 116];
const RESISTS = [
  [271, 274, 273, 272],
  [267, 270, 269, 268],
  [113, 110, 109, 111],
];
const HP = [263, 265, 9];

const round = (value, digits = 2) => Number(value.toFixed(digits));

/** `dogma`：{ attributes: Map, effects: Set }；`effects`、`defaults` 是 SDE 的两张表；`missileOf(typeID)` 给出导弹的 dogma */
export function npcStats({ attributes, effects: own }, { effects, defaults, dogmaOf }) {
  const get = (id) => attributes.get(id) ?? 0;
  const orDefault = (id) => attributes.get(id) ?? defaults.get(id) ?? 0;
  const out = {
    hp: HP.map(get),
    /** 抗性（百分比）；没有写的是 0% */
    resists: RESISTS.map((ids) => ids.map((id) => round(100 * (1 - (attributes.get(id) ?? 1)), 1))),
    bounty: get(481),
    security: get(252),
    signature: get(552),
    speed: get(37),
    orbitSpeed: get(508),
    orbit: get(416),
    engage: get(247),
  };
  const gun = GUNS.find((id) => own.has(id));
  const shot = DAMAGE.map((id) => get(id) * (attributes.get(64) ?? 1));
  const cycle = get(51);
  if (gun && cycle > 0 && cycle < NEVER && shot.some(Boolean)) {
    out.gun = {
      range: [get(54), gun === 6995 ? 0 : get(158)],
      shot: shot.map((value) => round(value)),
      cycle: round(cycle, 0),
      // 分解炮台越打越疼：最高是起始的几倍
      ...(gun === 6995 && get(2734) > 0 && { ramp: round(1 + get(2734), 3) }),
    };
  }
  const missile = own.has(MISSILE) && dogmaOf(get(507))?.attributes;
  if (missile && get(506) > 0) {
    const shots = DAMAGE.map((id) => (missile.get(id) ?? 0) * (attributes.get(212) ?? 1));
    const speed = (missile.get(37) ?? 0) * (attributes.get(645) ?? 1);
    const flight = ((missile.get(281) ?? 0) * (attributes.get(646) ?? 1)) / 1000;
    if (shots.some(Boolean))
      out.missile = {
        type: get(507),
        range: Math.round(speed * flight),
        shot: shots.map((value) => round(value)),
        cycle: round(get(506), 0),
        speed: Math.round(speed),
      };
  }
  for (const [code, variants] of Object.entries(ABILITIES)) {
    const id = Object.keys(variants).find((key) => own.has(Number(key)));
    const effect = id && effects.get(Number(id));
    if (!effect) continue;
    const chanceID = effect.npcUsageChanceAttributeID ?? effect.npcActivationChanceAttributeID;
    const chance = chanceID ? Math.min(1, orDefault(chanceID)) : undefined;
    if (chance === 0) continue;
    const strength = variants[id].map((attribute) =>
      round(id === OLD_DAMP ? 100 * (get(attribute) - 1) : get(attribute)),
    );
    const [range, falloff, duration] = ['range', 'falloff', 'duration'].map((key) =>
      Math.round(get(effect[`${key}AttributeID`])),
    );
    out.abilities ??= {};
    out.abilities[code] = {
      ...(strength.some(Boolean) && { strength }),
      ...(range && { range }),
      ...(falloff && { falloff }),
      ...(duration && { cycle: duration }),
      ...(chance !== undefined && { chance: round(chance, 3) }),
      // 目标的哪项抗性能减轻它；没有写的减不了
      ...(effect.resistanceAttributeID && { resist: effect.resistanceAttributeID }),
    };
  }
  return out;
}

/** 从 spawns.json 里找出全部要的编号：怪，和掉落里提到的物品（只要名字） */
export function typesInSpawns({ dungeons = {}, kinds = [] }) {
  const npcs = new Set();
  const items = new Set(kinds.flatMap(({ types }) => types));
  const drops = (list = []) =>
    list.forEach(({ types = [] }) => types.forEach((id) => items.add(id)));
  for (const { groups, boxes = [] } of Object.values(dungeons)) {
    for (const { rats } of groups) {
      for (const rat of rats) {
        (rat.types ?? []).flat().forEach((id) => npcs.add(id));
        drops(rat.drops);
      }
    }
    boxes.forEach((box) => drops(box.drops));
  }
  return { npcs, items };
}

export function createNpcsCollector(spawns) {
  const { npcs, items } = typesInSpawns(spawns);
  const types = new Map();
  const dogma = new Map();
  const defaults = new Map();
  const effects = new Map();
  const sentries = new Set();
  const markets = new Map();
  /** 掉落的物品 → 市场分组；种类多的一类按它分段列出 */
  const marketOf = new Map();
  /** 市场分组的第二级，例如“舰船装备”下面的“护盾” */
  const sectionOf = (id) => {
    let group = markets.get(marketOf.get(id));
    while (markets.get(markets.get(group?.parentGroupID)?.parentGroupID))
      group = markets.get(group.parentGroupID);
    return group;
  };
  /** 炮台的三个物品组 */
  const isSentry = (group) => group === 99 || group === 180 || group === 383;
  return {
    addEffect: (record) => effects.set(record.effectID, record),
    addAttribute: (record) => defaults.set(record.attributeID, record.defaultValue),
    addMarketGroup: (record) => markets.set(record.marketGroupID, record),
    addType({ typeID, groupID, marketGroupID, name = {} }, category) {
      if (items.has(typeID) && marketGroupID) marketOf.set(typeID, marketGroupID);
      if (category === ENTITY || category === CHARGE || items.has(typeID))
        types.set(typeID, { category, name });
      if (isSentry(groupID)) sentries.add(typeID);
    },
    addDogma({ typeID, dogmaAttributes = [], dogmaEffects = [] }) {
      const category = types.get(typeID)?.category;
      if (category !== ENTITY && category !== CHARGE) return;
      dogma.set(typeID, {
        attributes: new Map(dogmaAttributes.map(({ attributeID, value }) => [attributeID, value])),
        effects: new Set(dogmaEffects.map(({ effectID }) => effectID)),
      });
    },
    finish() {
      const wanted = new Set([...npcs, ...sentries]);
      const out = { npcs: {}, names: {}, sections: [] };
      for (const id of [...wanted].sort((a, b) => a - b)) {
        if (!types.has(id)) continue;
        out.names[id] = shortNames(types.get(id).name);
        if (dogma.has(id))
          out.npcs[id] = npcStats(dogma.get(id), {
            effects,
            defaults,
            dogmaOf: (type) => dogma.get(type),
          });
      }
      for (const id of items) if (types.has(id)) out.names[id] = shortNames(types.get(id).name);
      const sections = new Map();
      for (const id of new Set((spawns.kinds ?? []).flatMap(({ types: ids }) => ids))) {
        const section = sectionOf(id);
        if (section?.name) sections.set(section, [...(sections.get(section) ?? []), id]);
      }
      out.sections = [...sections]
        .sort(([a], [b]) => (a.name.en < b.name.en ? -1 : 1))
        .map(([{ name }, ids]) => [shortNames(name), ids]);
      return out;
    },
  };
}

/** 和英文一样的译名不重复写 */
const shortNames = (name) =>
  Object.fromEntries(
    Object.entries(name).filter(([lang, text]) => text && (lang === 'en' || text !== name.en)),
  );
