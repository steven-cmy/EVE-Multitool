import { describe, expect, it } from 'vitest';
import type { HistoryEntry } from '@/core/capabilities/prices';
import { TICKER_TYPE_IDS, changePercent, tickerTypeIds } from '../ticker';

const day = (average: number): HistoryEntry => ({
  date: '2026-12-20',
  average,
  highest: average,
  lowest: average,
  volume: 1,
  orderCount: 1,
});

describe('滚动价格条', () => {
  it('涨跌相对最近一个交易日均价', () => {
    expect(changePercent(110, [day(50), day(100)])).toBeCloseTo(10);
    expect(changePercent(90, [day(100)])).toBeCloseTo(-10);
  });

  it('没有历史或价格无效时不给涨跌', () => {
    expect(changePercent(100, [])).toBeUndefined();
    expect(changePercent(100, [day(0)])).toBeUndefined();
    expect(changePercent(0, [day(100)])).toBeUndefined();
  });

  it('钉住的够铺满就只放钉住的；不够时在后面补默认物品并去重；没有钉选时只有默认物品', () => {
    const many = Array.from({ length: 10 }, (_, index) => 1000 + index);
    expect(tickerTypeIds(many, 1500)).toEqual(many);
    expect(tickerTypeIds([1000, 35], 1500)).toEqual([1000, 35, ...TICKER_TYPE_IDS.filter((id) => id !== 35)]);
    expect(tickerTypeIds([], 1500)).toEqual(TICKER_TYPE_IDS);
  });

  it('物品不重复', () => {
    expect(new Set(TICKER_TYPE_IDS).size).toBe(TICKER_TYPE_IDS.length);
  });
});
