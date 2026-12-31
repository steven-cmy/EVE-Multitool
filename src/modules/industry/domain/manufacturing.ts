/**
 * 单个制造任务的纯计算（不依赖 Vue / Pinia / axios）。
 *
 * 公式来源：EVE University Wiki（只引用公式与数字）+ 游戏工业窗口截图（见 __tests__/fixtures/industry）。
 * 测试数据来源见 constants.ts 与方案 I2。
 *
 * 取整规则（按游戏的步骤与顺序，不是只在最后取整）：
 *  1. 材料：先把 ME、建筑材料系数、改装件系数（各改装件相乘）与流程数、基础数量连乘，
 *     结果保留两位小数（消除浮点噪声，如 28511.000000004），再向上取整，
 *     最后与“每流程至少 1 个 = 流程数”取较大者。取整按整个任务做一次，不是每流程一次：
 *     3 流程的一个任务可以比 3 个单流程任务少用材料（Wiki Manufacturing 页 “Beware of rounding”）。
 *  2. 时间：基础时间 × 流程数 × TE × 建筑 × 改装件 × 技能连乘，四舍五入到秒。
 *     技能包括工业学、高级工业学，以及蓝图要求的技能里每级 −1% 的那些（SDE 属性 1982，见 requiredSkillTimeFactor）。
 *     夹具 02 / 03 的 26095.68 → 26096、30700.8 → 30701 用 round 与 ceil 都对得上，无法区分，标「估算」。
 *  3. 任务费：EIV（ME0 基础材料 × 流程数 × adjusted_price，不受 ME 影响）× 各费率，不取整
 *     （夹具只验到 0.1%，游戏对 ISK 小数的处理未核对）。
 *  4. 单任务最长 30 天；超过或超出蓝图流程上限时拆成多个任务（splitRuns）。
 *
 * 各公式的核对状态（已核对 / 估算）登记在 formulaSources.ts。
 */

import { REQUIRED_SKILL_TIME_PERCENT } from './constants';

export interface BaseMaterial {
  typeID: number;
  quantity: number;
}

export interface ManufacturingSkillLevels {
  /** Industry 等级 0～5 */
  industry: number;
  /** Advanced Industry 等级 0～5 */
  advancedIndustry: number;
  /** Industry 每级加成百分比（SDE 属性 440，通常 -4） */
  industryPerLevel: number;
  /** Advanced Industry 每级加成百分比（SDE 属性 1961，通常 -3） */
  advancedIndustryPerLevel: number;
  /** 蓝图要求的技能合计的时间系数（requiredSkillTimeFactor），缺省 1 */
  requiredFactor?: number;
}

export interface RigEffect {
  /** 材料百分比（属性 2594，通常负数） */
  materialPercent: number;
  /** 时间百分比（属性 2593） */
  timePercent: number;
  /** 安全等级系数（2355 / 2356 / 2357 之一） */
  securityMultiplier: number;
}

/** 已装改装件对该产物合并后的系数（见 rigs.ts combineRigs），1 = 无 */
export interface RigFactorsInput {
  material: number;
  time: number;
  cost: number;
}

export interface ManufacturingInput {
  baseMaterials: BaseMaterial[];
  runs: number;
  /** 材料效率 0～10 */
  me: number;
  /** 时间效率 0～20（偶数） */
  te: number;
  baseTimeSeconds: number;
  /** 建筑材料系数（SDE 属性 2600；NPC 站为 1） */
  materialBonus: number;
  /** 建筑费用系数（属性 2601；NPC 站为 1） */
  costBonus: number;
  /** 建筑时间系数（属性 2602；NPC 站为 1） */
  timeBonus: number;
  rig?: RigEffect;
  /** 多个改装件合并后的系数（与 rig 同时给时两者相乘） */
  rigs?: RigFactorsInput;
  skills: ManufacturingSkillLevels;
  /** 设施税，例如 NPC 空间站 0.0025 */
  facilityTax: number;
  /** SCC 附加费，通常 0.04 */
  sccSurcharge: number;
  /** Alpha 克隆税，通常 0.0025 */
  alphaTax: number;
  alpha: boolean;
  /** Exordium 工业税率（exordiumTaxOf），缺省 0 */
  exordiumTax?: number;
  /** 星系制造成本指数（ESI /industry/systems） */
  costIndex: number;
  /** ME0 基础材料 → adjusted_price（用于 EIV） */
  adjustedPrices: Map<number, number>;
  /** 材料单价（买单/卖单 best），用于材料成本；缺省时退回 adjustedPrices */
  materialPrices?: Map<number, number>;
}

export interface JobCostBreakdown {
  /** EIV × 成本指数 × 建筑费用系数 */
  costIndexPart: number;
  facilityTax: number;
  sccSurcharge: number;
  alphaTax: number;
  exordiumTax: number;
  total: number;
}

export interface ManufacturingResult {
  /** 每种材料的总数（已含 ME、建筑、改装件、取整） */
  materials: BaseMaterial[];
  /** 任务时间（秒，取整） */
  timeSeconds: number;
  /** 估算价值：ME0 基础材料 × adjusted_price × 流程数（ME 不影响） */
  eiv: number;
  jobCost: number;
  costBreakdown: JobCostBreakdown;
  /** 材料成本（按调用方给定的价格），便于算利润 */
  materialCost: number;
}

/** 保留两位小数再取整，避免 28511.999999… 被 ceil 成 28512+1 */
const roundTo2 = (value: number): number => Math.round(value * 100) / 100;

const clampLevel = (level: number): number =>
  Math.min(5, Math.max(0, Number.isFinite(level) ? level : 0));

/** 单种材料总数：max(runs, ceil(runs × base × (1 - ME/100) × 建筑系数 × 改装件系数)) */
export function materialQuantity(
  base: number,
  runs: number,
  me: number,
  materialBonus: number,
  rig?: RigEffect,
  rigMaterialFactor = 1,
): number {
  const meFactor = 1 - Math.min(10, Math.max(0, me)) / 100;
  const rigFactor =
    (rig ? 1 + (rig.materialPercent * rig.securityMultiplier) / 100 : 1) * rigMaterialFactor;
  const raw = runs * base * meFactor * materialBonus * rigFactor;
  const total = Math.ceil(roundTo2(raw));
  return Math.max(runs, total);
}

/** 蓝图要求的技能带来的时间系数：每个 1 + 每级% × 等级 / 100，相乘（T2 舰船三个相关技能全 V 是 0.95³） */
export const requiredSkillTimeFactor = (
  skills: readonly { typeID: number }[] | undefined,
  level: (skillID: number) => number,
): number =>
  (skills ?? []).reduce(
    (factor, { typeID }) =>
      factor * (1 + ((REQUIRED_SKILL_TIME_PERCENT[typeID] ?? 0) * clampLevel(level(typeID))) / 100),
    1,
  );

/** 任务时间（秒）：基础时间 × 流程 × TE × 建筑 × 改装件 × 各技能的每级加成 */
export function jobTimeSeconds(input: ManufacturingInput): number {
  const teFactor = 1 - Math.min(20, Math.max(0, input.te)) / 100;
  const rigFactor =
    (input.rig ? 1 + (input.rig.timePercent * input.rig.securityMultiplier) / 100 : 1) *
    (input.rigs?.time ?? 1);
  const industryFactor =
    1 + (input.skills.industryPerLevel * clampLevel(input.skills.industry)) / 100;
  const advancedFactor =
    1 +
    (input.skills.advancedIndustryPerLevel * clampLevel(input.skills.advancedIndustry)) / 100;

  const seconds =
    input.baseTimeSeconds *
    input.runs *
    teFactor *
    input.timeBonus *
    rigFactor *
    industryFactor *
    advancedFactor *
    (input.skills.requiredFactor ?? 1);

  return Math.max(0, Math.round(seconds));
}

/** EIV：ME0 基础材料 × adjusted_price × 流程数（材料效率不影响 EIV） */
export function estimatedItemValue(
  baseMaterials: BaseMaterial[],
  runs: number,
  adjustedPrices: Map<number, number>,
): number {
  return baseMaterials.reduce(
    (sum, material) => sum + material.quantity * runs * (adjustedPrices.get(material.typeID) ?? 0),
    0,
  );
}

export function jobCost(
  eiv: number,
  costIndex: number,
  costBonus: number,
  facilityTax: number,
  sccSurcharge: number,
  alphaTax: number,
  alpha: boolean,
  rigCost = 1,
  exordiumTax = 0,
): JobCostBreakdown {
  const costIndexPart = eiv * costIndex * costBonus * rigCost;
  const taxPart = eiv * facilityTax;
  const sccPart = eiv * sccSurcharge;
  const alphaPart = alpha ? eiv * alphaTax : 0;
  const exordiumPart = eiv * exordiumTax;

  return {
    costIndexPart,
    facilityTax: taxPart,
    sccSurcharge: sccPart,
    alphaTax: alphaPart,
    exordiumTax: exordiumPart,
    total: costIndexPart + taxPart + sccPart + alphaPart + exordiumPart,
  };
}

export function computeManufacturing(input: ManufacturingInput): ManufacturingResult {
  const materials = input.baseMaterials.map((material) => ({
    typeID: material.typeID,
    quantity: materialQuantity(
      material.quantity,
      input.runs,
      input.me,
      input.materialBonus,
      input.rig,
      input.rigs?.material ?? 1,
    ),
  }));

  const eiv = estimatedItemValue(input.baseMaterials, input.runs, input.adjustedPrices);
  const cost = jobCost(
    eiv,
    input.costIndex,
    input.costBonus,
    input.facilityTax,
    input.sccSurcharge,
    input.alphaTax,
    input.alpha,
    input.rigs?.cost ?? 1,
    input.exordiumTax,
  );

  const priceOf = input.materialPrices ?? input.adjustedPrices;
  const materialCost = materials.reduce(
    (sum, material) => sum + material.quantity * (priceOf.get(material.typeID) ?? 0),
    0,
  );

  return {
    materials,
    timeSeconds: jobTimeSeconds(input),
    eiv,
    jobCost: cost.total,
    costBreakdown: cost,
    materialCost,
  };
}

// ---- 利润、任务拆分、采购清单 ----

/** 单个任务最长 30 天（游戏任务时长上限；制造沿用反应口径，未在游戏内单独核对，标「估算」） */
export const MAX_JOB_SECONDS = 30 * 86400;

export interface ManufacturingProfit {
  /** 产物卖出：数量 × 单价 */
  gross: number;
  /** 销售税 + 经纪费 */
  fees: number;
  /** 卖出收入扣费用 */
  netRevenue: number;
  /** 净收入 − 材料 − 任务费 */
  profit: number;
}

/**
 * 利润：卖出价 × (1 − 销售税 − 经纪费) − 材料 − 任务费。
 * 税率用小数（0.075 = 7.5%）。经纪费只在挂卖单时收；直接卖给买单时传 0。
 */
export function manufacturingProfit(
  gross: number,
  materialCost: number,
  jobCostTotal: number,
  salesTax: number,
  brokerFee: number,
): ManufacturingProfit {
  const fees = gross * (Math.max(0, salesTax) + Math.max(0, brokerFee));
  const netRevenue = gross - fees;
  return { gross, fees, netRevenue, profit: netRevenue - materialCost - jobCostTotal };
}

/** 每小时 ISK（按任务时长；时长为 0 返回 undefined） */
export const profitPerHour = (profit: number, seconds: number): number | undefined =>
  seconds > 0 ? (profit / seconds) * 3600 : undefined;

export interface RunSplit {
  /** 每个任务的流程数上限：min(蓝图流程上限, 30 天 ÷ 单流程时长) */
  maxRunsPerJob: number;
  /** 需要的任务数 */
  jobs: number;
  /** 每个任务的流程数（最多相差 1，总和 = runs） */
  perJob: number[];
  /** 拆开后最长的一个任务耗时（秒） */
  longestSeconds: number;
  /** 受限原因：蓝图流程上限 / 30 天 / 不受限 */
  limit: 'blueprint' | 'duration' | 'none';
}

/**
 * 任务拆分提示：单个任务的流程数受 ① 蓝图（BPC）剩余流程 / SDE maxProductionLimit 与 ② 30 天时长限制。
 * 取整是按任务做的，拆开后各任务的材料取整会与合并时不同（用 computeManufacturing 逐个任务算）。
 */
export function splitRuns(runs: number, maxProductionLimit: number, secondsPerRun: number): RunSplit {
  const total = Math.max(1, Math.floor(runs));
  const byDuration = secondsPerRun > 0 ? Math.max(1, Math.floor(MAX_JOB_SECONDS / secondsPerRun)) : Infinity;
  const byBlueprint = Math.max(1, Math.floor(maxProductionLimit));
  const maxRunsPerJob = Math.min(byBlueprint, byDuration);
  const jobs = Math.ceil(total / maxRunsPerJob);
  const base = Math.floor(total / jobs);
  const extra = total - base * jobs;
  const perJob = Array.from({ length: jobs }, (_, index) => base + (index < extra ? 1 : 0));
  const longest = Math.max(...perJob);
  return {
    maxRunsPerJob,
    jobs,
    perJob,
    longestSeconds: Math.round(longest * secondsPerRun),
    limit: jobs === 1 ? 'none' : byDuration < byBlueprint ? 'duration' : 'blueprint',
  };
}

/** 一键复制的采购清单：每行 “名称 x 数量”（与生产链页的采购清单同格式） */
export function shoppingListText(
  materials: readonly BaseMaterial[],
  nameOf: (typeID: number) => string,
): string {
  return materials
    .filter((material) => material.quantity > 0)
    .map((material) => `${nameOf(material.typeID)} x ${material.quantity}`)
    .join('\n');
}
