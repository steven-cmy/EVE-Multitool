/**
 * 采矿计算引擎：纯函数，不依赖 SDE / 界面。
 *
 * 口径（SDE 属性 + EVE University Wiki「Mining」「Mining crystals」「Stacking penalties」，
 * 见 formulaSources 登记；只引用公式与数字）：
 * - 每周期采矿量 = 模块基础采矿量（属性 77）× 晶体产量倍数 × Π(1 + 产量加成%)
 * - 周期 = 模块基础周期（属性 73，毫秒）× 晶体周期倍数 × Π(1 + 周期加成%)
 * - 技能、舰船加成、植入体不受堆叠惩罚；采矿增幅器（Mining Laser Upgrade）和指挥爆发有堆叠惩罚
 *   （正负效果各自分开计算，按绝对值从大到小，第 n 个乘 e^-((n-1)/2.67)²）
 * - 残渣：每周期有 p% 的概率额外浪费 m 倍采矿量，只让矿体消耗得更快，不影响每小时采到的量
 * - 压缩：压缩矿与原矿一一对应（SDE 里两者每份个数与产出相同），体积缩小，运输量随之缩小
 * 暴击（随机的额外产量）和无人机产量没有纳入，用「额外 m³/小时」手填。
 */
import { applyPercents } from './harvest/engine';
import { compareOptions, type ReprocessAdvice } from '../../reprocess/domain/compare';

export { applyPercents };

/** 堆叠惩罚第 index（从 0 起）个效果的有效率：e^-((index)/2.67)² */
export const stackingFactor = (index: number): number => Math.exp(-((index / 2.67) ** 2));

/**
 * 一组百分数加成合起来的乘数，受堆叠惩罚：正、负分开，各自按绝对值从大到小，
 * 第 n 个效果乘 stackingFactor(n - 1)。例：三个 +10% → 1.1 × 1.0869 × 1.0571。
 */
export function stackedMultiplier(percents: readonly number[]): number {
  const side = (list: number[]): number =>
    list
      .sort((a, b) => Math.abs(b) - Math.abs(a))
      .reduce((product, percent, index) => product * (1 + (percent / 100) * stackingFactor(index)), 1);
  const finite = percents.filter((percent) => Number.isFinite(percent) && percent !== 0);
  return side(finite.filter((percent) => percent > 0)) * side(finite.filter((percent) => percent < 0));
}

export interface MiningInput {
  /** 模块基础采矿量（m³/周期） */
  amount: number;
  /** 模块基础周期（毫秒） */
  durationMs: number;
  moduleCount: number;
  /** 晶体产量倍数（没有晶体或不匹配当前矿石填 1） */
  crystalYield?: number;
  /** 晶体周期倍数（同上填 1） */
  crystalDuration?: number;
  /** 产量加成（不受堆叠惩罚：技能、舰船、植入体、舰船角色加成） */
  yieldPercents?: readonly number[];
  /** 产量加成（受堆叠惩罚：采矿增幅器） */
  penalizedYieldPercents?: readonly number[];
  /** 周期加成（不受堆叠惩罚，缩短为负） */
  durationPercents?: readonly number[];
  /** 周期加成（受堆叠惩罚：冰采集增幅器、指挥爆发） */
  penalizedDurationPercents?: readonly number[];
  /** 残渣概率（百分数）与残渣体积倍数，已含晶体加成 */
  wasteProbability?: number;
  wasteMultiplier?: number;
  /** 无人机等其它产量（m³/小时，手填） */
  extraM3PerHour?: number;
  /** 采矿舱容量（m³），没有就不算装满时间 */
  holdCapacity?: number;
  /** 往返卸货一趟的秒数；0 表示没有往返（例如有人接货） */
  roundTripSeconds?: number;
}

export interface MiningResult {
  cycleSeconds: number;
  /** 单个模块每周期采矿量（m³） */
  cycleYield: number;
  /** 全部模块每小时采矿量（不含额外产量） */
  moduleM3PerHour: number;
  /** 含额外产量的每小时采矿量 */
  m3PerHour: number;
  wasteProbability: number;
  wasteMultiplier: number;
  /** 每采到 1 单位，矿体里实际消耗的单位数（≥ 1） */
  rockPerCollected: number;
  /** 装满采矿舱要的秒数；没有舱容量或没有产量时 undefined */
  holdFillSeconds: number | undefined;
  /** 计入往返卸货后，时间中真正在采矿的比例（0–1） */
  utilisation: number;
  /** 计入往返卸货后的每小时采矿量 */
  effectiveM3PerHour: number;
}

export function computeMining(input: MiningInput): MiningResult {
  const count = Math.max(0, Math.floor(input.moduleCount));
  const cycleMs =
    input.durationMs *
    (input.crystalDuration ?? 1) *
    applyPercents(1, input.durationPercents) *
    stackedMultiplier(input.penalizedDurationPercents ?? []);
  const cycleSeconds = cycleMs / 1000;
  const cycleYield =
    input.amount *
    (input.crystalYield ?? 1) *
    applyPercents(1, input.yieldPercents) *
    stackedMultiplier(input.penalizedYieldPercents ?? []);
  const moduleM3PerHour = cycleSeconds > 0 ? (count * cycleYield * 3600) / cycleSeconds : 0;
  const extra = Number.isFinite(input.extraM3PerHour) ? Math.max(0, input.extraM3PerHour ?? 0) : 0;
  const m3PerHour = moduleM3PerHour + extra;

  const wasteProbability = Math.min(100, Math.max(0, input.wasteProbability ?? 0));
  const wasteMultiplier = Math.max(0, input.wasteMultiplier ?? 0);

  let holdFillSeconds: number | undefined;
  if (input.holdCapacity !== undefined && input.holdCapacity > 0 && m3PerHour > 0) {
    holdFillSeconds = (input.holdCapacity / m3PerHour) * 3600;
  }
  const trip = Math.max(0, input.roundTripSeconds ?? 0);
  const utilisation =
    holdFillSeconds !== undefined && trip > 0 ? holdFillSeconds / (holdFillSeconds + trip) : 1;

  return {
    cycleSeconds,
    cycleYield,
    moduleM3PerHour,
    m3PerHour,
    wasteProbability,
    wasteMultiplier,
    rockPerCollected: 1 + (wasteProbability / 100) * wasteMultiplier,
    holdFillSeconds,
    utilisation,
    effectiveM3PerHour: m3PerHour * utilisation,
  };
}

/**
 * 压缩比：每个原矿压缩出几个压缩矿。
 * 用“每个单位的精炼产出”对比：压缩矿每单位产出 ÷ 原矿每单位产出 的倒数。
 * 找不到共同的材料时返回 undefined（调用方按 1:1 处理并标注）。
 */
export function compressionUnitsPerRaw(
  raw: { portionSize: number; materials: readonly { materialTypeID: number; quantity: number }[] },
  compressed: { portionSize: number; materials: readonly { materialTypeID: number; quantity: number }[] },
): number | undefined {
  const rawSize = raw.portionSize > 0 ? raw.portionSize : 1;
  const compressedSize = compressed.portionSize > 0 ? compressed.portionSize : 1;
  for (const material of raw.materials) {
    const other = compressed.materials.find((entry) => entry.materialTypeID === material.materialTypeID);
    if (!other || other.quantity <= 0 || material.quantity <= 0) continue;
    // 一个压缩矿相当于几个原矿 = (压缩每单位产出) / (原矿每单位产出)
    const rawPerCompressed = other.quantity / compressedSize / (material.quantity / rawSize);
    return rawPerCompressed > 0 ? 1 / rawPerCompressed : undefined;
  }
  return undefined;
}

export type SellOption = 'raw' | 'compressed' | 'refine';

export interface OreValueInput {
  /** 本次选择的采矿量（m³/小时，已计入往返卸货） */
  m3PerHour: number;
  /** 原矿单个体积（m³） */
  rawVolume: number;
  rawPrice: number;
  /** 压缩矿：每个原矿压缩出几个、单个体积、价格；没有压缩矿时都不填 */
  compressedPerRaw?: number;
  compressedVolume?: number;
  compressedPrice?: number;
  /** 每个原矿的精炼价值（ISK，已含产率与税）；缺价时为 undefined */
  refinedPerRaw?: number;
  /** 精炼用到的任一价格缺失 */
  refinedMissingPrice?: boolean;
}

export interface OreValue {
  /** 每小时采到的原矿个数 */
  rawUnitsPerHour: number;
  rawIskPerHour: number;
  compressedIskPerHour: number | undefined;
  refinedIskPerHour: number | undefined;
  /** 每小时压缩矿的运输体积（m³） */
  compressedM3PerHour: number | undefined;
  /** 三种卖法里最高的一个（价格缺失的不参与） */
  best: SellOption | undefined;
  bestIskPerHour: number;
  /** 直接卖（原矿/压缩矿取高者）和精炼哪个更划算 */
  refineAdvice: ReprocessAdvice;
}

export function computeOreValue(input: OreValueInput): OreValue {
  const rawUnitsPerHour = input.rawVolume > 0 ? input.m3PerHour / input.rawVolume : 0;
  const rawIskPerHour = rawUnitsPerHour * input.rawPrice;

  const hasCompressed =
    input.compressedVolume !== undefined && input.compressedPrice !== undefined;
  const compressedUnits = rawUnitsPerHour * (input.compressedPerRaw ?? 1);
  const compressedIskPerHour = hasCompressed ? compressedUnits * (input.compressedPrice ?? 0) : undefined;
  const compressedM3PerHour = hasCompressed ? compressedUnits * (input.compressedVolume ?? 0) : undefined;

  const refinedIskPerHour =
    input.refinedPerRaw !== undefined ? rawUnitsPerHour * input.refinedPerRaw : undefined;

  const options: [SellOption, number][] = [];
  if (input.rawPrice > 0) options.push(['raw', rawIskPerHour]);
  if (compressedIskPerHour !== undefined && (input.compressedPrice ?? 0) > 0) {
    options.push(['compressed', compressedIskPerHour]);
  }
  if (refinedIskPerHour !== undefined && !input.refinedMissingPrice) {
    options.push(['refine', refinedIskPerHour]);
  }
  options.sort((a, b) => b[1] - a[1]);

  const direct = Math.max(rawIskPerHour, compressedIskPerHour ?? 0);
  const refineAdvice =
    refinedIskPerHour === undefined
      ? 'unknown'
      : compareOptions(direct, refinedIskPerHour, !!input.refinedMissingPrice || direct <= 0);

  return {
    rawUnitsPerHour,
    rawIskPerHour,
    compressedIskPerHour,
    refinedIskPerHour,
    compressedM3PerHour,
    best: options[0]?.[0],
    bestIskPerHour: options[0]?.[1] ?? 0,
    refineAdvice,
  };
}

/** 运输船一小时要跑几趟；没有容量返回 undefined */
export function haulTripsPerHour(m3PerHour: number, capacity: number | undefined): number | undefined {
  if (!capacity || capacity <= 0 || !Number.isFinite(m3PerHour)) return undefined;
  return Math.max(0, m3PerHour) / capacity;
}

/** 晶体对一种矿石是否生效：晶体的类型列表里包含这个矿石（或它的压缩版本不算，只看原矿） */
export function crystalMatchesOre(
  list: { typeIDs: ReadonlySet<number>; groupIDs: ReadonlySet<number> } | undefined,
  ore: { typeID: number; groupID: number },
): boolean {
  if (!list) return false;
  return list.typeIDs.has(ore.typeID) || list.groupIDs.has(ore.groupID);
}
