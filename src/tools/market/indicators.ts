/**
 * 日线指标的纯函数。ESI 历史会跳过没有成交的日子，所以所有周期都按
 * **有成交的天数**计算；输出和输入等长，数据不够一个周期时是 `undefined`。
 */
import type { HistoryEntry } from '@/core/capabilities/prices/source';
import type { HistoryRange, MaType, PriceBasis, VolumeMetric } from './chartSettings';

export type Series = (number | undefined)[];

const DAY_MS = 86_400_000;

export const dayTime = (date: string): number => Date.parse(`${date}T00:00:00Z`);

export const isoDate = (time: number): string => new Date(time).toISOString().slice(0, 10);

export const priceOf = (entry: HistoryEntry, basis: PriceBasis): number =>
  basis === 'mid' ? (entry.highest + entry.lowest) / 2 : entry[basis];

export const metricOf = (entry: HistoryEntry, metric: VolumeMetric): number => {
  if (metric === 'turnover') {
    return entry.average * entry.volume;
  }
  return metric === 'orders' ? entry.orderCount : entry.volume;
};

/** 把当日最高/最低限制在 `[均价 / factor, 均价 × factor]` */
export const trimSpikes = (entries: HistoryEntry[], factor: number): HistoryEntry[] =>
  entries.map((entry) => ({
    ...entry,
    highest: Math.min(entry.highest, entry.average * factor),
    lowest: Math.max(entry.lowest, entry.average / factor),
  }));

export function sma(values: number[], period: number): Series {
  let sum = 0;
  return values.map((value, index) => {
    sum += value;
    if (index >= period) {
      sum -= values[index - period]!;
    }
    return index >= period - 1 ? sum / period : undefined;
  });
}

/** 指数移动平均，用第一个完整周期的简单平均做起点 */
export function ema(values: number[], period: number): Series {
  const alpha = 2 / (period + 1);
  let previous: number | undefined;
  let seed = 0;
  return values.map((value, index) => {
    if (previous !== undefined) {
      previous = value * alpha + previous * (1 - alpha);
    } else {
      seed += value;
      if (index === period - 1) {
        previous = seed / period;
      }
    }
    return previous;
  });
}

export const movingAverage = (values: number[], period: number, type: MaType): Series =>
  type === 'ema' ? ema(values, period) : sma(values, period);

/** 总体标准差 */
const deviation = (values: number[]): number => {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
};

const windowed = (
  length: number,
  period: number,
  compute: (from: number, to: number) => number,
): Series =>
  Array.from({ length }, (_, index) =>
    index >= period - 1 ? compute(index - period + 1, index + 1) : undefined,
  );

export function bollinger(values: number[], period: number, multiplier: number) {
  const middle = sma(values, period);
  const spread = windowed(values.length, period, (from, to) => deviation(values.slice(from, to)));
  const band = (sign: 1 | -1): Series =>
    middle.map((value, index) =>
      value === undefined ? undefined : value + sign * multiplier * spread[index]!,
    );
  return { middle, upper: band(1), lower: band(-1) };
}

/** 高低通道（Donchian）：周期内最高价与最低价 */
export function channel(entries: HistoryEntry[], period: number) {
  return {
    upper: windowed(entries.length, period, (from, to) =>
      Math.max(...entries.slice(from, to).map((entry) => entry.highest)),
    ),
    lower: windowed(entries.length, period, (from, to) =>
      Math.min(...entries.slice(from, to).map((entry) => entry.lowest)),
    ),
  };
}

/** 波动率（%）：对数收益率的滚动标准差；年化时乘 √365（EVE 市场全年无休） */
export function volatility(values: number[], window: number, annualized: boolean): Series {
  const returns = values.slice(1).map((value, index) => {
    const previous = values[index]!;
    return value > 0 && previous > 0 ? Math.log(value / previous) : 0;
  });
  const scale = (annualized ? Math.sqrt(365) : 1) * 100;
  const result = windowed(
    returns.length,
    window,
    (from, to) => deviation(returns.slice(from, to)) * scale,
  );
  return values.length > 0 ? [undefined, ...result] : [];
}

/** 当日振幅（%）：(最高 − 最低) / 均价 */
export const dailyRange = (entries: HistoryEntry[]): Series =>
  entries.map((entry) =>
    entry.average > 0 ? ((entry.highest - entry.lowest) / entry.average) * 100 : undefined,
  );

export interface VolumeMark {
  date: string;
  direction: 'up' | 'down';
  /** 当日量 / 之前均量 */
  ratio: number;
}

/** 放量日：成交量超过**之前** `window` 个成交日均量的 `multiplier` 倍 */
export function volumeMarks(
  entries: HistoryEntry[],
  window: number,
  multiplier: number,
): VolumeMark[] {
  const marks: VolumeMark[] = [];
  const averages = sma(
    entries.map((entry) => entry.volume),
    window,
  );
  for (let index = window; index < entries.length; index++) {
    const entry = entries[index]!;
    const base = averages[index - 1]!;
    if (base > 0 && entry.volume >= base * multiplier) {
      marks.push({
        date: entry.date,
        direction: entry.average >= entries[index - 1]!.average ? 'up' : 'down',
        ratio: entry.volume / base,
      });
    }
  }
  return marks;
}

/** 时间范围的第一天；以最后一条数据为基准往前数自然日 */
export function rangeStart(entries: HistoryEntry[], range: HistoryRange): string {
  const last = entries[entries.length - 1];
  const first = entries[0];
  if (!first || !last) {
    return '';
  }
  if (range === 'all') {
    return first.date;
  }
  const start = isoDate(dayTime(last.date) - (Number(range) - 1) * DAY_MS);
  return start > first.date ? start : first.date;
}

/**
 * `from` 到 `to` 的每一天；没有成交的日子是 `undefined`，
 * 图表上留白（不能填 0，否则曲线会砸到零）。
 */
export function calendarDays(
  entries: HistoryEntry[],
  from: string,
  to: string,
): { date: string; index: number | undefined }[] {
  if (!from || !to || from > to) {
    return [];
  }
  const byDate = new Map(entries.map((entry, index) => [entry.date, index]));
  const start = dayTime(from);
  const count = Math.round((dayTime(to) - start) / DAY_MS) + 1;
  return Array.from({ length: count }, (_, offset) => {
    const date = isoDate(start + offset * DAY_MS);
    return { date, index: byDate.get(date) };
  });
}
