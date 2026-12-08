/**
 * 只在合同里流通的物品的估值：蓝图副本（BPC）与深渊装备。它们没有市场订单，
 * 所以不能拿“同名物品的市场价”当价格（市场上卖的 BPO 是原版，贵得多）。
 *
 * - BPC：按“用它造一遍产物的利润”估，也就是造的人最多愿意付的价格。
 *   ME 取合同里写的，其余沿用保守默认（NPC 空间站、Industry V、销售税 7.5%、成本指数 5%），
 *   造一遍亏钱时估 0。这是上限性质的估值，不是成交价。
 * - 深渊装备：突变后的属性不在粘贴文本里，算不出实际价值，只能给原版装备（可变异成它的那几种）里
 *   最便宜的价格当锚点，真实价格取决于属性，可能更高也可能更低。
 */

import type { SdeBlueprint } from '@/api/sde/types';
import { computeManufacturing, manufacturingProfit } from '@/tools/industry/manufacturing';

export const BPC_ESTIMATE_ASSUMPTIONS = {
  salesTax: 0.075,
  costIndex: 0.05,
  facilityTax: 0.0025,
  sccSurcharge: 0.04,
  alphaTax: 0.0025,
} as const;

export interface BpcEstimateInput {
  blueprint: SdeBlueprint | undefined;
  runs: number;
  /** 合同里写的材料等级（0～10）；没写按 0 */
  me: number;
  /** 产物单价（卖出） */
  productPrice: (typeID: number) => number;
  /** 材料单价（买入） */
  materialPrice: (typeID: number) => number;
  /** adjusted_price，用来算任务费 */
  adjustedPrice: (typeID: number) => number;
}

/** 蓝图的产物与材料 typeID，调用方据此去取价格 */
export function blueprintTypeIds(blueprint: SdeBlueprint | undefined): number[] {
  const activity = blueprint?.activities.manufacturing;
  return [
    ...(activity?.products ?? []).map((product) => product.typeID),
    ...(activity?.materials ?? []).map((material) => material.typeID),
  ];
}

/** 一份 BPC（含全部流程）的估值；蓝图不能制造或没有价格返回 undefined */
export function estimateBpcValue(input: BpcEstimateInput): number | undefined {
  const activity = input.blueprint?.activities.manufacturing;
  const product = activity?.products?.[0];
  if (!activity || !product || !activity.materials?.length) {
    return undefined;
  }

  const unitPrice = input.productPrice(product.typeID);
  if (!(unitPrice > 0)) {
    return undefined;
  }

  const materialPrices = new Map<number, number>();
  const adjustedPrices = new Map<number, number>();
  for (const material of activity.materials) {
    materialPrices.set(material.typeID, input.materialPrice(material.typeID));
    adjustedPrices.set(material.typeID, input.adjustedPrice(material.typeID));
  }

  const runs = Math.max(1, input.runs);
  const result = computeManufacturing({
    baseMaterials: activity.materials.map(({ typeID, quantity }) => ({ typeID, quantity })),
    runs,
    me: Math.min(10, Math.max(0, input.me)),
    te: 0,
    baseTimeSeconds: activity.time ?? 0,
    materialBonus: 1,
    costBonus: 1,
    timeBonus: 1,
    skills: { industry: 5, advancedIndustry: 5, industryPerLevel: -4, advancedIndustryPerLevel: -3 },
    facilityTax: BPC_ESTIMATE_ASSUMPTIONS.facilityTax,
    sccSurcharge: BPC_ESTIMATE_ASSUMPTIONS.sccSurcharge,
    alphaTax: BPC_ESTIMATE_ASSUMPTIONS.alphaTax,
    alpha: false,
    costIndex: BPC_ESTIMATE_ASSUMPTIONS.costIndex,
    adjustedPrices,
    materialPrices,
  });

  const { profit } = manufacturingProfit(
    unitPrice * product.quantity * runs,
    result.materialCost,
    result.jobCost,
    BPC_ESTIMATE_ASSUMPTIONS.salesTax,
    0,
  );
  return Math.max(0, profit);
}

/** 深渊装备的锚点价：可变异成它的原版装备里最便宜的一个（价格为 0 的不算） */
export function abyssalAnchorPrice(
  baseTypeIDs: number[] | undefined,
  price: (typeID: number) => number,
): number | undefined {
  const prices = (baseTypeIDs ?? []).map(price).filter((value) => value > 0);
  return prices.length > 0 ? Math.min(...prices) : undefined;
}
