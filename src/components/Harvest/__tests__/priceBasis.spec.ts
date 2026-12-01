import { describe, expect, it } from 'vitest';
import type { MarketStats } from '@/api/market';
import {
  DEFAULT_PRICE_BASIS,
  isPriceBasis,
  priceForBasis,
  PRICE_BASES,
} from '../priceBasis';

const stats: MarketStats = {
  typeId: 34,
  fetchedAt: 0,
  buy: { best: 100, weightedAverage: 90, median: 91, percentile: 95, fivePercent: 0, volume: 1000, orderCount: 10 },
  sell: { best: 110, weightedAverage: 120, median: 119, percentile: 111, fivePercent: 0, volume: 500, orderCount: 5 },
};

describe('priceBasis', () => {
  it('默认口径是买单 5%', () => {
    expect(DEFAULT_PRICE_BASIS).toBe('buyPercentile');
  });

  it('isPriceBasis 只接受四种口径', () => {
    for (const basis of PRICE_BASES) {
      expect(isPriceBasis(basis)).toBe(true);
    }
    expect(isPriceBasis('nope')).toBe(false);
    expect(isPriceBasis(null)).toBe(false);
  });

  it('priceForBasis 按口径取对应字段', () => {
    expect(priceForBasis(stats, 'buyPercentile')).toBe(95);
    expect(priceForBasis(stats, 'buyBest')).toBe(100);
    expect(priceForBasis(stats, 'sellPercentile')).toBe(111);
    expect(priceForBasis(stats, 'sellBest')).toBe(110);
  });

  it('没有统计结果时返回 0', () => {
    expect(priceForBasis(undefined, 'buyBest')).toBe(0);
  });
});
