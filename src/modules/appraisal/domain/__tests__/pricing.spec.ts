// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MarketOrder } from '@/core/capabilities/prices/stats';
import { buildBook } from '@/modules/market/domain/depth';
import { stationScope } from '@/modules/market/domain/orderScope';
import { readAppraisalPricing, walkOrders, writeAppraisalPricing } from '../pricing';

const order = (price: number, volume: number, extra: Partial<MarketOrder> = {}): MarketOrder => ({
  price,
  volume_remain: volume,
  is_buy_order: false,
  location_id: 1,
  type_id: 34,
  ...extra,
});

describe('逐档吃单', () => {
  const { sell } = buildBook([order(1000, 9), order(500, 1)]);

  it('从最优价起跨档累计', () => {
    expect(walkOrders(sell, 10)).toEqual({ filled: 10, total: 9500, average: 950, short: false });
  });

  it('跨档边界：刚好吃完第一档不碰第二档', () => {
    expect(walkOrders(sell, 1)).toEqual({ filled: 1, total: 500, average: 500, short: false });
    expect(walkOrders(sell, 2)).toEqual({ filled: 2, total: 1500, average: 750, short: false });
  });

  it('挂单不足时只算有的部分', () => {
    expect(walkOrders(sell, 25)).toEqual({ filled: 10, total: 9500, average: 950, short: true });
  });

  it('没有订单', () => {
    expect(walkOrders([], 5)).toEqual({ filled: 0, total: 0, average: 0, short: true });
  });

  it('买单从高价到低价', () => {
    const { buy } = buildBook([
      order(10, 5, { is_buy_order: true }),
      order(30, 2, { is_buy_order: true }),
    ]);
    expect(walkOrders(buy, 4)).toMatchObject({ filled: 4, total: 80, short: false });
  });

  it('最小成交量大于剩余数量的买单跳过；余量小于最小成交量时按余量', () => {
    const big = order(30, 100, { is_buy_order: true, min_volume: 50 });
    const small = order(10, 100, { is_buy_order: true });
    expect(walkOrders([big, small], 4)).toMatchObject({ filled: 4, total: 40 });
    const nearlyDone = order(30, 3, { is_buy_order: true, min_volume: 50 });
    expect(walkOrders([nearlyDone, small], 4)).toMatchObject({ filled: 4, total: 100 });
  });

  it('只吃所选空间站内的订单', () => {
    const orders = [order(500, 1), order(100, 50, { location_id: 2 })];
    const book = buildBook(orders, { scope: stationScope(1) });
    expect(walkOrders(book.sell, 10)).toMatchObject({ filled: 1, total: 500, short: true });
  });
});

describe('计价方式的保存', () => {
  beforeEach(() => localStorage.clear());

  it('默认成交模式，认不出来的值也回到默认', () => {
    expect(readAppraisalPricing()).toBe('walk');
    localStorage.setItem('appraisal-pricing', 'nope');
    expect(readAppraisalPricing()).toBe('walk');
    writeAppraisalPricing('fivePercent');
    expect(readAppraisalPricing()).toBe('fivePercent');
  });
});

describe('与后端共用的成交模式夹具', () => {
  const dir = join(process.cwd(), 'fixtures/appraisal-walk');
  const files = readdirSync(dir).filter((name) => name.endsWith('.json'));
  for (const file of files) {
    it(`shared fixture ${file}`, () => {
      const fixture = JSON.parse(readFileSync(join(dir, file), 'utf8')) as {
        stationId?: number;
        orders: MarketOrder[];
        items: {
          typeId: number;
          quantity: number;
          buy: { filled: number; total: number; average: number; short: boolean };
          sell: { filled: number; total: number; average: number; short: boolean };
        }[];
      };
      for (const item of fixture.items) {
        const orders = fixture.orders.filter((order) => order.type_id === item.typeId);
        const book = buildBook(orders, { scope: stationScope(fixture.stationId) });
        for (const [side, expected] of [
          ['buy', item.buy],
          ['sell', item.sell],
        ] as const) {
          const actual = walkOrders(book[side], item.quantity);
          expect(actual.filled).toBe(expected.filled);
          expect(actual.short).toBe(expected.short);
          expect(actual.total).toBeCloseTo(expected.total, 9);
          expect(actual.average).toBeCloseTo(expected.average, 9);
        }
      }
    });
  }
});
