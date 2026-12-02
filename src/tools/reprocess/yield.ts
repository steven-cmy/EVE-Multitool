/**
 * 精炼（Reprocessing）计算。
 *
 * 公式来源：EVE University Wiki /Reprocessing（2026-11-28 核对）。
 * 注意 Wiki 正文的例子写成 69.9%，但同一页的表格是 69.57%，且 1200 份斜长岩
 * ×175 三钛 × 69.575% ≈ 146,107，与截图里的 146,107 一致 —— 69.9% 是笔误。
 *
 * NPC 空间站：yield = base × (1 + R×0.03) × (1 + Re×0.02) × (1 + Op×0.02) × (1 + Im)
 * Upwell：(50 + Rm)/100 × (1 + Sec) × (1 + Sm) × (1 + R×0.03) × (1 + Re×0.02) × (1 + Op×0.02) × (1 + Im)
 */

export type FacilityType = 'npc' | 'athanor' | 'tatara' | 'upwell';
export type RigType = 'none' | 't1' | 't2';
export type SecurityType = 'high' | 'low' | 'null';

export interface ReprocessParams {
  facility: FacilityType;
  /** NPC 空间站的设备效率（0.3~0.5），默认 0.5 */
  stationEfficiency: number;
  rig: RigType;
  security: SecurityType;
  reprocessing: number;
  efficiency: number;
  oreProcessing: number;
  /** 0 / 0.01 / 0.02 / 0.04 */
  implant: number;
}

const RIG_MODIFIER: Record<RigType, number> = { none: 0, t1: 1, t2: 3 };
const SECURITY_MODIFIER: Record<SecurityType, number> = { high: 0, low: 0.06, null: 0.12 };
const STRUCTURE_MODIFIER: Record<FacilityType, number> = {
  npc: 0,
  upwell: 0,
  athanor: 0.02,
  tatara: 0.055,
};

const clampLevel = (level: number): number =>
  Math.min(5, Math.max(0, Number.isFinite(level) ? level : 0));

/** 技能与植入体的乘数：(1 + R×0.03)(1 + Re×0.02)(1 + Op×0.02)(1 + Im) */
export function skillMultiplier(params: ReprocessParams): number {
  return (
    (1 + clampLevel(params.reprocessing) * 0.03) *
    (1 + clampLevel(params.efficiency) * 0.02) *
    (1 + clampLevel(params.oreProcessing) * 0.02) *
    (1 + params.implant)
  );
}

/** 精炼总产率（0~1） */
export function computeYield(params: ReprocessParams): number {
  const skills = skillMultiplier(params);

  if (params.facility === 'npc') {
    const base = Number.isFinite(params.stationEfficiency) ? params.stationEfficiency : 0.5;
    return base * skills;
  }

  const rigModifier = RIG_MODIFIER[params.rig];
  // 安全等级加成只在装了改装件时生效
  const securityBonus = params.rig === 'none' ? 0 : SECURITY_MODIFIER[params.security];
  const base = (50 + rigModifier) / 100;

  return base * (1 + securityBonus) * (1 + STRUCTURE_MODIFIER[params.facility]) * skills;
}

export interface TypeMaterial {
  materialTypeID: number;
  quantity: number;
}

/**
 * 一份 portionSize 的产出：每份各自向下取整。
 * 游戏实际是对“整批”总量取整（见 reprocessBatchOutput），这个按份取整的版本会偏低，仅保留兼容。
 */
export function reprocessOutput(
  materials: TypeMaterial[],
  yieldRatio: number,
): { typeID: number; quantity: number }[] {
  return materials.map((material) => ({
    typeID: material.materialTypeID,
    quantity: Math.floor(material.quantity * yieldRatio),
  }));
}

/**
 * 整批产出：floor(份数 × 每份材料数 × 产率)。游戏对整批总量取整，而不是每份各自取整。
 * 例（EVE University Wiki）：1200 份斜长岩 ×175 三钛 ×69.575% = 146,107.5 → 146,107。
 * 乘积先加 1e-9 再取整，避免刚好是整数的结果（如 58443）被浮点误差压低 1。
 */
export function reprocessBatchOutput(
  materials: TypeMaterial[],
  yieldRatio: number,
  portions: number,
): { typeID: number; quantity: number }[] {
  const count = Number.isFinite(portions) && portions > 0 ? Math.floor(portions) : 0;
  return materials.map((material) => ({
    typeID: material.materialTypeID,
    quantity: Math.floor(count * material.quantity * yieldRatio + 1e-9),
  }));
}

export interface PriceLookup {
  (typeID: number): number;
}

/**
 * 每单位原矿（1 个，不是 1 份）的精炼价值：
 * Σ quantity × yield × 矿物价格 × (1 - 税率) / portionSize（期望值，不取整）
 * 游戏只对整批总量取整，大批量下取整误差可以忽略，所以这里不取整。
 */
export function refinedValuePerUnit(
  materials: TypeMaterial[],
  yieldRatio: number,
  portionSize: number,
  tax: number,
  priceOf: PriceLookup,
): number {
  const size = portionSize > 0 ? portionSize : 1;
  const gross = materials.reduce(
    (sum, material) => sum + material.quantity * yieldRatio * priceOf(material.materialTypeID),
    0,
  );
  const effectiveTax = Math.min(1, Math.max(0, Number.isFinite(tax) ? tax : 0));
  return (gross * (1 - effectiveTax)) / size;
}

/**
 * 残骸（模块与舰船精炼出的金属废料）：只吃 Scrapmetal Processing，直接乘在设施基础产率上，
 * 不受植入体、改装件和建筑加成影响。
 * NPC 站基础产率 30%~50%，Upwell 建筑固定 50%。满技能最高 55%。
 * 来源：EVE University Wiki /Reprocessing「Scrapmetal reprocessing」。
 */
export function computeScrapYield(params: {
  facility: FacilityType;
  stationEfficiency: number;
  scrapmetal: number;
}): number {
  const base =
    params.facility === 'npc'
      ? Number.isFinite(params.stationEfficiency)
        ? params.stationEfficiency
        : 0.5
      : 0.5;
  return base * (1 + clampLevel(params.scrapmetal) * 0.02);
}

/** NPC 站默认抽成：声望为 0 时 5% */
export const NPC_BASE_TAX = 0.05;

/**
 * NPC 站精炼税：抽成随有效声望线性下降，声望 6.67 时降到 0。
 * 即 tax = take × (1 - 0.15 × standing)，take 缺省 5%。
 * 端点（0 声望 5%、6.67 声望 0%）来自 Wiki；中间点按线性推算，标“估算”。
 * 有效声望取个人与军团中较高者（含 Connections 加成），由使用者自己填。
 */
export function npcStationTax(standing: number, take: number = NPC_BASE_TAX): number {
  const s = Number.isFinite(standing) ? Math.min(10, Math.max(-10, standing)) : 0;
  const base = Number.isFinite(take) && take >= 0 ? take : NPC_BASE_TAX;
  return Math.min(1, Math.max(0, base * (1 - 0.15 * s)));
}

/** 物品的“精炼技能”属性（reprocessingSkillType）：矿石、冰、月矿都靠它指向具体的精炼技能 */
export const REPROCESSING_SKILL_ATTRIBUTE_ID = 790;
/** 技能 typeID：Reprocessing / Reprocessing Efficiency / Scrapmetal Processing（SDE 实测） */
export const REPROCESSING_SKILL_ID = 3385;
export const REPROCESSING_EFFICIENCY_SKILL_ID = 3389;
export const SCRAPMETAL_SKILL_ID = 12196;

/**
 * 读出物品的具体精炼技能 typeID（dogma 属性 790）。
 * 注意：矿石的“技能需求”是 Mining，不是精炼技能，所以不能从需求里挑。没有该属性返回 undefined。
 */
export function reprocessingSkillOf(
  attributes: readonly { attributeID: number; value: number }[] | undefined,
): number | undefined {
  const entry = attributes?.find((item) => item.attributeID === REPROCESSING_SKILL_ATTRIBUTE_ID);
  return entry && entry.value > 0 ? entry.value : undefined;
}

/** 取某个技能等级；缺失时按 fallback（默认 0） */
export function skillLevelOf(
  levels: Record<number, number>,
  skillID: number | undefined,
  fallback = 0,
): number {
  if (skillID === undefined) return fallback;
  const value = levels[skillID];
  return typeof value === 'number' && Number.isFinite(value) ? clampLevel(value) : fallback;
}
