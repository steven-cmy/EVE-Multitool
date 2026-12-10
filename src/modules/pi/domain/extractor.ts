/**
 * 提取器（ECU）产量模型：一个提取程序里，每个周期的产量随时间衰减，并带一个周期内的波动项。
 *
 * 来源：EVE 开发者文档（esi-docs，「Planetary Industry → Extraction calculation」）给出的社区逆向公式，
 * 常量与 SDE 的 dogma 属性默认值一致（2026-12-02 实测）：
 *   decayFactor = 0.012（属性 1683 ecuDecayFactor），noiseFactor = 0.8（属性 1687 ecuNoiseFactor）。
 * 对第 i 个周期（i 从 0 起）：
 *   barWidth   = cycleTime / 900
 *   t          = (i + 0.5) × barWidth
 *   decayValue = qty / (1 + t × decayFactor)
 *   phaseShift = qty ^ 0.7
 *   sinA = cos(phaseShift + t/12)；sinB = cos(phaseShift/2 + t×0.2)；sinC = cos(t×0.5)
 *   sinStuff   = max((sinA + sinB + sinC) / 3, 0)
 *   产量_i     = floor(barWidth × decayValue × (1 + noiseFactor × sinStuff))
 * 其中 qty 是 ESI 殖民地接口里提取器的 `qty_per_cycle`，cycleTime 是 `cycle_time`（秒）。
 *
 * 核实程度（界面里也如实标注）：
 * - ✔ 公式文本与常量：来自开发者文档，常量与 SDE 默认值一致；本实现与文档示例逐周期对照一致（见单测）。
 * - ✘ 没有用游戏实机 / 已登录的 ESI 殖民地数据对照过（需要 Steven 登录后核对）。
 * - ✘ ESI 的 qty_per_cycle 是否已经包含全部提取头、以及手填“每个头的基础值”是否可以直接相加，没有核实；
 *   手填模式按“每个头各算一遍再相加”处理，是估算。
 */

/** 默认常量：SDE dogma 属性 1683 / 1687 的 defaultValue */
export const DECAY_FACTOR = 0.012;
export const NOISE_FACTOR = 0.8;

export interface ExtractorConstants {
  decayFactor: number;
  noiseFactor: number;
}

export const DEFAULT_CONSTANTS: ExtractorConstants = { decayFactor: DECAY_FACTOR, noiseFactor: NOISE_FACTOR };

/** 一个程序一共有几个完整周期 */
export const cycleCount = (durationSeconds: number, cycleTimeSeconds: number): number =>
  cycleTimeSeconds > 0 && durationSeconds > 0 ? Math.floor(durationSeconds / cycleTimeSeconds) : 0;

/** 公式里的 sinStuff（0..1）：周期内的波动，和周期序号、基础值相关 */
const noiseTerm = (qty: number, t: number): number => {
  const phaseShift = Math.pow(qty, 0.7);
  const sinA = Math.cos(phaseShift + t * (1 / 12));
  const sinB = Math.cos(phaseShift / 2 + t * 0.2);
  const sinC = Math.cos(t * 0.5);
  return Math.max((sinA + sinB + sinC) / 3, 0);
};

/** 第 cycle 个周期（从 0 起）的产量，向下取整 */
export function cycleYield(
  qtyPerCycle: number,
  cycleTimeSeconds: number,
  cycle: number,
  constants: ExtractorConstants = DEFAULT_CONSTANTS,
): number {
  if (!(qtyPerCycle > 0) || !(cycleTimeSeconds > 0)) return 0;
  const barWidth = cycleTimeSeconds / 900;
  const t = (cycle + 0.5) * barWidth;
  const decayValue = qtyPerCycle / (1 + t * constants.decayFactor);
  const barHeight = decayValue * (1 + constants.noiseFactor * noiseTerm(qtyPerCycle, t));
  return Math.floor(barWidth * barHeight);
}

/** 每个周期的产量序列 */
export const cycleYields = (
  qtyPerCycle: number,
  cycleTimeSeconds: number,
  cycles: number,
  constants: ExtractorConstants = DEFAULT_CONSTANTS,
): number[] => Array.from({ length: Math.max(0, cycles) }, (_, i) => cycleYield(qtyPerCycle, cycleTimeSeconds, i, constants));

/** 去掉波动项只算衰减的产量（波动项为 0 时的下界），向下取整 */
export const decayOnlyYield = (
  qtyPerCycle: number,
  cycleTimeSeconds: number,
  cycle: number,
  constants: ExtractorConstants = DEFAULT_CONSTANTS,
): number => {
  const barWidth = cycleTimeSeconds / 900;
  const t = (cycle + 0.5) * barWidth;
  return Math.floor(barWidth * (qtyPerCycle / (1 + t * constants.decayFactor)));
};

export interface ProgramInput {
  /** 每个头的基础值（ESI 的 qty_per_cycle 直接填一个头，头数 1） */
  qtyPerCycle: number;
  cycleTimeSeconds: number;
  durationSeconds: number;
  /** 提取头数；每个头各算一遍再相加（估算） */
  heads?: number;
  constants?: ExtractorConstants;
}

export interface ProgramSummary {
  cycles: number;
  perCycle: number[];
  total: number;
  /** 平均每小时（总量 / 程序时长） */
  perHour: number;
  /** 第一个周期的小时速率 */
  startPerHour: number;
  /** 最后一个周期的小时速率 */
  endPerHour: number;
  /** 总量下界（波动项恒为 0）和上界（波动项恒为 1）；真实值在其间 */
  totalLow: number;
  totalHigh: number;
}

export function programSummary(input: ProgramInput): ProgramSummary {
  const constants = input.constants ?? DEFAULT_CONSTANTS;
  const heads = Math.max(1, Math.floor(input.heads ?? 1));
  const cycles = cycleCount(input.durationSeconds, input.cycleTimeSeconds);
  const single = cycleYields(input.qtyPerCycle, input.cycleTimeSeconds, cycles, constants);
  const perCycle = single.map((value) => value * heads);
  const total = perCycle.reduce((sum, value) => sum + value, 0);
  const hours = (cycles * input.cycleTimeSeconds) / 3600;
  const toRate = (value: number) => (value * 3600) / input.cycleTimeSeconds;
  const barWidth = input.cycleTimeSeconds / 900;
  let totalLow = 0;
  let totalHigh = 0;
  for (let i = 0; i < cycles; i++) {
    const t = (i + 0.5) * barWidth;
    const decayed = barWidth * (input.qtyPerCycle / (1 + t * constants.decayFactor));
    totalLow += Math.floor(decayed) * heads;
    totalHigh += Math.floor(decayed * (1 + constants.noiseFactor)) * heads;
  }
  return {
    cycles,
    perCycle,
    total,
    perHour: hours > 0 ? total / hours : 0,
    startPerHour: perCycle.length > 0 ? toRate(perCycle[0]!) : 0,
    endPerHour: perCycle.length > 0 ? toRate(perCycle[perCycle.length - 1]!) : 0,
    totalLow,
    totalHigh,
  };
}
