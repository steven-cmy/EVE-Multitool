import { describe, expect, it } from 'vitest';
import type { MarketOrder } from '@/core/capabilities/prices/stats';
import { bookPrice, findArbitrage, type ArbitrageOptions } from '../arbitrage';
import { buildBook, depthLevels, simulateFill, spreadOf } from '../depth';
import { stationScope } from '../orderScope';

const order = (price: number, volume: number, isBuy = false, location = 1): MarketOrder => ({
  price,
  volume_remain: volume,
  is_buy_order: isBuy,
  location_id: location,
  type_id: 34,
});

describe('订单簿', () => {
  const orders = [
    order(12, 5),
    order(10, 5),
    order(10, 3),
    order(500, 1),
    order(9, 4, true),
    order(0.01, 999, true),
    order(1, 1, false, 2),
  ];

  it('按空间站过滤、排序，并剔除异常单', () => {
    const book = buildBook(orders, { scope: stationScope(1), outlierFactor: 10 });
    expect(book.sell.map((item) => item.price)).toEqual([10, 10, 12]);
    expect(book.buy.map((item) => item.price)).toEqual([9]);
    expect(buildBook(orders).sell[0]!.price).toBe(1);
  });

  it('同价合并并累计，受价格范围与档位数限制', () => {
    const { sell } = buildBook(orders, { scope: stationScope(1) });
    expect(depthLevels(sell, { windowPercent: 25, levels: 0 })).toEqual([
      { price: 10, volume: 8, cumulative: 8, total: 80 },
      { price: 12, volume: 5, cumulative: 13, total: 140 },
    ]);
    expect(depthLevels(sell, { windowPercent: 0, levels: 1 })).toHaveLength(1);
    expect(depthLevels([], { windowPercent: 10, levels: 10 })).toEqual([]);
  });

  it('吃单滑点', () => {
    const { sell } = buildBook(orders, { scope: stationScope(1), outlierFactor: 10 });
    expect(simulateFill(sell, 10)).toMatchObject({
      filled: 10,
      total: 104,
      average: 10.4,
      worst: 12,
      best: 10,
    });
    expect(simulateFill(sell, 10).slippagePercent).toBeCloseTo(4);
    expect(simulateFill(sell, 100).filled).toBe(13);
    expect(simulateFill([], 5)).toMatchObject({ filled: 0, average: 0, slippagePercent: 0 });
  });

  it('价差', () => {
    expect(spreadOf(11, 9)).toEqual({ absolute: 2, percent: 20, mid: 10 });
    expect(spreadOf(11, 0)).toBeUndefined();
  });
});

describe('套利', () => {
  const hubs = [
    { key: 'a', book: buildBook([order(10, 100), order(18, 100), order(5, 10, true)]) },
    { key: 'b', book: buildBook([order(30, 50), order(20, 60, true), order(15, 100, true)]) },
  ];
  const options: ArbitrageOptions = {
    fromBasis: 'sellBest',
    toBasis: 'buyBest',
    salesTax: 0,
    brokerFee: 0,
    cargo: 0,
    itemVolume: 1,
    haulCost: 0,
    budget: 0,
    minMargin: 0,
  };

  it('起点卖单最优 → 终点买单最优：直接成交，数量受两边挂单量限制', () => {
    const found = findArbitrage(hubs, options);
    // 起点 100 个 @10，终点买单最优价 20 只有 60 个
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      from: 'a',
      to: 'b',
      quantity: 60,
      cost: 600,
      profit: 600,
      margin: 100,
    });
  });

  it('货舱、本金、税和最低利润率生效', () => {
    expect(findArbitrage(hubs, { ...options, cargo: 20, itemVolume: 2 })[0]!.quantity).toBe(10);
    expect(findArbitrage(hubs, { ...options, budget: 55 })[0]!.quantity).toBe(5);
    expect(findArbitrage(hubs, { ...options, salesTax: 60 })).toEqual([]);
    expect(findArbitrage(hubs, { ...options, minMargin: 150 })).toEqual([]);
  });

  it('终点卖单口径：挂单出售，扣销售税和中介费', () => {
    const [best] = findArbitrage(hubs, { ...options, toBasis: 'sellBest', brokerFee: 10 });
    expect(best).toMatchObject({ from: 'a', to: 'b', quantity: 100, sellPrice: 27, profit: 1700 });
  });

  it('起点买单口径：挂买单收货，付中介费', () => {
    const found = findArbitrage(hubs, { ...options, fromBasis: 'buyBest', brokerFee: 10 });
    // 起点买单最优价 5、10 个；终点买单最优价 20 吃得下
    expect(found[0]).toMatchObject({
      from: 'a',
      to: 'b',
      quantity: 10,
      cost: expect.closeTo(55),
      profit: expect.closeTo(145),
    });
  });

  it('口径里的 5% 价与最优价分开计算', () => {
    const book = buildBook([order(10, 10), order(12, 90), order(40, 1, true)]);
    expect(bookPrice(book, 'sellBest')).toBe(10);
    expect(bookPrice(book, 'sellFivePercent')).toBe(10);
    expect(bookPrice(book, 'buyBest')).toBe(40);
    expect(bookPrice(buildBook([]), 'sellBest')).toBe(0);
  });
});
