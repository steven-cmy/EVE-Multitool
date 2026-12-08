/**
 * 只在合同里流通的物品的处理：蓝图副本（BPC）与深渊装备。它们没有市场订单，
 * 所以不能拿“同名物品的市场价”当价格（市场上卖的 BPO 是原版，贵得多）。
 *
 * - BPC：按拷贝成本估，即从原版拷出这份副本的任务费（EIV × 0.02 × 流程数 × 费率，见 copying.ts）。
 *   它不含原版本身的价格、时间、研究与发明，所以是下限性质的数字，不是买家会出的价；
 *   T2 副本的真实价值通常高得多。界面必须标明这一点。
 *   费率沿用保守默认（NPC 空间站、成本指数 5%），EIV 用 adjusted_price，不需要市场订单。
 * - 深渊装备：价值取决于突变后的属性，粘贴文本里没有，所以不估价（见 AppraisalView）。
 */

import type { SdeBlueprint } from '@/api/sde/types';
import { copyingJobCost } from '@/tools/industry/copying';
import { estimatedItemValue } from '@/tools/industry/manufacturing';

export const BPC_COPY_ASSUMPTIONS = {
  costIndex: 0.05,
  facilityTax: 0.0025,
  sccSurcharge: 0.04,
  alphaTax: 0.0025,
} as const;

/** 一份 BPC（含全部流程）的拷贝成本；蓝图不能制造、不能拷贝或没有 adjusted_price 返回 undefined */
export function estimateBpcCopyCost(
  blueprint: SdeBlueprint | undefined,
  runs: number,
  adjustedPrice: (typeID: number) => number,
): number | undefined {
  const manufacturing = blueprint?.activities.manufacturing;
  if (!blueprint?.activities.copying || !manufacturing?.materials?.length) {
    return undefined;
  }

  const adjustedPrices = new Map(
    manufacturing.materials.map((material) => [material.typeID, adjustedPrice(material.typeID)]),
  );
  const eiv = estimatedItemValue(
    manufacturing.materials.map(({ typeID, quantity }) => ({ typeID, quantity })),
    1,
    adjustedPrices,
  );
  if (!(eiv > 0)) {
    return undefined;
  }

  return copyingJobCost({
    eiv,
    runsPerCopy: Math.max(1, runs),
    copies: 1,
    costIndex: BPC_COPY_ASSUMPTIONS.costIndex,
    costBonus: 1,
    facilityTax: BPC_COPY_ASSUMPTIONS.facilityTax,
    sccSurcharge: BPC_COPY_ASSUMPTIONS.sccSurcharge,
    alphaTax: BPC_COPY_ASSUMPTIONS.alphaTax,
    alpha: false,
  }).total;
}
