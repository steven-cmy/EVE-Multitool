/**
 * 只在合同里流通的物品的处理：蓝图副本（BPC）与深渊装备。它们没有市场订单，
 * 所以不能拿“同名物品的市场价”当价格（市场上卖的 BPO 是原版，贵得多）。
 *
 * BPC 给一个估价区间：下限 = 重置成本（重新做出这样一份副本要花多少钱），路径按顺序：
 * - 已下架（published = false）的蓝图或成品：游戏里已移除，直接不算，上下限都是 0。
 * - 势力 / 剧情 / 死亡空间 / 限时等特殊蓝图（蓝图自己或成品的 metaGroupID 在 SPECIAL_META_GROUPS 里）：
 *   游戏里没有流通的原图，也发明不出来，下限 0。SDE 里它们大多仍带拷贝活动（势力 672/818），
 *   但那只是数据库里的定义，不代表有原图，所以要先排除。
 * - 能被某张 T1 蓝图发明（T2）→ 按发明成本。T2 原图只在早期发放过、极其稀少，按不存在处理：
 *   SDE 里 T2 蓝图大多带拷贝活动，那只是数据库定义，不是有原图的证据。
 *   发明：每次尝试 = 发明任务费 + 数据核心 + 输入的 T1 副本（按拷贝成本），除以成功率得到每份期望成本，
 *   再按每流程摊开、乘以这份 BPC 的流程数。技能全 V、不用解码器。多个 T1 来源时取最便宜的一条。
 * - T3 蓝图：只能由遗物逆向工程得到（SDE 里遗物是只有 invention 活动的记录，产物是 T3 蓝图）→ 按逆向工程成本，
 *   口径同 tools/reverse：每次尝试消耗 1 个遗物 + 数据核心 + 任务费，除以成功率；产物是随机抽的，
 *   按各产物等概率估算指定某一种的期望成本（× 产物种类数），再按每流程摊开。遗物状态不同概率与流程数不同，取最便宜的。
 * - 有拷贝活动的 T1 蓝图（市场上有 BPO 出售）→ 按拷贝任务费（EIV × 0.02 × 流程数 × 费率，见 copying.ts）。
 * - 其余 → 没有重置路径，下限 0。
 * 上限 = 剩余价值：成品净收入 − 材料 − 任务费 − 要求的利润（见 residualValue），是造的人最多愿意付的价。
 *
 * 价格：成品、材料、数据核心一律用 CCP 参考均价（快速模式口径），与界面选的模式无关，不额外请求市场订单。
 * 区间都只是估算，不含原版（BPO）本身的价格、时间和研究，也不含蓝图的稀缺溢价，
 * 不能和市场上取到的准确价格混在一起。费率沿用保守默认（NPC 空间站、成本指数 5%），EIV 用 adjusted_price。
 */

import type { SdeBlueprint } from '@/core/sde/types';
import { copyingJobCost } from '@/modules/industry/domain/copying';
import { computeInventionPlan } from '@/modules/industry/domain/jobs/invention/invention';
import { computeReverse } from '@/modules/industry/domain/jobs/reverse/reverse';
import {
  computeManufacturing,
  estimatedItemValue,
  manufacturingProfit,
} from '@/modules/industry/domain/manufacturing';

export const BPC_COST_ASSUMPTIONS = {
  costIndex: 0.05,
  facilityTax: 0.0025,
  sccSurcharge: 0.04,
  alphaTax: 0.0025,
} as const;

/** 剩余价值法的假设：销售税含经纪费，利润按成本（材料 + 任务费）的比例 */
export const BPC_RESIDUAL_ASSUMPTIONS = { salesTax: 0.075, profitMargin: 0.1 } as const;

/** 流通中没有原图、也发明不出来的蓝图类别（SDE metaGroups）：剧情 3、势力 4、死亡空间 5、军官 6、深渊 15、限时 19、建筑势力 54 */
export const SPECIAL_META_GROUPS: ReadonlySet<number> = new Set([3, 4, 5, 6, 15, 19, 54]);
export const isSpecialMetaGroup = (metaGroupID: number | undefined): boolean =>
  metaGroupID !== undefined && SPECIAL_META_GROUPS.has(metaGroupID);

/** 下限（重置成本）走哪条路：copy = T1 按拷贝，invention = T2 按发明，reverse = T3 按逆向工程，special = 势力等特殊蓝图，removed = 已下架不算，none = 没有路径 */
export type BpcBasis = 'copy' | 'invention' | 'reverse' | 'special' | 'removed' | 'none';

export interface BpcEstimate {
  basis: BpcBasis;
  /** 下限：重做一份的成本；没有路径或缺价格时为 0 */
  low: number;
  /** 上限：剩余价值（成品净收入 − 材料 − 任务费 − 要求的利润）；不会低于下限；算不出来时等于下限 */
  high: number;
  /** 按成品造一遍是亏的（剩余价值为负）：上限被压到下限 */
  lossMaking: boolean;
}

/** 反查：能发明出这张 T2 蓝图的 T1 蓝图 */
export const inventionSourcesOf = (
  typeID: number,
  table: Iterable<SdeBlueprint>,
): SdeBlueprint[] => {
  const result: SdeBlueprint[] = [];
  for (const blueprint of table) {
    if (blueprint.activities.invention?.products?.some((product) => product.typeID === typeID)) {
      result.push(blueprint);
    }
  }
  return result;
};

/** 蓝图 1 个流程的材料 EIV（ME0 × adjusted_price）；没有制造活动或没有价格返回 0 */
const eivOf = (blueprint: SdeBlueprint, adjustedPrice: (typeID: number) => number): number => {
  const materials = blueprint.activities.manufacturing?.materials ?? [];
  return estimatedItemValue(
    materials.map(({ typeID, quantity }) => ({ typeID, quantity })),
    1,
    new Map(materials.map((material) => [material.typeID, adjustedPrice(material.typeID)])),
  );
};

const copyFee = (
  blueprint: SdeBlueprint,
  runs: number,
  adjustedPrice: (typeID: number) => number,
): number | undefined => {
  if (!blueprint.activities.copying) {
    return undefined;
  }
  const eiv = eivOf(blueprint, adjustedPrice);
  if (!(eiv > 0)) {
    return undefined;
  }
  return copyingJobCost({
    eiv,
    runsPerCopy: Math.max(1, runs),
    copies: 1,
    costIndex: BPC_COST_ASSUMPTIONS.costIndex,
    costBonus: 1,
    facilityTax: BPC_COST_ASSUMPTIONS.facilityTax,
    sccSurcharge: BPC_COST_ASSUMPTIONS.sccSurcharge,
    alphaTax: BPC_COST_ASSUMPTIONS.alphaTax,
    alpha: false,
  }).total;
};

/** 遗物：只有 invention 活动、没有制造活动的“蓝图”（T3 逆向工程的来源） */
const isRelic = (source: SdeBlueprint): boolean => !source.activities.manufacturing;

/** 经某张 T1 蓝图发明（或经遗物逆向工程）出目标蓝图的每流程期望成本；缺价格或概率时 undefined */
const inventionCostPerRun = (
  source: SdeBlueprint,
  t2TypeID: number,
  adjustedPrice: (typeID: number) => number,
  materialPrice: (typeID: number) => number,
): number | undefined => {
  const invention = source.activities.invention;
  const product = invention?.products?.find((entry) => entry.typeID === t2TypeID);
  if (!invention || !product?.probability) {
    return undefined;
  }

  const datacores = invention.materials ?? [];
  const prices = datacores.map((material) => materialPrice(material.typeID));
  if (prices.some((price) => !(price > 0))) {
    return undefined;
  }
  const datacoreCost = datacores.reduce(
    (sum, material, index) => sum + material.quantity * prices[index]!,
    0,
  );

  if (isRelic(source)) {
    // 逆向工程：每次尝试消耗 1 个遗物（按参考均价买入），任务费的 EIV 取遗物的 adjusted_price（同 ReverseEngineeringPanel）
    const relicPrice = materialPrice(source.blueprintTypeID);
    if (!(relicPrice > 0)) {
      return undefined;
    }
    const reverse = computeReverse({
      baseProbability: product.probability,
      baseRuns: product.quantity,
      skills: { encryption: 5, science1: 5, science2: 5 },
      eiv: adjustedPrice(source.blueprintTypeID),
      costIndex: BPC_COST_ASSUMPTIONS.costIndex,
      costBonus: 1,
      facilityTax: BPC_COST_ASSUMPTIONS.facilityTax,
      sccSurcharge: BPC_COST_ASSUMPTIONS.sccSurcharge,
      alphaTax: BPC_COST_ASSUMPTIONS.alphaTax,
      alpha: false,
      datacoreCost,
      decryptorPrice: 0,
      sdeSeconds: 0,
      timeFactor: 1,
      relicPrice,
      outcomeCount: invention.products?.length ?? 1,
    });
    return Number.isFinite(reverse.expectedPerSpecific)
      ? reverse.expectedPerSpecific / reverse.runs
      : undefined;
  }

  const inputCopy = copyFee(source, 1, adjustedPrice);
  const eiv = eivOf(source, adjustedPrice);
  if (inputCopy === undefined || !(eiv > 0)) {
    return undefined;
  }

  const plan = computeInventionPlan({
    baseProbability: product.probability,
    baseRuns: product.quantity,
    skills: { encryption: 5, science1: 5, science2: 5 },
    eiv,
    costIndex: BPC_COST_ASSUMPTIONS.costIndex,
    costBonus: 1,
    facilityTax: BPC_COST_ASSUMPTIONS.facilityTax,
    sccSurcharge: BPC_COST_ASSUMPTIONS.sccSurcharge,
    alphaTax: BPC_COST_ASSUMPTIONS.alphaTax,
    alpha: false,
    datacoreCost,
    decryptorPrice: 0,
    bpc: { kind: 'copy', fee: inputCopy, seconds: 0 },
    sdeSeconds: 0,
    timeFactor: 1,
  });
  return Number.isFinite(plan.expectedPerRun) ? plan.expectedPerRun : undefined;
};

export interface BpcEstimateInput {
  blueprint: SdeBlueprint | undefined;
  /** 能发明出它的 T1 蓝图（inventionSourcesOf） */
  sources: SdeBlueprint[];
  runs: number;
  /** 合同里写的材料等级（0～10）；没写按 0 */
  me: number;
  /** 势力 / 剧情等特殊蓝图：蓝图自己或成品的 metaGroupID 命中 SPECIAL_META_GROUPS */
  special: boolean;
  /** 蓝图自己或成品已下架（published = false）：直接不算 */
  removed?: boolean;
  adjustedPrice: (typeID: number) => number;
  /** 参考均价（买入材料、数据核心，也用作成品卖价；0 表示没有价格） */
  referencePrice: (typeID: number) => number;
}

/**
 * 剩余价值：按成品倒推造的人最多愿意付多少。
 * 每个流程 = 成品净收入 − 材料 − 任务费 − 要求的利润（成本的一定比例）；材料数量按合同里的 ME。
 * 成品或任何一种材料没有价格时算不出来，返回 undefined。
 */
function residualValue(input: BpcEstimateInput): number | undefined {
  const activity = input.blueprint?.activities.manufacturing;
  const product = activity?.products?.[0];
  if (!activity || !product || !activity.materials?.length) {
    return undefined;
  }

  const unitPrice = input.referencePrice(product.typeID);
  const materialPrices = new Map(
    activity.materials.map((material) => [material.typeID, input.referencePrice(material.typeID)]),
  );
  if (!(unitPrice > 0) || [...materialPrices.values()].some((price) => !(price > 0))) {
    return undefined;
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
    facilityTax: BPC_COST_ASSUMPTIONS.facilityTax,
    sccSurcharge: BPC_COST_ASSUMPTIONS.sccSurcharge,
    alphaTax: BPC_COST_ASSUMPTIONS.alphaTax,
    alpha: false,
    costIndex: BPC_COST_ASSUMPTIONS.costIndex,
    adjustedPrices: new Map(
      activity.materials.map((material) => [material.typeID, input.adjustedPrice(material.typeID)]),
    ),
    materialPrices,
  });

  const { netRevenue } = manufacturingProfit(
    unitPrice * product.quantity * runs,
    result.materialCost,
    result.jobCost,
    BPC_RESIDUAL_ASSUMPTIONS.salesTax,
    0,
  );
  const cost = result.materialCost + result.jobCost;
  return netRevenue - cost * (1 + BPC_RESIDUAL_ASSUMPTIONS.profitMargin);
}

/**
 * 这张蓝图在游戏里有没有原版（BPO）：特殊蓝图（势力等）没有流通的原图，T2 / T3 的原图按不存在处理
 * （T2 能被发明、T3 只能逆向，见上），其余要有拷贝活动才有可能在市场上买到原版。
 * SDE 里带拷贝活动不代表真有人卖，所以只有 T1 才算有。
 */
export const hasOriginal = (input: {
  blueprint: SdeBlueprint | undefined;
  sources: SdeBlueprint[];
  special: boolean;
}): boolean => !input.special && input.sources.length === 0 && Boolean(input.blueprint?.activities.copying);

export function estimateBpc(input: BpcEstimateInput): BpcEstimate {
  const runs = Math.max(1, input.runs);

  let basis: BpcBasis = 'none';
  let low: number | undefined;
  if (input.removed) {
    return { basis: 'removed', low: 0, high: 0, lossMaking: false };
  }
  if (input.special) {
    basis = 'special';
  } else if (input.sources.length > 0) {
    basis = input.sources.every(isRelic) ? 'reverse' : 'invention';
    const perRun = input.sources
      .map((source) =>
        inventionCostPerRun(source, input.blueprint?.blueprintTypeID ?? 0, input.adjustedPrice, input.referencePrice),
      )
      .filter((value): value is number => value !== undefined);
    low = perRun.length > 0 ? Math.min(...perRun) * runs : undefined;
  } else if (input.blueprint?.activities.copying) {
    basis = 'copy';
    low = copyFee(input.blueprint, runs, input.adjustedPrice);
  }

  const floor = low ?? 0;
  const residual = residualValue(input);
  return {
    basis,
    low: floor,
    high: Math.max(floor, residual ?? 0),
    lossMaking: residual !== undefined && residual < 0,
  };
}
