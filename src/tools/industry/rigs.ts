/**
 * 制造用的 Upwell 工程改装件（Standup M/L/XL-Set … Manufacturing Efficiency）。纯数据与计算，无 Vue 依赖。
 *
 * 数值全部读 SDE（见 api/sde/industry.ts 的 getRigBonuses）：
 *  - 2593 时间加成 %、2594 材料加成 %、2595 费用加成 %（均为负数）
 *  - 2355 / 2356 / 2357 高安 / 低安 / 零安放大倍数（SDE 里 1 / 1.9 / 2.1）
 *  - 1547 改装件尺寸（2 = M，3 = L，4 = XL；建筑只能装同尺寸）、1153 校准值，建筑 1132 校准上限
 *
 * 这里只维护“改装件组 → 适用产物”的映射。SDE 里没有这张表（效果 6814 等只把加成写到建筑的
 * “中型舰船制造材料系数”之类的属性上，具体哪个产物用哪个属性是游戏服务端的逻辑），
 * 所以映射按改装件组名推断，登记为「估算」（formulaSources：manufacturing.rigApplicability）。
 *
 * 叠加：多个改装件的系数相乘，不做叠加惩罚（只有适用于该产物的改装件才计入）。
 */

import type { SecurityClass } from '../blueprints/science';

export const MAX_MANUFACTURING_RIGS = 3;

/** 建筑改装件尺寸（SDE 属性 1547）与校准上限（建筑属性 1132）的后备值 */
export const RIG_SIZE_ATTRIBUTE = 1547;
export const RIG_CALIBRATION_COST_ATTRIBUTE = 1153;
export const STRUCTURE_CALIBRATION_ATTRIBUTE = 1132;
export const STRUCTURE_RIG_SIZE_FALLBACK = { raitaru: 2, azbel: 3, sotiyo: 4 } as const;
export const STRUCTURE_CALIBRATION_FALLBACK = { raitaru: 400, azbel: 400, sotiyo: 400 } as const;

export type ShipSize = 'small' | 'medium' | 'large' | 'capital';

/**
 * 舰船组 → 尺寸。按游戏里船体的体型归类；工业舰 / 采矿舰（Hauler、Mining Barge 等）归入中型是推断，
 * 没有游戏内数据核对。
 */
export const SHIP_GROUP_SIZE: Readonly<Record<number, ShipSize>> = {
  // small：护卫舰、驱逐舰及其衍生
  25: 'small', 237: 'small', 31: 'small', 324: 'small', 420: 'small', 541: 'small', 830: 'small',
  831: 'small', 834: 'small', 893: 'small', 1022: 'small', 1283: 'small', 1305: 'small',
  1527: 'small', 1534: 'small',
  // medium：巡洋舰、战列巡洋舰及衍生，工业类
  26: 'medium', 358: 'medium', 419: 'medium', 1201: 'medium', 540: 'medium', 894: 'medium',
  906: 'medium', 833: 'medium', 832: 'medium', 963: 'medium', 1972: 'medium', 28: 'medium',
  380: 'medium', 463: 'medium', 543: 'medium', 941: 'medium', 1202: 'medium', 4902: 'medium',
  // large：战列舰及衍生
  27: 'large', 381: 'large', 898: 'large', 900: 'large',
  // capital：旗舰、超旗、泰坦、货舰
  485: 'capital', 547: 'capital', 659: 'capital', 30: 'capital', 513: 'capital', 902: 'capital',
  883: 'capital', 1538: 'capital', 4594: 'capital', 5120: 'capital',
};

/** T2 / T3 视为“高级”舰船，其余（T1、势力、官员等）视为“基础”；归类是推断 */
export const ADVANCED_META_GROUPS: ReadonlySet<number> = new Set([2, 14]);

export interface RigProduct {
  categoryID: number;
  groupID: number;
  metaGroupID?: number;
}

type Matcher =
  | { kind: 'category'; ids: readonly number[] }
  | { kind: 'group'; ids: readonly number[] }
  | { kind: 'ship'; sizes: readonly ShipSize[]; tier?: 'basic' | 'advanced' };

const CAT_MODULE = 7;
const CAT_AMMO = 8;
const CAT_DRONE = 18;
const CAT_FIGHTER = 87;
const CAT_STRUCTURE = 65;
const CAT_STRUCTURE_MODULE = 66;
const CAT_RIG = 773;

const EQUIPMENT: Matcher = { kind: 'category', ids: [CAT_MODULE, CAT_RIG] };
const AMMO: Matcher = { kind: 'category', ids: [CAT_AMMO] };
const DRONE: Matcher = { kind: 'category', ids: [CAT_DRONE, CAT_FIGHTER] };
const STRUCTURE: Matcher = { kind: 'category', ids: [CAT_STRUCTURE, CAT_STRUCTURE_MODULE] };
/** 高级组件（Construction Components，组 334） */
const ADV_COMPONENT: Matcher = { kind: 'group', ids: [334] };
/** 旗舰组件（Capital Construction Components 873、Advanced Capital 913） */
const CAP_COMPONENT: Matcher = { kind: 'group', ids: [873, 913] };
const ship = (size: ShipSize, tier: 'basic' | 'advanced'): Matcher => ({ kind: 'ship', sizes: [size], tier });

/** 改装件组 ID → 适用的产物（M 套件材料 / 时间各一个组，L / XL 套件一个组同时给材料和时间） */
export const RIG_GROUP_COVERAGE: Readonly<Record<number, readonly Matcher[]>> = {
  1816: [EQUIPMENT], 1819: [EQUIPMENT], 1850: [EQUIPMENT],
  1820: [AMMO], 1821: [AMMO], 1851: [AMMO],
  1822: [DRONE], 1823: [DRONE], 1852: [DRONE],
  1824: [ship('small', 'basic')], 1825: [ship('small', 'basic')], 1853: [ship('small', 'basic')],
  1826: [ship('medium', 'basic')], 1827: [ship('medium', 'basic')], 1854: [ship('medium', 'basic')],
  1828: [ship('large', 'basic')], 1829: [ship('large', 'basic')], 1855: [ship('large', 'basic')],
  1830: [ship('small', 'advanced')], 1831: [ship('small', 'advanced')], 1856: [ship('small', 'advanced')],
  1832: [ship('medium', 'advanced')], 1833: [ship('medium', 'advanced')], 1857: [ship('medium', 'advanced')],
  1834: [ship('large', 'advanced')], 1835: [ship('large', 'advanced')], 1858: [ship('large', 'advanced')],
  1836: [ADV_COMPONENT], 1837: [ADV_COMPONENT], 1860: [ADV_COMPONENT],
  1838: [CAP_COMPONENT], 1839: [CAP_COMPONENT], 1861: [CAP_COMPONENT],
  1840: [STRUCTURE], 1841: [STRUCTURE], 1862: [STRUCTURE],
  1859: [{ kind: 'ship', sizes: ['capital'] }],
  1867: [EQUIPMENT, AMMO, DRONE],
  1868: [{ kind: 'ship', sizes: ['small', 'medium', 'large', 'capital'] }],
  1869: [STRUCTURE, ADV_COMPONENT, CAP_COMPONENT],
};

/** 所有制造改装件组（UI 据此从 SDE 列出改装件，不硬编码 typeID） */
export const MANUFACTURING_RIG_GROUP_IDS: readonly number[] = Object.keys(RIG_GROUP_COVERAGE).map(Number);

export const shipSizeOfGroup = (groupID: number): ShipSize | undefined => SHIP_GROUP_SIZE[groupID];

const matches = (matcher: Matcher, product: RigProduct): boolean => {
  switch (matcher.kind) {
    case 'category':
      return matcher.ids.includes(product.categoryID);
    case 'group':
      return matcher.ids.includes(product.groupID);
    case 'ship': {
      if (product.categoryID !== 6) return false;
      const size = shipSizeOfGroup(product.groupID);
      if (!size || !matcher.sizes.includes(size)) return false;
      if (!matcher.tier) return true;
      const advanced = ADVANCED_META_GROUPS.has(product.metaGroupID ?? 1);
      return matcher.tier === 'advanced' ? advanced : !advanced;
    }
  }
};

/** 该改装件组是否对产物生效 */
export const rigGroupApplies = (rigGroupID: number, product: RigProduct): boolean =>
  (RIG_GROUP_COVERAGE[rigGroupID] ?? []).some((matcher) => matches(matcher, product));

export type { SecurityClass };

/** 读到的改装件数值（SDE） */
export interface ManufacturingRigBonus {
  typeID: number;
  groupID: number;
  /** 材料加成 %（2594，负数，0 = 无） */
  materialPercent: number;
  /** 时间加成 %（2593） */
  timePercent: number;
  /** 费用加成 %（2595） */
  costPercent: number;
  hiSec: number;
  lowSec: number;
  nullSec: number;
}

export const rigSecurityMultiplier = (
  rig: Pick<ManufacturingRigBonus, 'hiSec' | 'lowSec' | 'nullSec'>,
  security: SecurityClass,
): number => (security === 'hi' ? rig.hiSec : security === 'low' ? rig.lowSec : rig.nullSec);

export interface RigFactors {
  /** 材料系数（乘到材料数量上），1 = 无 */
  material: number;
  time: number;
  /** 费用系数（乘到“成本指数部分”上） */
  cost: number;
  /** 实际生效的改装件 typeID */
  applied: number[];
}

/** 已装改装件对某产物的合计系数：每个适用的改装件为 1 + 加成% × 安全等级倍数 / 100，各件相乘 */
export function combineRigs(
  rigs: readonly ManufacturingRigBonus[],
  product: RigProduct,
  security: SecurityClass,
): RigFactors {
  const out: RigFactors = { material: 1, time: 1, cost: 1, applied: [] };
  for (const rig of rigs) {
    if (!rigGroupApplies(rig.groupID, product)) continue;
    const sec = rigSecurityMultiplier(rig, security);
    out.material *= 1 + (rig.materialPercent * sec) / 100;
    out.time *= 1 + (rig.timePercent * sec) / 100;
    out.cost *= 1 + (rig.costPercent * sec) / 100;
    out.applied.push(rig.typeID);
  }
  return out;
}

/** 改装件校准合计 */
export const totalCalibration = (costs: readonly number[]): number => costs.reduce((sum, cost) => sum + cost, 0);
