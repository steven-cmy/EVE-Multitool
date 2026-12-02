/**
 * 采集（气云）计算引擎：纯函数，不依赖 SDE / 界面。
 *
 * 口径（SDE 属性 + EVE University Wiki「Gas cloud harvesting」，见 formulaSources 登记）：
 * - 每周期采集量 = 模块基础采集量（属性 77）× Π(1 + 产量加成%)
 * - 周期 = 模块基础周期（属性 73，毫秒）× Π(1 + 周期加成%)，周期缩短即产量上升
 * - 技能（舰船技能）、舰船角色加成、植入体、指挥爆发都是 postPercent（SDE operation 6），
 *   彼此相乘、不受堆叠惩罚（来源：舰船/植入体 effect 的 modifierInfo）
 * - 残渣：每个周期有 `wasteProbability`% 的概率额外浪费 `wasteMultiplier` 倍的采集量。
 *   不影响每小时采集到的量，只让气云被消耗得更快：每采到 1 单位，云里实际消耗 1 + p × m 单位
 * - 同时能装几个模块由 Gas Cloud Harvesting 技能等级决定（每级一个），也受炮台/高槽数限制
 */

/** Gas Cloud Harvesting 技能 typeID */
export const GAS_CLOUD_HARVESTING_SKILL_ID = 25544;

export type HarvestModuleKind = 'scoop' | 'harvester';

export interface HarvestModule {
  typeID: number;
  kind: HarvestModuleKind;
  /** 每周期采集量（m³），SDE 属性 77 */
  amount: number;
  /** 周期（毫秒），SDE 属性 73 */
  durationMs: number;
  /** 残渣体积倍数，SDE 属性 3153 */
  wasteMultiplier: number;
  /** 残渣概率（百分数），SDE 属性 3154 */
  wasteProbability: number;
  /** 使用所需的 Gas Cloud Harvesting 等级，SDE 属性 277 */
  requiredLevel: number;
}

/** 依次乘上 (1 + p/100)；undefined 与空数组都是不变 */
export function applyPercents(base: number, percents: readonly number[] | undefined): number {
  let value = base;
  for (const percent of percents ?? []) value *= 1 + percent / 100;
  return value;
}

/** 同时能装几个采集模块：技能等级与舰船槽位（炮台/高槽）取小 */
export function moduleLimit(skillLevel: number, slots: number | undefined): number {
  const bySkill = Math.max(0, Math.min(5, Math.floor(skillLevel)));
  if (slots === undefined) return bySkill;
  return Math.max(0, Math.min(bySkill, Math.floor(slots)));
}

/** 技能等级是否够用这个模块 */
export const canUseModule = (module: Pick<HarvestModule, 'requiredLevel'>, skillLevel: number): boolean =>
  skillLevel >= module.requiredLevel;

export interface HarvestInput {
  module: HarvestModule;
  moduleCount: number;
  /** 采集量加成（百分数，例如 Venture 角色加成 +100） */
  yieldPercents?: readonly number[];
  /** 周期加成（百分数，缩短为负，例如 -5×5 级技能 → -25） */
  durationPercents?: readonly number[];
  /** 残渣概率修正（百分数，相对值；Mining Laser Efficiency 爆发为负） */
  wasteProbabilityPercents?: readonly number[];
  /** 采矿舱/气体舱容量（m³），没有就不算装满时间 */
  holdCapacity?: number;
  /** 一单位气体的体积（m³） */
  unitVolume: number;
  /** 一单位气体的价格（ISK） */
  unitPrice?: number;
}

export interface HarvestResult {
  /** 实际周期（秒） */
  cycleSeconds: number;
  /** 单个模块每周期采集量（m³） */
  cycleYield: number;
  /** 全部模块每小时采集量（m³） */
  m3PerHour: number;
  unitsPerHour: number;
  iskPerHour: number;
  /** 实际残渣概率（百分数，限制在 0–100） */
  wasteProbability: number;
  /** 每采到 1 单位，气云里实际消耗的单位数（≥ 1） */
  cloudUnitsPerCollected: number;
  /** 采到的量占云被消耗量的比例（0–1） */
  cloudEfficiency: number;
  /** 每小时云里被消耗的单位数（含残渣） */
  cloudUnitsConsumedPerHour: number;
  /** 舱装满需要的秒数；没有舱容量或没有产量时为 undefined */
  holdFillSeconds: number | undefined;
  /** 装满一舱的单位数 */
  holdUnits: number | undefined;
  /** 装满一舱的价值（ISK） */
  holdValue: number | undefined;
}

export function computeHarvest(input: HarvestInput): HarvestResult {
  const { module } = input;
  const count = Math.max(0, Math.floor(input.moduleCount));
  const cycleSeconds = applyPercents(module.durationMs, input.durationPercents) / 1000;
  const cycleYield = applyPercents(module.amount, input.yieldPercents);
  const m3PerHour = cycleSeconds > 0 ? (count * cycleYield * 3600) / cycleSeconds : 0;
  const unitVolume = input.unitVolume > 0 ? input.unitVolume : 0;
  const unitsPerHour = unitVolume > 0 ? m3PerHour / unitVolume : 0;
  const iskPerHour = unitsPerHour * (input.unitPrice ?? 0);

  const wasteProbability = Math.min(
    100,
    Math.max(0, applyPercents(module.wasteProbability, input.wasteProbabilityPercents)),
  );
  const cloudUnitsPerCollected = 1 + (wasteProbability / 100) * module.wasteMultiplier;

  let holdFillSeconds: number | undefined;
  let holdUnits: number | undefined;
  let holdValue: number | undefined;
  if (input.holdCapacity !== undefined && input.holdCapacity > 0 && m3PerHour > 0) {
    holdFillSeconds = (input.holdCapacity / m3PerHour) * 3600;
    holdUnits = unitVolume > 0 ? input.holdCapacity / unitVolume : undefined;
    holdValue = holdUnits !== undefined ? holdUnits * (input.unitPrice ?? 0) : undefined;
  }

  return {
    cycleSeconds,
    cycleYield,
    m3PerHour,
    unitsPerHour,
    iskPerHour,
    wasteProbability,
    cloudUnitsPerCollected,
    cloudEfficiency: 1 / cloudUnitsPerCollected,
    cloudUnitsConsumedPerHour: unitsPerHour * cloudUnitsPerCollected,
    holdFillSeconds,
    holdUnits,
    holdValue,
  };
}

/** 采完一团 `cloudUnits` 单位的云需要多久（秒）；没有产量返回 undefined */
export function cloudHarvestSeconds(cloudUnits: number, result: HarvestResult): number | undefined {
  if (result.cloudUnitsConsumedPerHour <= 0 || cloudUnits <= 0) return undefined;
  return (cloudUnits / result.cloudUnitsConsumedPerHour) * 3600;
}

/** 采完一团云实际能装走多少单位（云被消耗的一部分变成残渣） */
export const cloudCollectedUnits = (cloudUnits: number, result: HarvestResult): number =>
  Math.max(0, cloudUnits) * result.cloudEfficiency;
