/**
 * 制造用的 Upwell 工程改装件（Standup M/L/XL-Set … Manufacturing Efficiency）。纯数据与计算，无 Vue 依赖。
 *
 * 数值全部读 SDE（见 api/sde/industry.ts 的 getRigBonuses）：
 *  - 2593 时间加成 %、2594 材料加成 %、2595 费用加成 %（均为负数）
 *  - 2355 / 2356 / 2357 高安 / 低安 / 零安放大倍数（SDE 里 1 / 1.9 / 2.1）
 *  - 1547 改装件尺寸（2 = M，3 = L，4 = XL；建筑只能装同尺寸）、1153 校准值，建筑 1132 校准上限
 *
 * 改装件对哪些产物生效取自官方 SDE 3857798：industryModifierSources 给每个改装件写了产物筛选编号，
 * industryTargetFilters 写了每个编号包含的物品分类和物品组。同一组的改装件筛选编号都相同，所以按组登记。
 * （一个例外：探险指挥舰 4902 同时在中型 T1 和中型 T2 里，两种改装件都有效，这是原表的写法。）
 *
 * 叠加：多个改装件的系数相乘，不做叠加惩罚（只有适用于该产物的改装件才计入）。
 */

import type { SecurityClass } from './blueprints/science';

export const MAX_MANUFACTURING_RIGS = 3;

export const STRUCTURE_RIG_SIZE_FALLBACK = { raitaru: 2, azbel: 3, sotiyo: 4 } as const;
export const STRUCTURE_CALIBRATION_FALLBACK = { raitaru: 400, azbel: 400, sotiyo: 400 } as const;

export interface RigProduct {
  categoryID: number;
  groupID: number;
}

interface TargetFilter {
  categories?: readonly number[];
  groups?: readonly number[];
}

/** SDE industryTargetFilters（1–15 是制造用的，16–18 是反应用的，不在这里） */
export const TARGET_FILTERS: Readonly<Record<number, TargetFilter>> = {
  /** 无人机 / 舰载机 */
  1: { categories: [18, 87] },
  /** 装备（含植入体、可部署物、货柜） */
  2: { categories: [7, 20, 22], groups: [12, 340, 448, 649] },
  /** 全部舰船（含子系统） */
  3: { categories: [6, 32] },
  /** 弹药 */
  4: { categories: [8] },
  /** 小型 T1 舰船 */
  5: { groups: [25, 31, 420] },
  /** 小型 T2 舰船（含 T3 驱逐舰） */
  6: { groups: [324, 541, 830, 831, 834, 893, 1283, 1305, 1527, 1534] },
  /** 中型 T1 舰船 */
  7: { groups: [26, 28, 419, 463, 1201, 4902, 5087] },
  /** 中型 T2 舰船（含 T3 巡洋舰和子系统） */
  8: { categories: [32], groups: [358, 380, 540, 543, 832, 833, 894, 906, 963, 1202, 1972, 4902] },
  /** 大型 T1 舰船（含货舰、工业指挥舰） */
  9: { groups: [27, 513, 941] },
  /** 大型 T2 舰船（含跳跃货舰） */
  10: { groups: [898, 900, 902] },
  /** 旗舰 */
  11: { groups: [485, 547, 883, 1538, 4594, 5120] },
  /** 建筑（含燃料块、主权设施） */
  12: { categories: [23, 39, 40, 65, 66], groups: [536, 1136, 4736] },
  /** 旗舰组件 */
  13: { groups: [873] },
  /** 组件（含工具） */
  14: { groups: [332, 334, 716, 964] },
  /** 高级旗舰组件 */
  15: { groups: [913] },
};

/** 改装件组 ID → 产物筛选编号（M 套件材料 / 时间各一个组，L / XL 套件一个组同时给材料和时间） */
export const RIG_GROUP_FILTERS: Readonly<Record<number, readonly number[]>> = {
  1816: [2], 1819: [2], 1850: [2],
  1820: [4], 1821: [4], 1851: [4],
  1822: [1], 1823: [1], 1852: [1],
  1824: [5], 1825: [5], 1853: [5],
  1826: [7], 1827: [7], 1854: [7],
  1828: [9], 1829: [9], 1855: [9],
  1830: [6], 1831: [6], 1856: [6],
  1832: [8], 1833: [8], 1857: [8],
  1834: [10], 1835: [10], 1858: [10],
  1836: [14, 15], 1837: [14, 15], 1860: [14, 15],
  1838: [13], 1839: [13], 1861: [13],
  1840: [12], 1841: [12], 1862: [12],
  1859: [11],
  1867: [1, 2, 4],
  1868: [3],
  1869: [12, 13, 14, 15],
};

/** 所有制造改装件组（UI 据此从 SDE 列出改装件，不硬编码 typeID） */
export const MANUFACTURING_RIG_GROUP_IDS: readonly number[] = Object.keys(RIG_GROUP_FILTERS).map(Number);

/** 该改装件组是否对产物生效 */
export const rigGroupApplies = (rigGroupID: number, product: RigProduct): boolean =>
  (RIG_GROUP_FILTERS[rigGroupID] ?? []).some((id) => {
    const filter = TARGET_FILTERS[id];
    return !!filter?.categories?.includes(product.categoryID) || !!filter?.groups?.includes(product.groupID);
  });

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
