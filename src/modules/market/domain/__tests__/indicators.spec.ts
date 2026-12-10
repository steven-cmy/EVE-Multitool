import { describe, expect, it } from 'vitest';
import type { HistoryEntry } from '@/core/capabilities/prices/source';
import {
  bollinger,
  calendarDays,
  channel,
  ema,
  rangeStart,
  sma,
  trimSpikes,
  volatility,
  volumeMarks,
} from '../indicators';

const entry = (date: string, average: number, volume = 10): HistoryEntry => ({
  date,
  average,
  highest: average + 1,
  lowest: average - 1,
  volume,
  orderCount: 1,
});

describe('指标', () => {
  it('SMA 在凑满周期后才有值', () => {
    expect(sma([1, 2, 3, 4], 3)).toEqual([undefined, undefined, 2, 3]);
  });

  it('EMA 用首个周期的简单平均做起点', () => {
    expect(ema([1, 2, 3, 7], 3)).toEqual([undefined, undefined, 2, 4.5]);
  });

  it('布林带 = 均线 ± 倍数 × 总体标准差', () => {
    const bands = bollinger([2, 4, 4, 4, 5, 5, 7, 9], 8, 2);
    expect(bands.middle[7]).toBe(5);
    expect(bands.upper[7]).toBe(9);
    expect(bands.lower[7]).toBe(1);
  });

  it('通道取周期内最高与最低', () => {
    const rows = [entry('2026-01-01', 10), entry('2026-01-02', 20), entry('2026-01-03', 15)];
    expect(channel(rows, 2).upper).toEqual([undefined, 21, 21]);
    expect(channel(rows, 2).lower).toEqual([undefined, 9, 14]);
  });

  it('价格不变时波动率为 0，长度与输入一致', () => {
    expect(volatility([5, 5, 5, 5], 2, true)).toEqual([undefined, undefined, 0, 0]);
    expect(volatility([], 2, false)).toEqual([]);
  });

  it('放量日和之前的均量比较，并按均价判断方向', () => {
    const rows = [entry('2026-01-01', 10), entry('2026-01-02', 10), entry('2026-01-03', 8, 40)];
    expect(volumeMarks(rows, 2, 3)).toEqual([{ date: '2026-01-03', direction: 'down', ratio: 4 }]);
  });

  it('异常高低价被限制在均价倍数以内', () => {
    const [row] = trimSpikes([{ ...entry('2026-01-01', 10), highest: 500, lowest: 0.01 }], 2);
    expect(row).toMatchObject({ highest: 20, lowest: 5 });
  });
});

describe('时间范围与补日期', () => {
  const rows = [entry('2026-01-01', 1), entry('2026-01-04', 4), entry('2026-02-01', 5)];

  it('范围从最后一天往前数，不早于第一条', () => {
    expect(rangeStart(rows, '7')).toBe('2026-01-26');
    expect(rangeStart(rows, '90')).toBe('2026-01-01');
    expect(rangeStart(rows, 'all')).toBe('2026-01-01');
    expect(rangeStart([], '7')).toBe('');
  });

  it('没有成交的日子留空', () => {
    expect(calendarDays(rows, '2026-01-01', '2026-01-04')).toEqual([
      { date: '2026-01-01', index: 0 },
      { date: '2026-01-02', index: undefined },
      { date: '2026-01-03', index: undefined },
      { date: '2026-01-04', index: 1 },
    ]);
    expect(calendarDays([], '', '')).toEqual([]);
  });
});
