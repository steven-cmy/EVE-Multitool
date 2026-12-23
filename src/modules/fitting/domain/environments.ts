import type { ProjectedBuff, ProjectedEffect } from '@eveshipfit/dogma-engine';

/**
 * 所在星系或场景对舰船的影响：虫洞天象、超阈限风暴、深渊天气和云团、入侵等。
 *
 * 数值来自 SDE 里对应的“效果光束”类型，由引擎的 beacon() 读出。少数几种 SDE 里只有类型、
 * 没有写明数值（游戏服务器上才有），用 HARDCODED 里的数值补上。
 */

export interface EnvironmentOption {
  typeID: number;
  /** 物品名表里没有这个类型时，用翻译文件里收录的官方名字（键是 typeID） */
  nameID?: number;
  /** 接在名字后面区分强度，例如深渊天气的 30% / 50% / 70% */
  strength?: number;
}

export interface EnvironmentGroup {
  key: 'wormhole' | 'storm' | 'weather' | 'cloud' | 'incursion' | 'other';
  /** 写了同一个值的几组合起来只能选一个（例如虫洞、风暴和深渊不会同时出现）；不写就可以多选 */
  exclusive?: string;
  options: EnvironmentOption[];
}

const plain = (ids: number[]): EnvironmentOption[] => ids.map((typeID) => ({ typeID }));
const named = (ids: number[]): EnvironmentOption[] =>
  ids.map((typeID) => ({ typeID, nameID: typeID }));
const weather = (nameID: number, ids: [number, number, number]): EnvironmentOption[] =>
  ids.map((typeID, index) => ({ typeID, nameID, strength: [30, 50, 70][index] }));

export const ENVIRONMENT_GROUPS: EnvironmentGroup[] = [
  {
    key: 'wormhole',
    exclusive: 'space',
    // 每行一种天象，依次是一类到六类
    options: plain([
      ...[30845, 30850, 30851, 30852, 30853, 30854],
      ...[30846, 30880, 30881, 30884, 30883, 30882],
      ...[30847, 30860, 30861, 30862, 30863, 30864],
      ...[30844, 30865, 30866, 30867, 30868, 30869],
      ...[30848, 30870, 30871, 30872, 30873, 30874],
      ...[30849, 30875, 30876, 30877, 30878, 30879],
    ]),
  },
  {
    key: 'storm',
    exclusive: 'space',
    options: plain([56064, 56057, 56058, 56059, 56060, 56061, 56062, 56063, 56997, 56967]),
  },
  {
    key: 'weather',
    exclusive: 'space',
    options: [
      ...weather(47865, [47381, 47382, 47383]),
      ...weather(47863, [47378, 47379, 47380]),
      ...weather(47862, [47384, 47385, 47386]),
      ...weather(47866, [47387, 47388, 47389]),
      ...weather(47864, [47390, 47391, 47392]),
    ],
  },
  {
    key: 'cloud',
    options: named([47439, 47440, 47441, 47436, 47467, 47468, 47620, 47472, 47473]),
  },
  {
    key: 'incursion',
    exclusive: 'incursion',
    options: [
      ...plain([3069, 3493, 3494, 35799, 35800, 35801, 35802, 35803, 35804, 87294]),
      ...named([87177, 87164]),
    ],
  },
  {
    key: 'other',
    options: [...plain([87950, 87949, 87951, 87815, 74002, 79839]), ...named([92609, 95625])],
  },
];

/** SDE 没有写明数值的几种，数值取自 PyFa（加成编号 → 数值） */
const HARDCODED: Record<number, Record<number, number>> = {
  79839: { 2405: 10 },
  87164: { 2534: -50, 2535: -30, 2538: 30, 2539: 30 },
  87177: { 2534: -50, 2538: 15, 2539: 15 },
  87815: { 2433: 5, 2434: 10, 2441: 5 },
  87949: { 2442: 5, 2435: 5, 2436: 10 },
  87950: { 2437: -25, 2438: 25 },
  87951: { 2440: 2, 2439: 25 },
  92609: { 2544: 20 },
  95625: { 2545: 500 },
};

export const hardcodedBuffs = (typeID: number): ProjectedBuff[] =>
  Object.entries(HARDCODED[typeID] ?? {}).map(([id, value]) => ({ id: Number(id), value }));

/**
 * 入侵的效果（4728）在游戏里写在代码里，SDE 没有修正器。按 PyFa 的做法拆成作用相同的天象效果：
 * [天象效果, 它读的属性, 用哪一类数值]
 */
const INCURSION_EFFECT = 4728;
const INCURSION_PARTS: [number, number, 'armor' | 'shield' | 'damage'][] = [
  [3996, 1465, 'armor'],
  [3997, 1468, 'armor'],
  [3998, 1466, 'armor'],
  [3999, 1467, 'armor'],
  [4135, 1489, 'shield'],
  [4136, 1490, 'shield'],
  [4137, 1491, 'shield'],
  [4138, 1492, 'shield'],
  // 炮台、导弹的四种伤害、无人机
  [4016, 1482, 'damage'],
  [4017, 1482, 'damage'],
  [4018, 1482, 'damage'],
  [4019, 1482, 'damage'],
  [4020, 1482, 'damage'],
  [4021, 1482, 'damage'],
  // 立体炸弹的四种伤害
  [4046, 1488, 'damage'],
  [4047, 1488, 'damage'],
  [4048, 1488, 'damage'],
  [4049, 1488, 'damage'],
];
/** 入侵类型上的数值：[装甲抗性, 护盾抗性, 伤害]，百分比 */
const INCURSION: Record<number, [number, number, number]> = {
  3069: [10, 10, -10],
  3493: [25, 25, -25],
  3494: [50, 50, -50],
  35799: [-30, -15, 30],
  35800: [-20, -10, 20],
  35801: [-10, -5, 10],
  35802: [10, 5, -10],
  35803: [20, 10, -20],
  35804: [30, 15, -30],
};
/** 是不是上面拆出来的入侵效果（PyFa 不给它们算叠加惩罚） */
export const isIncursionPart = (typeID: number, effectID: number): boolean =>
  typeID in INCURSION && INCURSION_PARTS.some(([id]) => id === effectID);

/** 引擎读不出数值的入侵效果，换成上面拆开的几种；其余效果原样返回 */
export function expandEffects(effects: ProjectedEffect[]): ProjectedEffect[] {
  return effects.flatMap((effect) => {
    const values = INCURSION[effect.type_id];
    if (effect.effect_id !== INCURSION_EFFECT || !values) {
      return [effect];
    }
    const [armor, shield, damage] = values;
    const amount = { armor, shield, damage: 1 + damage / 100 };
    return INCURSION_PARTS.map(([effect_id, attribute, kind]) => ({
      type_id: effect.type_id,
      effect_id,
      attributes: new Map([[attribute, amount[kind]]]),
    }));
  });
}

const GROUP_OF = new Map(
  ENVIRONMENT_GROUPS.flatMap((group) =>
    group.options.map((option) => [option.typeID, group] as const),
  ),
);

export const isEnvironment = (typeID: unknown): typeID is number =>
  typeof typeID === 'number' && GROUP_OF.has(typeID);

/** 选中新的环境后的列表：同组只能选一个的，后选的换掉先选的 */
export function settleEnvironments(typeIDs: number[]): number[] {
  const unique = [...new Set(typeIDs)].filter(isEnvironment);
  return unique.filter((typeID, index) => {
    const { exclusive } = GROUP_OF.get(typeID)!;
    return !(
      exclusive &&
      unique.slice(index + 1).some((later) => GROUP_OF.get(later)?.exclusive === exclusive)
    );
  });
}
