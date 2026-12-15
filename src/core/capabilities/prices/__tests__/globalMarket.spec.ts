import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearMarketStatsCache,
  getMarketHistory,
  getMarketOrders,
  getMarketSource,
  getMarketStats,
  getMarketStatsBatch,
  setMarketSource,
} from '..';
import { GLOBAL_PLEX_REGION_ID, PLEX_TYPE_ID } from '../globalMarket';
import { computeStats } from '../stats';
import type { MarketDataSource, MarketLocation } from '../source';

const original = getMarketSource();
const jita: MarketLocation = { regionId: 10000002, stationId: 60003760 };

const fakeSource = (batchStats: boolean) => {
  const source: MarketDataSource = {
    id: 'fake',
    capabilities: { batchStats, batchWalk: false, structures: false, referencePrices: false },
    getStats: vi.fn<MarketDataSource['getStats']>(
      async (_location, typeIds) => new Map(typeIds.map((id) => [id, computeStats(id, [])])),
    ),
    getHistory: vi.fn<MarketDataSource['getHistory']>(async () => []),
    getOrders: vi.fn<MarketDataSource['getOrders']>(async () => []),
    getReferencePrices: async () => new Map(),
  };
  setMarketSource(source);
  return source;
};

afterEach(() => {
  setMarketSource(original);
  clearMarketStatsCache();
});

describe('PLEX 全宇宙市场', () => {
  it('订单、历史和统计都改查专用星域，不按空间站过滤', async () => {
    const source = fakeSource(false);
    await getMarketOrders(jita.regionId, PLEX_TYPE_ID);
    await getMarketHistory(jita.regionId, PLEX_TYPE_ID);
    await getMarketStats(jita, PLEX_TYPE_ID);
    expect(source.getOrders).toHaveBeenCalledWith(GLOBAL_PLEX_REGION_ID, PLEX_TYPE_ID);
    expect(source.getHistory).toHaveBeenCalledWith(GLOBAL_PLEX_REGION_ID, PLEX_TYPE_ID);
    expect(source.getStats).toHaveBeenCalledWith({ regionId: GLOBAL_PLEX_REGION_ID }, [
      PLEX_TYPE_ID,
    ]);
  });

  it('换地点不重复请求；其他物品仍按所选地点', async () => {
    const source = fakeSource(false);
    await getMarketStats(jita, PLEX_TYPE_ID);
    await getMarketStats({ regionId: 10000043 }, PLEX_TYPE_ID);
    expect(source.getStats).toHaveBeenCalledTimes(1);
    await getMarketStats(jita, 34);
    expect(source.getStats).toHaveBeenLastCalledWith(jita, [34]);
  });

  it('批量数据源里 PLEX 单独查询', async () => {
    const source = fakeSource(true);
    const result = await getMarketStatsBatch(jita, [34, PLEX_TYPE_ID]);
    expect([...result.keys()].sort((a, b) => a - b)).toEqual([34, PLEX_TYPE_ID]);
    expect(source.getStats).toHaveBeenCalledWith(jita, [34], expect.any(Function));
    expect(source.getStats).toHaveBeenCalledWith({ regionId: GLOBAL_PLEX_REGION_ID }, [
      PLEX_TYPE_ID,
    ]);
  });
});
