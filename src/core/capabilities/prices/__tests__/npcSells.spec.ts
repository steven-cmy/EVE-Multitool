import { afterEach, expect, it, vi } from 'vitest';
import { getNpcSells, pricesCapability, setMarketSource } from '..';
import type { MarketDataSource, MarketOrder } from '../source';

const order = (over: Partial<MarketOrder>): MarketOrder => ({
  is_buy_order: false,
  price: 1,
  volume_remain: 1,
  location_id: 60003760,
  type_id: 34,
  duration: 365,
  ...over,
});
const source = (getUniverseOrders?: MarketDataSource['getUniverseOrders']) =>
  setMarketSource({ getUniverseOrders } as MarketDataSource);
afterEach(() => pricesCapability.use('esi'));

it('只要 NPC 的卖单；同一个物品的显示条件和内容共用一次请求，失败的不留', async () => {
  const universe = vi.fn(async () => ({
    orders: [order({ price: 2 }), order({ is_buy_order: true }), order({ duration: 90 })],
    mirroredRegions: [],
    loadedRegions: [],
    oldestFetchedAt: 9,
    snapshotOldestAt: 5,
  }));
  source(universe);
  universe.mockRejectedValueOnce(new Error('HTTP 503'));
  await expect(getNpcSells(1)).rejects.toThrow('503');
  const first = await getNpcSells(1);
  expect(first).toEqual({ orders: [order({ price: 2 })], oldestAt: 5 });
  await getNpcSells(1);
  expect(universe).toHaveBeenCalledTimes(2);
  await getNpcSells(2);
  expect(universe).toHaveBeenCalledTimes(3);
});

it('数据源给不出全宇宙的单时不知道，不逐个星域去请求', async () => {
  source();
  expect(await getNpcSells(3)).toBeUndefined();
});
