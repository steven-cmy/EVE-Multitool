/**
 * 流动性评分（0–100）。这是本工具自己的经验口径，不是游戏或 ESI 的指标：
 *
 * - 日均成交额（默认权重 40）：对数刻度，100 万 ISK → 0，1000 亿 → 100
 * - 日均订单数（20）：对数刻度，1 笔 → 0，1000 笔 → 100
 * - 活跃天数占比（20）：窗口内有成交的天数
 * - 当前价差（20）：0% → 100，50% 及以上 → 0
 *
 * 权重可由用户调整，按参与计算的项归一化；没有价差时价差项不参与，其余按比例放大。
 */
import type { HistoryEntry } from '@/core/capabilities/prices/source';
import { DEFAULT_LIQUIDITY_WEIGHTS, LIQUIDITY_PARTS, type LiquidityWeights } from './chartSettings';
import { dayTime, isoDate } from './indicators';

export interface Liquidity {
  /** 参与计算的项权重全为 0 时没有分数 */
  score: number | undefined;
  /** 日均成交量 / 成交额按整个窗口的自然日平均 */
  dailyVolume: number;
  dailyTurnover: number;
  dailyOrders: number;
  activeDays: number;
  window: number;
  parts: { turnover: number; orders: number; activity: number; spread: number | undefined };
}

const clamp = (value: number) => Math.min(100, Math.max(0, value));

const logScore = (value: number, floor: number, ceiling: number) =>
  value > floor ? clamp((Math.log10(value / floor) / Math.log10(ceiling / floor)) * 100) : 0;

/** 每项权重占总权重的百分比（用于显示）；全为 0 时都是 0 */
export function weightShares(weights: Readonly<LiquidityWeights>): LiquidityWeights {
  const total = LIQUIDITY_PARTS.reduce((sum, part) => sum + weights[part], 0);
  return Object.fromEntries(
    LIQUIDITY_PARTS.map((part) => [part, total > 0 ? (weights[part] / total) * 100 : 0]),
  ) as LiquidityWeights;
}

/**
 * `today` 是窗口的结束日（默认取最后一条历史）。长期没有成交的物品应当传入
 * 市场的最新日期，否则会把很久以前的活跃期算进来。
 */
export function liquidityOf(
  entries: HistoryEntry[],
  window: number,
  spreadPercent?: number,
  today: string = entries[entries.length - 1]?.date ?? '',
  weights: Readonly<LiquidityWeights> = DEFAULT_LIQUIDITY_WEIGHTS,
): Liquidity {
  const from = today ? isoDate(dayTime(today) - (window - 1) * 86_400_000) : '';
  const rows = entries.filter((entry) => entry.date >= from && entry.date <= today);
  const sum = (pick: (entry: HistoryEntry) => number) =>
    rows.reduce((total, entry) => total + pick(entry), 0);

  const dailyVolume = sum((entry) => entry.volume) / window;
  const dailyTurnover = sum((entry) => entry.average * entry.volume) / window;
  const dailyOrders = sum((entry) => entry.orderCount) / window;

  const parts = {
    turnover: logScore(dailyTurnover, 1e6, 1e11),
    orders: logScore(dailyOrders, 1, 1000),
    activity: clamp((rows.length / window) * 100),
    spread: spreadPercent === undefined ? undefined : clamp(100 - spreadPercent * 2),
  };

  let weighted = 0;
  let total = 0;
  for (const part of LIQUIDITY_PARTS) {
    const value = parts[part];
    if (value !== undefined) {
      weighted += value * weights[part];
      total += weights[part];
    }
  }

  return {
    score: total > 0 ? Math.round(weighted / total) : undefined,
    dailyVolume,
    dailyTurnover,
    dailyOrders,
    activeDays: rows.length,
    window,
    parts,
  };
}
