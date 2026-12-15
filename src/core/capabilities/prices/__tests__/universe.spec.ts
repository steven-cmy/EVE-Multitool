// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { clearMarketStatsCache, getHubOrders, getUniverseOrders, pricesCapability, setMarketSource } from '..';
import { TRADE_HUBS } from '../hubs';
import type { MarketDataSource } from '../source';
import type { MarketOrder } from '../stats';

const order = (id: number, location: number): MarketOrder => ({
  order_id: id,
  type_id: 34,
  location_id: location,
  price: id,
  volume_remain: 1,
  is_buy_order: false,
});

const source = (overrides: Partial<MarketDataSource> = {}): MarketDataSource => ({
  id: 'test',
  capabilities: { batchStats: false, batchWalk: false, structures: false, referencePrices: false },
  getStats: async () => new Map(),
  getHistory: async () => [],
  getReferencePrices: async () => new Map(),
  getOrders: async (regionId) => {
    const hub = TRADE_HUBS.find((item) => item.regionId === regionId)!;
    // 每个星域一单在交易中心，一单在别处
    return [order(regionId, hub.stationId), order(regionId + 1, 1_000_000_000_001)];
  },
  ...overrides,
});

afterEach(() => {
  pricesCapability.use('esi');
  clearMarketStatsCache();
});

describe('全宇宙市场聚合', () => {
  it('交易中心标签：每个星域只留下交易中心空间站的订单', async () => {
    setMarketSource(source());
    const orders = await getHubOrders(34);
    expect(orders).toHaveLength(TRADE_HUBS.length);
    expect(orders.every((item) => TRADE_HUBS.some((hub) => hub.stationId === item.location_id))).toBe(true);
  });

  it('某个交易中心取不到时，其余照常显示', async () => {
    setMarketSource(
      source({
        getOrders: async (regionId) => {
          if (regionId === TRADE_HUBS[0]!.regionId) throw new Error('boom');
          const hub = TRADE_HUBS.find((item) => item.regionId === regionId)!;
          return [order(regionId, hub.stationId)];
        },
      }),
    );
    expect(await getHubOrders(34)).toHaveLength(TRADE_HUBS.length - 1);
  });

  it('数据源有全宇宙聚合时直接用它的结果与覆盖范围', async () => {
    const universe = { orders: [order(1, 1)], mirroredRegions: [1, 2, 3], loadedRegions: [1, 2], oldestFetchedAt: 5 };
    setMarketSource(source({ getUniverseOrders: async () => universe }));
    expect(await getUniverseOrders(34)).toBe(universe);
  });

  it('后端失败或没有聚合能力时，退回五个交易中心的星域整域订单', async () => {
    for (const getUniverseOrders_ of [
      undefined,
      async () => {
        throw new Error('503');
      },
    ]) {
      setMarketSource(source({ getUniverseOrders: getUniverseOrders_ }));
      const result = await getUniverseOrders(34);
      expect(result.mirroredRegions).toEqual(TRADE_HUBS.map((hub) => hub.regionId));
      expect(result.loadedRegions).toEqual(result.mirroredRegions);
      expect(result.orders).toHaveLength(TRADE_HUBS.length * 2);
    }
  });

  it('退回时只有取到数据的星域计入覆盖范围', async () => {
    setMarketSource(
      source({
        getOrders: async (regionId) => {
          if (regionId === TRADE_HUBS[1]!.regionId) throw new Error('down');
          return [order(regionId, 1)];
        },
      }),
    );
    const result = await getUniverseOrders(34);
    expect(result.loadedRegions).not.toContain(TRADE_HUBS[1]!.regionId);
    expect(result.loadedRegions).toHaveLength(TRADE_HUBS.length - 1);
    expect(result.mirroredRegions).toHaveLength(TRADE_HUBS.length);
  });
});
