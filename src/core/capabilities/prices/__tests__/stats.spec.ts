import { describe, expect, it } from 'vitest';
import { computeSideStats, computeStats, type MarketOrder } from '../stats';
import { esiMarketSource } from '../esiSource';

const order = (
  price: number,
  volumeRemain: number,
  isBuy: boolean,
  locationId = 60003760,
  typeId = 34,
): MarketOrder => ({
  is_buy_order: isBuy,
  price,
  volume_remain: volumeRemain,
  location_id: locationId,
  type_id: typeId,
});

const ZERO_SIDE = {
  best: 0,
  weightedAverage: 0,
  median: 0,
  percentile: 0,
  volume: 0,
  orderCount: 0,
};

describe('computeSideStats', () => {
  it('空数组时所有字段为 0', () => {
    expect(computeSideStats([], 'sell')).toEqual(ZERO_SIDE);
    expect(computeStats(34, [])).toMatchObject({ buy: ZERO_SIDE, sell: ZERO_SIDE });
  });

  it('买单 best 是最高价，卖单 best 是最低价', () => {
    const orders = [order(10, 1, true), order(30, 1, true), order(5, 1, false), order(9, 1, false)];
    const stats = computeStats(34, orders);
    expect(stats.buy.best).toBe(30);
    expect(stats.sell.best).toBe(5);
  });

  it('奇数个订单的中位数', () => {
    const sell = computeSideStats([order(1, 1, false), order(5, 1, false), order(3, 1, false)], 'sell');
    expect(sell.median).toBe(3);
  });

  it('偶数个订单的中位数取中间两个的平均', () => {
    const sell = computeSideStats(
      [order(1, 1, false), order(2, 1, false), order(3, 1, false), order(4, 1, false)],
      'sell',
    );
    expect(sell.median).toBe(2.5);
  });

  it('加权平均按 volume_remain 加权', () => {
    const sell = computeSideStats([order(10, 1, false), order(20, 3, false)], 'sell');
    expect(sell.weightedAverage).toBe(17.5);
    expect(sell.volume).toBe(4);
  });

  it('percentile 按挂单数量加权，和订单条数无关', () => {
    // 总量 1000，前 5% = 50：1 个 @10 + 49 个 @11；按条数取分位会得到 10
    const sell = computeSideStats([order(10, 1, false), order(11, 999, false)], 'sell');
    expect(sell.percentile).toBeCloseTo((10 + 11 * 49) / 50);
  });

  it('stationId 过滤生效', () => {
    const orders = [
      order(10, 1, false, 60003760),
      order(20, 1, false, 60008494),
      order(30, 1, false, 60003760),
    ];
    expect(computeStats(34, orders, 60003760).sell.orderCount).toBe(2);
    expect(computeStats(34, orders, 60003760).sell.best).toBe(10);
    expect(computeStats(34, orders).sell.orderCount).toBe(3);
    expect(computeStats(34, orders, 99999999).sell.orderCount).toBe(0);
  });
});

describe('esiMarketSource（F2 阶段）', () => {
  it('能力声明正确', () => {
    expect(esiMarketSource.capabilities).toEqual({
      batchStats: false,
      batchWalk: false,
      structures: false,
      referencePrices: true,
    });
  });

  it('结构市场暂不支持', async () => {
    await expect(
      esiMarketSource.getStats({ regionId: 10000002, structureId: 1028858195912 }, [34]),
    ).rejects.toThrow('structure');
  });
});
