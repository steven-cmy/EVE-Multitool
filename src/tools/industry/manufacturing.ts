/**
 * 单个制造任务的纯计算（不依赖 Vue / Pinia / axios）。
 *
 * 公式来源：EVE University Wiki + 游戏工业窗口截图（见 fixtures/industry）。
 * 测试数据来源见 constants.ts 与方案 I2。
 *
 * 各公式的核对状态（已核对 / 估算）登记在 formulaSources.ts。
 */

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
}

export interface RigEffect {
  /** 材料百分比（属性 2594，通常负数） */
  materialPercent: number;
  /** 时间百分比（属性 2593） */
  timePercent: number;
  /** 安全等级系数（2355 / 2356 / 2357 之一） */
  securityMultiplier: number;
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
  skills: ManufacturingSkillLevels;
  /** 设施税，例如 NPC 空间站 0.0025 */
  facilityTax: number;
  /** SCC 附加费，通常 0.04 */
  sccSurcharge: number;
  /** Alpha 克隆税，通常 0.0025 */
  alphaTax: number;
  alpha: boolean;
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
): number {
  const meFactor = 1 - Math.min(10, Math.max(0, me)) / 100;
  const rigFactor = rig ? 1 + (rig.materialPercent * rig.securityMultiplier) / 100 : 1;
  const raw = runs * base * meFactor * materialBonus * rigFactor;
  const total = Math.ceil(roundTo2(raw));
  return Math.max(runs, total);
}

/** 任务时间（秒）：基础时间 × 流程 × TE × 建筑 × 改装件 × 两个技能的每级加成 */
export function jobTimeSeconds(input: ManufacturingInput): number {
  const teFactor = 1 - Math.min(20, Math.max(0, input.te)) / 100;
  const rigFactor = input.rig ? 1 + (input.rig.timePercent * input.rig.securityMultiplier) / 100 : 1;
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
    advancedFactor;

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
): JobCostBreakdown {
  const costIndexPart = eiv * costIndex * costBonus;
  const taxPart = eiv * facilityTax;
  const sccPart = eiv * sccSurcharge;
  const alphaPart = alpha ? eiv * alphaTax : 0;

  return {
    costIndexPart,
    facilityTax: taxPart,
    sccSurcharge: sccPart,
    alphaTax: alphaPart,
    total: costIndexPart + taxPart + sccPart + alphaPart,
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
