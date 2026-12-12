// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { computeSideStats, type MarketOrder } from '@/core/capabilities/prices/stats';
import {
  readPriceMethod,
  sidePrice,
  writePriceMethod,
} from '../priceMethod';

const order = (price: number, volume: number, isBuy = false): MarketOrder => ({
  is_buy_order: isBuy,
  price,
  volume_remain: volume,
  location_id: 1,
  type_id: 34,
});

describe('5% 价', () => {
  it('卖单从最低价起取 5% 数量加权，最后一单只算够数的部分', () => {
    // 总量 1000，5% = 50：10 个 @1 + 40 个 @2
    const sell = computeSideStats([order(5, 890), order(2, 100), order(1, 10)], 'sell');
    expect(sell.percentile).toBeCloseTo((10 * 1 + 40 * 2) / 50);
    expect(sidePrice(sell, 'best')).toBe(1);
    expect(sidePrice(sell, 'fivePercent')).toBeCloseTo(1.8);
  });

  it('买单从最高价起算', () => {
    const buy = computeSideStats([order(1, 960, true), order(9, 20, true), order(10, 20, true)], 'buy');
    expect(buy.percentile).toBeCloseTo((20 * 10 + 20 * 9 + 10 * 1) / 50);
  });

  it('偏离最优价 10 倍以上的垃圾单不参与计算', () => {
    const buy = computeSideStats([order(100, 10, true), order(1, 1_000_000, true)], 'buy');
    expect(buy.percentile).toBeCloseTo(100);
    const sell = computeSideStats([order(5, 100), order(5000, 1_000_000)], 'sell');
    expect(sell.percentile).toBeCloseTo(5);
    // 正好 10 倍仍然计入
    const edge = computeSideStats([order(100, 1, true), order(10, 99, true)], 'buy');
    expect(edge.percentile).toBeCloseTo((100 + 10 * 4) / 5);
  });

  it('单一订单或总量很小时等于最优价；没有订单时为 0', () => {
    expect(computeSideStats([order(7, 1)], 'sell').percentile).toBeCloseTo(7);
    expect(computeSideStats([], 'sell').percentile).toBe(0);
    expect(sidePrice(undefined, 'fivePercent')).toBe(0);
  });
});

describe('取价方式持久化', () => {
  beforeEach(() => localStorage.clear());

  it('默认最优单价，非法值回退，写入后可读回', () => {
    expect(readPriceMethod()).toBe('best');
    localStorage.setItem('eve-multitool-settings', JSON.stringify({ priceMethod: 'nope' }));
    expect(readPriceMethod()).toBe('best');
    writePriceMethod('fivePercent');
    expect(readPriceMethod()).toBe('fivePercent');
  });
});
