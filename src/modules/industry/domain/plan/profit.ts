/**
 * 利润汇总：收入 = 产出 × 价格 × (1 − 销售税 − 经纪费)；
 * 利润 = 收入 − 成品运费 − (购买的材料 + 任务费 + 发明成本 + 材料运费 − 余料占用的部分)。
 * 有价格缺失时相关的合计是 NaN，界面显示成“—”，不按 0 算。
 * 材料价格与产品价格各自一张表（可以来自不同的市场中心）。
 */
import { blueprintCost, type BlueprintChoice } from './blueprints';
import { inventionTotalCost } from './chain';
import { contractFees, type ContractTerms, type SaleFees } from './contractFees';
import { planCosts, type SurplusCost } from './costs';
import type { FreightCosts } from './freight';
import { refiningLeft, type RefiningMix } from './refining';
import type { LibraryEntry } from './library';
import { calcBuild, DEFAULT_ASSUMED_BLUEPRINT, type BpcPurchase, type PlanNode, type ResolvedPlan } from './resolve';
import { nodeSpend, scienceSpend, type PileUse } from './stockpile';
import type { PlanEnv } from './env';
import type { InventionOption } from './chain';
import type { Recipe } from './types';

/**
 * 交易税费：销售税 7.5%、经纪费 3% 为不加技能时的基数（与市场分析的默认一致），
 * Accounting 每级减销售税 11%，Broker Relations 每级减经纪费 0.3 个百分点（经纪费不低于 0）。
 * 这是估算：数值没有游戏内核对，也不含势力 / 军团声望对 NPC 站经纪费的影响。档案里手填的税费优先。
 */
export const SALES_TAX_BASE = 0.075;
export const BROKER_FEE_BASE = 0.03;
export const ACCOUNTING_REDUCTION_PER_LEVEL = 0.11;
export const BROKER_RELATIONS_REDUCTION_PER_LEVEL = 0.003;

export const ACCOUNTING_SKILL_TYPE_ID = 16622;
export const BROKER_RELATIONS_SKILL_TYPE_ID = 3446;

export interface TradeRates {
  /** 小数（0.075 = 7.5%） */
  salesTax: number;
  brokerFee: number;
}

const clampLevel = (level: number) => Math.min(5, Math.max(0, Math.floor(Number.isFinite(level) ? level : 0)));

export function tradeRates(
  accounting: number,
  brokerRelations: number,
  override: { salesTax?: number; brokerFee?: number } = {},
): TradeRates {
  return {
    salesTax: override.salesTax ?? SALES_TAX_BASE * (1 - ACCOUNTING_REDUCTION_PER_LEVEL * clampLevel(accounting)),
    brokerFee:
      override.brokerFee ?? Math.max(0, BROKER_FEE_BASE - BROKER_RELATIONS_REDUCTION_PER_LEVEL * clampLevel(brokerRelations)),
  };
}

export interface PlanSummary {
  /** 目标产出的卖出价 × 数量 */
  gross: number;
  /** 销售税 + 经纪费 */
  fees: number;
  salesTax: number;
  brokerFee: number;
  netRevenue: number;
  /** 买入的材料（含发明用的数据核心 / 解码器期望值；自产按手填单价） */
  materialCost: number;
  /** 制造 / 反应任务费 */
  jobFees: number;
  /** 行星开发的海关税 */
  customs: number;
  /** 发明、拷贝和买拷贝：发明是尝试次数 × (任务费 + 拷贝费 + 材料)，期望值 */
  inventionCost: number;
  /** 买原版图纸要付的钱，不算进成本和利润；有一张没价格就是 NaN */
  originals: number;
  /** 用掉的囤货当初花的钱；抵掉的发明材料算在发明成本里 */
  stockCost: number;
  /** 材料和中间品的运费 */
  freightIn: number;
  /** 成品运去卖的运费，不算进成品的成本 */
  freightOut: number;
  /** 造出成品一共要花的钱，包括多造出来的余料 */
  totalCost: number;
  /** 余料占用的花费：多造出来的成品和中间品，不算进利润 */
  surplusCost: number;
  /** 成品的成本 = 总花费 − 余料占用 */
  goodsCost: number;
  profit: number;
  /** 利润 ÷ 成品的成本 */
  margin: number | undefined;
  /** 利润 ÷ 所有任务工作小时之和 */
  perTaskHour: number | undefined;
  /** 利润 ÷ 关键路径小时 */
  perCriticalHour: number | undefined;
  /** 缺价格的物品（材料 / 产品 / 数据核心），界面标红框并给 warning */
  missingMaterials: number[];
  missingProducts: number[];
  /** 多造出来的成品和中间品（不计入收入，也不计入利润） */
  surplus: SurplusCost[];
}

export interface SummaryOptions {
  /** 挂卖单才收经纪费；直接卖给买单传 false */
  brokerApplies: boolean;
  /** 图纸拷贝挂合同卖，费用和市场单不同；不传就都按市场单 */
  contract?: ContractTerms;
  freight?: FreightCosts;
  /** 用掉的囤货 */
  pile?: PileUse;
  /** 买压缩矿自己精炼；材料单价要传 refinedPrices 算过的 */
  refining?: RefiningMix;
}

/** 图纸拷贝上不了市场，只能挂合同 */
const soldByContract = (plan: ResolvedPlan, typeID: number) => plan.nodes.get(typeID)?.recipe?.kind === 'blueprint';

/** 卖出去要付的税费：挂合同的按合同算，其他按市场单算 */
export function saleFees(
  gross: number,
  quantity: number,
  byContract: boolean,
  rates: TradeRates,
  { brokerApplies, contract }: Pick<SummaryOptions, 'brokerApplies' | 'contract'>,
): SaleFees {
  if (byContract && contract) return contractFees(gross, quantity, contract);
  return { salesTax: gross * rates.salesTax, brokerFee: brokerApplies ? gross * rates.brokerFee : 0 };
}

export function summarizePlan(
  plan: ResolvedPlan,
  materialPrices: ReadonlyMap<number, number>,
  productPrices: ReadonlyMap<number, number>,
  rates: TradeRates,
  options: SummaryOptions = { brokerApplies: true },
): PlanSummary {
  const missingMaterials = new Set<number>();
  const missingProducts: number[] = [];

  let gross = 0;
  let salesTax = 0;
  let brokerFee = 0;
  for (const target of plan.targets) {
    const price = productPrices.get(target.typeID);
    if (price === undefined) missingProducts.push(target.typeID);
    else {
      const value = price * target.quantity;
      const sale = saleFees(value, target.quantity, soldByContract(plan, target.typeID), rates, options);
      gross += value;
      salesTax += sale.salesTax;
      brokerFee += sale.brokerFee;
    }
  }
  if (missingProducts.length > 0) gross = salesTax = brokerFee = Number.NaN;
  const fees = salesTax + brokerFee;

  let materialCost = 0;
  for (const [typeID, quantity] of plan.leaves) {
    const node = plan.nodes.get(typeID);
    if (node?.self) {
      // 按卖掉的钱算、却没有价格的，也算缺价格
      if (Number.isNaN(node.self.unitCost)) missingMaterials.add(typeID);
      materialCost += quantity * node.self.unitCost;
      continue;
    }
    const price = materialPrices.get(typeID);
    if (price === undefined) missingMaterials.add(typeID);
    else materialCost += quantity * price;
  }
  const left = refiningLeft(options.refining, options.freight);
  for (const mineral of left) materialCost += mineral.goods;
  if (missingMaterials.size > 0) materialCost = Number.NaN;

  let jobFees = 0;
  let customs = 0;
  for (const node of plan.nodes.values()) {
    if (node.recipe?.kind === 'planetary') customs += node.jobPlan?.jobCost ?? 0;
    else jobFees += node.jobPlan?.jobCost ?? 0;
  }

  let inventionCost = 0;
  for (const use of plan.inventions) {
    const cost = inventionTotalCost(use, (typeID) => materialPrices.get(typeID));
    inventionCost += (cost.missing.length > 0 ? Number.NaN : cost.cost) + scienceSpend(use, materialPrices, options.pile).cost;
    for (const id of cost.missing) missingMaterials.add(id);
  }

  let originals = 0;
  for (const node of plan.nodes.values()) {
    const copies = blueprintCost(node);
    if (Number.isNaN(copies)) missingMaterials.add(node.recipe!.blueprintTypeID);
    inventionCost += copies;
    originals += node.original?.price ?? 0;
  }

  const freightIn = options.freight?.inbound ?? 0;
  const freightOut = options.freight?.outbound ?? 0;
  let stockCost = 0;
  for (const node of plan.nodes.values()) stockCost += nodeSpend(node, options.pile).cost;
  const totalCost = materialCost + stockCost + jobFees + customs + inventionCost + freightIn;
  const netRevenue = gross - fees;
  const made = planCosts(plan, materialPrices, options.freight, options.pile);
  const surplus = [...made.surplus, ...left.map(({ typeID, quantity, cost }) => ({ typeID, quantity, cost }))];
  const surplusCost = left.reduce((sum, mineral) => sum + mineral.cost, made.surplusCost);
  const goodsCost = totalCost - surplusCost;
  const profit = netRevenue - freightOut - goodsCost;
  const perHour = (seconds: number) => (seconds > 0 && !Number.isNaN(profit) ? (profit / seconds) * 3600 : undefined);

  return {
    gross,
    fees,
    salesTax,
    brokerFee,
    netRevenue,
    materialCost,
    jobFees,
    customs,
    inventionCost,
    originals,
    stockCost,
    freightIn,
    freightOut,
    totalCost,
    surplusCost,
    goodsCost,
    profit,
    margin: goodsCost > 0 && !Number.isNaN(profit) ? profit / goodsCost : undefined,
    perTaskHour: perHour(plan.totalSeconds),
    perCriticalHour: perHour(plan.criticalSeconds),
    missingMaterials: [...missingMaterials],
    missingProducts,
    surplus,
  };
}

export interface NodeCompare {
  /** 直接买的总价；没有价格为 undefined */
  buy: number | undefined;
  /** 造的总价 = 单位造价 × 需求量（多造的余料不算在内）；材料缺价格为 undefined */
  build: number | undefined;
  /** 整批的材料、任务费、发明成本 */
  materials: number | undefined;
  jobFee: number;
  invention: number;
}

/**
 * 买造并排对比：材料默认按直接买的价格算；给了 unitOf 就用它，计划里选了自己造的材料由此按造价计入。
 * transfer 是造好后每个要搬到下一步的运费。多层最优在 optimize.ts。node 为已解析的节点，需求量取合并后的 demand。
 */
export function compareNode(
  env: PlanEnv,
  recipe: Recipe,
  demand: number,
  prices: ReadonlyMap<number, number>,
  options: { assumed?: { me: number; te: number }; invention?: InventionOption; purchase?: BpcPurchase; blueprint?: BlueprintChoice; owned?: LibraryEntry; unitOf?: (typeID: number) => number | undefined; transfer?: number } = {},
): NodeCompare {
  const calc = calcBuild(env, recipe, demand, options.assumed ?? DEFAULT_ASSUMED_BLUEPRINT, options.invention, options.purchase, options.owned, 0, options.blueprint);
  let materials: number | undefined = 0;
  for (const material of calc.jobPlan.materials) {
    const price = options.unitOf ? options.unitOf(material.typeID) : prices.get(material.typeID);
    if (price === undefined || Number.isNaN(price)) {
      materials = undefined;
      break;
    }
    materials += material.quantity * price;
  }
  let invention = blueprintCost(calc);
  let inventionMissing = Number.isNaN(invention);
  if (calc.invention) {
    const cost = inventionTotalCost(calc.invention, (typeID) => prices.get(typeID));
    invention += Number.isFinite(cost.cost) ? cost.cost : 0;
    inventionMissing ||= cost.missing.length > 0;
  }
  // 同一个编号在市场上卖的是原版，不能拿来和拷贝比
  const buyPrice = recipe.kind === 'blueprint' ? undefined : prices.get(recipe.productTypeID);
  return {
    buy: buyPrice === undefined ? undefined : buyPrice * demand,
    build:
      materials === undefined || inventionMissing
        ? undefined
        : ((materials + calc.jobPlan.jobCost + invention) * demand) / (calc.runs * recipe.outputQuantity) + (options.transfer ?? 0) * demand,
    materials,
    jobFee: calc.jobPlan.jobCost,
    invention,
  };
}

export type { PlanNode };
