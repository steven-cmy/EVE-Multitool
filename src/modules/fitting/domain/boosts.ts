import type { ProjectedBuff } from '@eveshipfit/dogma-engine';

/**
 * 标准指挥加成：不指定是哪艘船给的，只选种类、舰船加成和有没有思维链接。
 * 按满级技能和 T2 指挥脉冲波计算，和 PyFa 的“通用指挥链”一致（见 NOTICE）。
 */

/** 满级指挥技能 */
const SKILL_MULTIPLIER = 1.5;
/** T2 指挥脉冲波比 T1 强 25% */
const TECH_MULTIPLIER = 1.25;
/** 指挥思维链接植入体 */
const MINDLINK_MULTIPLIER = 1.25;

/** 提供加成的舰船每级指挥舰技能的加成（%）；0 表示没有加成的船 */
export const LINK_STRENGTHS = [0, 1, 2, 3, 4, 5] as const;

/** 加成编号（SDE dbuffCollections）→ 弹药的基础数值 */
const BASE_VALUES: Record<number, number> = {
  10: -8,
  11: -8,
  12: 8,
  13: -8,
  14: -8,
  15: 8,
  16: 9,
  17: 9,
  18: 18,
  19: -9,
  20: -6,
  21: 12,
  22: 12,
  23: 40,
  24: -15,
  25: -15,
  26: 18,
  60: -6,
  2464: 8,
  2465: 20,
  2466: -8,
  2468: 8,
  2481: -8,
};

export interface LinkCategory {
  /** 整类加成的键 */
  key: string;
  /** 指挥脉冲波模块，界面用它的官方译名和图标 */
  typeID: number;
  links: { key: string; /** 对应的脉冲波弹药 */ typeID: number; buffs: number[] }[];
}

export const LINK_CATEGORIES: LinkCategory[] = [
  {
    key: 'shield_all',
    typeID: 42529,
    links: [
      { key: 'shield_harmonizing', typeID: 42695, buffs: [10] },
      { key: 'shield_active', typeID: 42694, buffs: [11] },
      { key: 'shield_extension', typeID: 42696, buffs: [12] },
    ],
  },
  {
    key: 'armor_all',
    typeID: 42526,
    links: [
      { key: 'armor_energizing', typeID: 42832, buffs: [13] },
      { key: 'armor_rapid', typeID: 42833, buffs: [14] },
      { key: 'armor_reinforcement', typeID: 42834, buffs: [15] },
    ],
  },
  {
    key: 'skirmish_all',
    typeID: 42530,
    links: [
      { key: 'skirmish_evasive', typeID: 42838, buffs: [20, 60] },
      { key: 'skirmish_interdiction', typeID: 42839, buffs: [21] },
      { key: 'skirmish_rapid', typeID: 42840, buffs: [22] },
    ],
  },
  {
    key: 'information_all',
    typeID: 42527,
    links: [
      { key: 'info_sensor', typeID: 42835, buffs: [16, 26] },
      { key: 'info_superiority', typeID: 42836, buffs: [17] },
      { key: 'info_hardening', typeID: 42837, buffs: [18, 19] },
    ],
  },
  {
    key: 'expedition_all',
    typeID: 89608,
    links: [
      { key: 'expedition_strength', typeID: 89612, buffs: [2464, 2468] },
      { key: 'expedition_reach', typeID: 89613, buffs: [2465] },
      { key: 'expedition_pinpointing', typeID: 89614, buffs: [2466, 2481] },
    ],
  },
  {
    key: 'mining_all',
    typeID: 42528,
    links: [
      { key: 'mining_field', typeID: 42829, buffs: [23] },
      { key: 'mining_optimization', typeID: 42830, buffs: [24] },
      { key: 'mining_preservation', typeID: 42831, buffs: [25] },
    ],
  },
];

const LINK_BUFFS = new Map<string, number[]>(
  LINK_CATEGORIES.flatMap((category) => [
    [category.key, category.links.flatMap((link) => link.buffs)] as const,
    ...category.links.map((link) => [link.key, link.buffs] as const),
  ]),
);

export const isLinkKey = (key: unknown): key is string =>
  typeof key === 'string' && LINK_BUFFS.has(key);

/** 一条标准指挥加成给出的加成；同类加成取最强由引擎处理 */
export function linkBuffs(link: {
  link: string;
  strength: number;
  mindlink: boolean;
}): ProjectedBuff[] {
  const multiplier =
    SKILL_MULTIPLIER *
    TECH_MULTIPLIER *
    (1 + (link.strength * 5) / 100) *
    (link.mindlink ? MINDLINK_MULTIPLIER : 1);
  return (LINK_BUFFS.get(link.link) ?? []).map((id) => ({
    id,
    value: BASE_VALUES[id]! * multiplier,
  }));
}
