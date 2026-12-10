import { describe, expect, it } from 'vitest';
import type { MarketOrder } from '@/core/capabilities/prices/stats';
import {
  clearSort,
  compareDefault,
  expiryTime,
  rangeRank,
  sortInfo,
  sortOrders,
  toggleSort,
  type SortKey,
} from '../orderSort';

let nextId = 1;
const order = (extra: Partial<MarketOrder> = {}): MarketOrder => ({
  order_id: nextId++,
  is_buy_order: false,
  price: 100,
  volume_remain: 10,
  location_id: 60000001,
  type_id: 34,
  issued: '2026-12-01T00:00:00Z',
  duration: 90,
  min_volume: 1,
  ...extra,
});

const context = { locationLabel: (o: MarketOrder) => String(o.location_id), locale: 'en' };
const ids = (orders: MarketOrder[]) => orders.map((o) => o.order_id);

describe('toggleSort', () => {
  it('点哪一列它就成为最高优先级，之前的列退为次级', () => {
    let state: SortKey[] = [];
    state = toggleSort(state, 'price');
    state = toggleSort(state, 'quantity');
    expect(state).toEqual([
      { column: 'quantity', direction: 'asc' },
      { column: 'price', direction: 'asc' },
    ]);
  });

  it('再点最高优先级的列切换升降序，其余键不变', () => {
    const state = toggleSort(toggleSort(toggleSort([], 'price'), 'quantity'), 'quantity');
    expect(state).toEqual([
      { column: 'quantity', direction: 'desc' },
      { column: 'price', direction: 'asc' },
    ]);
  });

  it('点次级列把它提到最前，保留它原来的方向', () => {
    const state = toggleSort(
      [
        { column: 'quantity', direction: 'asc' },
        { column: 'price', direction: 'desc' },
      ],
      'price',
    );
    expect(state).toEqual([
      { column: 'price', direction: 'desc' },
      { column: 'quantity', direction: 'asc' },
    ]);
  });

  it('不修改传入的状态；清除排序得到空数组', () => {
    const state: SortKey[] = [{ column: 'price', direction: 'asc' }];
    toggleSort(state, 'quantity');
    expect(state).toEqual([{ column: 'price', direction: 'asc' }]);
    expect(clearSort()).toEqual([]);
  });
});

describe('sortInfo', () => {
  it('给出优先级序号（从 1 起）和方向', () => {
    const state: SortKey[] = [
      { column: 'quantity', direction: 'desc' },
      { column: 'price', direction: 'asc' },
    ];
    expect(sortInfo(state, 'quantity')).toEqual({ priority: 1, direction: 'desc' });
    expect(sortInfo(state, 'price')).toEqual({ priority: 2, direction: 'asc' });
    expect(sortInfo(state, 'range')).toBeUndefined();
  });
});

describe('sortOrders', () => {
  it('没有排序键时卖单价低在前、买单价高在前', () => {
    const sells = [order({ price: 3 }), order({ price: 1 }), order({ price: 2 })];
    expect(sortOrders(sells, [], context).map((o) => o.price)).toEqual([1, 2, 3]);
    const buys = [1, 3, 2].map((price) => order({ price, is_buy_order: true }));
    expect(sortOrders(buys, [], context).map((o) => o.price)).toEqual([3, 2, 1]);
  });

  it('先点价格再点数量：先按数量，数量相同再按价格', () => {
    const a = order({ price: 5, volume_remain: 10 });
    const b = order({ price: 3, volume_remain: 10 });
    const c = order({ price: 9, volume_remain: 1 });
    let state: SortKey[] = toggleSort([], 'price');
    state = toggleSort(state, 'quantity');
    expect(ids(sortOrders([a, b, c], state, context))).toEqual([c.order_id, b.order_id, a.order_id]);
  });

  it('降序，并且所有键都相同时回到默认顺序', () => {
    const a = order({ price: 5, volume_remain: 10 });
    const b = order({ price: 3, volume_remain: 10 });
    const state: SortKey[] = [{ column: 'quantity', direction: 'desc' }];
    expect(ids(sortOrders([a, b], state, context))).toEqual([b.order_id, a.order_id]);
  });

  it('位置按文字比较，数字按自然顺序', () => {
    const labels = new Map<number, string>([
      [1, 'Jita 10'],
      [2, 'Jita 2'],
      [3, 'Amarr'],
    ]);
    const orders = [1, 2, 3].map((id) => order({ order_id: id, location_id: id }));
    const sorted = sortOrders(orders, [{ column: 'location', direction: 'asc' }], {
      locationLabel: (o) => labels.get(o.location_id)!,
      locale: 'en',
    });
    expect(ids(sorted)).toEqual([3, 2, 1]);
  });

  it('范围按游戏里的远近：空间站 < 星系 < N 跳 < 星域，缺失的永远在最后', () => {
    const ranges = ['region', '5', 'station', '40', 'solarsystem', '1', undefined];
    const orders = ranges.map((range, index) =>
      order({ order_id: index + 1, is_buy_order: true, range }),
    );
    const asc = sortOrders(orders, [{ column: 'range', direction: 'asc' }], context);
    expect(asc.map((o) => o.range)).toEqual(['station', 'solarsystem', '1', '5', '40', 'region', undefined]);
    const desc = sortOrders(orders, [{ column: 'range', direction: 'desc' }], context);
    expect(desc.map((o) => o.range)).toEqual(['region', '40', '5', '1', 'solarsystem', 'station', undefined]);
  });

  it('剩余时间按到期时间排：升序是快到期的在前', () => {
    const soon = order({ issued: '2026-12-01T00:00:00Z', duration: 3 });
    const late = order({ issued: '2026-12-01T00:00:00Z', duration: 90 });
    const newer = order({ issued: '2026-12-10T00:00:00Z', duration: 3 });
    const sorted = sortOrders([late, newer, soon], [{ column: 'expires', direction: 'asc' }], context);
    expect(ids(sorted)).toEqual([soon.order_id, newer.order_id, late.order_id]);
  });

  it('最小数量缺失按 1 算，不修改输入', () => {
    const none = order({ min_volume: undefined, price: 1 });
    const big = order({ min_volume: 100, price: 2 });
    const input = [big, none];
    const sorted = sortOrders(input, [{ column: 'minVolume', direction: 'asc' }], context);
    expect(ids(sorted)).toEqual([none.order_id, big.order_id]);
    expect(input[0]).toBe(big);
  });
});

describe('rangeRank / expiryTime / compareDefault', () => {
  it('范围排名', () => {
    expect(rangeRank('station')).toBe(0);
    expect(rangeRank('solarsystem')).toBe(1);
    expect(rangeRank('10')).toBe(11);
    expect(rangeRank('region')).toBeGreaterThan(rangeRank('40')!);
    expect(rangeRank(undefined)).toBeUndefined();
    expect(rangeRank('abc')).toBeUndefined();
  });

  it('到期时间', () => {
    expect(expiryTime({ issued: '2026-12-01T00:00:00Z', duration: 1 })).toBe(Date.parse('2026-12-02T00:00:00Z'));
    expect(expiryTime({})).toBeUndefined();
  });

  it('默认顺序同价先挂的在前', () => {
    const early = order({ issued: '2026-11-01T00:00:00Z' });
    const late = order({ issued: '2026-12-01T00:00:00Z' });
    expect(compareDefault(early, late)).toBeLessThan(0);
  });
});

describe('按距离排序', () => {
  const near = order({ system_id: 1 });
  const far = order({ system_id: 2 });
  const same = order({ system_id: 3 });
  const unknown = order({ system_id: 4 });
  const distances: Record<number, number> = { 1: 2.5, 2: 20.28, 3: 0 };
  const withDistance = {
    ...context,
    distanceOf: (o: MarketOrder) => distances[o.system_id ?? -1],
  };

  it('升序：同星系(0)最前，未知排最后', () => {
    expect(ids(sortOrders([unknown, far, same, near], [{ column: 'distance', direction: 'asc' }], withDistance))).toEqual(
      ids([same, near, far, unknown]),
    );
  });

  it('降序：未知仍排最后', () => {
    expect(ids(sortOrders([unknown, near, far, same], [{ column: 'distance', direction: 'desc' }], withDistance))).toEqual(
      ids([far, near, same, unknown]),
    );
  });

  it('没有位置（不提供 distanceOf）时全部未知，退回默认顺序', () => {
    const a = order({ price: 2 });
    const b = order({ price: 1 });
    expect(ids(sortOrders([a, b], [{ column: 'distance', direction: 'asc' }], context))).toEqual(ids([b, a]));
  });

  it('首次点击距离列用升序', () => {
    expect(toggleSort([], 'distance')).toEqual([{ column: 'distance', direction: 'asc' }]);
  });
});
