import { describe, expect, it } from 'vitest';
import type { MarketStats } from '@/core/capabilities/prices/stats';
import {
  PRICE_BASES,
  basisMethod,
  basisPrice,
  basisSide,
  makeBasis,
  parsePriceBasis,
} from '../priceBasis';

const side = (best: number, percentile: number) => ({
  best,
  percentile,
  weightedAverage: 0,
  median: 0,
  volume: 0,
  orderCount: 0,
});
const stats: MarketStats = {
  typeId: 34,
  buy: side(5, 4.5),
  sell: side(6, 6.5),
  fetchedAt: 0,
};

describe('价格口径', () => {
  it('四种口径取对应一侧的最优价或 5% 价', () => {
    expect(basisPrice(stats, 'buyBest')).toBe(5);
    expect(basisPrice(stats, 'buyFivePercent')).toBe(4.5);
    expect(basisPrice(stats, 'sellBest')).toBe(6);
    expect(basisPrice(stats, 'sellFivePercent')).toBe(6.5);
    expect(basisPrice(undefined, 'sellBest')).toBe(0);
  });

  it('拆分与组合互为逆运算', () => {
    for (const basis of PRICE_BASES) {
      expect(makeBasis(basisSide(basis), basisMethod(basis))).toBe(basis);
    }
  });

  it('解析存储值：兼容旧值，认不出来用默认', () => {
    expect(parsePriceBasis('buyPercentile', 'sellBest')).toBe('buyFivePercent');
    expect(parsePriceBasis('sellPercentile', 'buyBest')).toBe('sellFivePercent');
    expect(parsePriceBasis('buyBest', 'sellBest')).toBe('buyBest');
    expect(parsePriceBasis('junk', 'sellBest')).toBe('sellBest');
    expect(parsePriceBasis(null, 'buyFivePercent')).toBe('buyFivePercent');
  });
});
