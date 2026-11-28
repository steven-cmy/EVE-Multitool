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

  it('percentile：1 条取自身，2 条取最优，21 条取第 2 优', () => {
    expect(computeSideStats([order(7, 1, true)], 'buy').percentile).toBe(7);

    const two = computeSideStats([order(10, 1, false), order(20, 1, false)], 'sell');
    expect(two.percentile).toBe(10);

    const many = Array.from({ length: 21 }, (_, index) => order(100 + index, 1, false));
    // 卖单升序：100..120，index = floor(20*0.05) = 1 → 第二低
    expect(computeSideStats(many, 'sell').percentile).toBe(101);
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
      structures: false,
      referencePrices: true,
    });
  });

  it('历史与参考价在 F2 阶段尚未实现，会抛错', async () => {
    await expect(esiMarketSource.getHistory(10000002, 34)).rejects.toThrow('not implemented');
    await expect(esiMarketSource.getReferencePrices()).rejects.toThrow('not implemented');
  });

  it('结构市场暂不支持', async () => {
    await expect(
      esiMarketSource.getStats({ regionId: 10000002, structureId: 1028858195912 }, [34]),
    ).rejects.toThrow('structure');
  });
});
