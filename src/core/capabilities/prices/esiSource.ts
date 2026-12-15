import { fetchMarketHistory, fetchReferencePrices, fetchRegionOrders } from '../../esi/market';
import { marketLimiter } from '../../http/limit';
import { computeStats, type MarketStats } from './stats';
import type {
  HistoryEntry,
  MarketDataSource,
  MarketLocation,
  ReferencePrice,
} from './source';

let referenceCache: { expires: number; prices: Map<number, ReferencePrice> } | undefined;

/** 同时发起的相同请求合并成一次（HTTP 缓存要等第一个响应回来才生效） */
const pending = new Map<string, Promise<unknown>>();

const shared = <T>(key: string, task: () => Promise<T>): Promise<T> => {
  let running = pending.get(key) as Promise<T> | undefined;
  if (!running) {
    running = task().finally(() => pending.delete(key));
    pending.set(key, running);
  }
  return running;
};

/** 一个物品在星域内的全部订单；统计、深度图、对比共用同一个在途请求 */
const regionOrders = (regionId: number, typeId: number) =>
  shared(`orders|${regionId}|${typeId}`, () =>
    marketLimiter.run(() => fetchRegionOrders(regionId, typeId)),
  );

/**
 * 现在的实现：浏览器直接调 ESI。
 *
 * - 每个物品一次订单请求（先不带 `type_id` 取全量？不——按物品带 `type_id`，避免 419 页）。
 * - 并发 6，由 `marketLimiter` 统一限制。
 * - `stationId` 有值时在本地按 `location_id` 过滤，得到「交易中心」价格。
 */
export const esiMarketSource: MarketDataSource = {
  id: 'esi',
  capabilities: {
    batchStats: false,
    batchWalk: false,
    structures: false,
    referencePrices: true,
  },

  async getStats(
    location: MarketLocation,
    typeIds: number[],
    onProgress?: (done: number, total: number) => void,
  ): Promise<Map<number, MarketStats>> {
    if (location.structureId !== undefined) {
      throw new Error('ESI source does not support structure markets yet');
    }

    const uniqueTypeIds = [...new Set(typeIds)];
    const result = new Map<number, MarketStats>();
    let done = 0;

    await Promise.all(
      uniqueTypeIds.map(async (typeId) => {
        const orders = await regionOrders(location.regionId, typeId);
        result.set(typeId, computeStats(typeId, orders, location.stationId));
        done++;
        onProgress?.(done, uniqueTypeIds.length);
      }),
    );

    return result;
  },

  async getHistory(regionId: number, typeId: number): Promise<HistoryEntry[]> {
    return shared(`history|${regionId}|${typeId}`, () =>
      marketLimiter.run(() => fetchMarketHistory(regionId, typeId)),
    );
  },

  getOrders: regionOrders,

  async getReferencePrices(): Promise<Map<number, ReferencePrice>> {
    // HTTP 层已经按 Expires 缓存；这里再按同一个 expires 缓存解析后的 Map，避免重复解析 1.1MB 响应
    if (referenceCache && referenceCache.expires > Date.now()) {
      return referenceCache.prices;
    }
    const { prices, expires } = await shared('reference', fetchReferencePrices);
    referenceCache = { prices, expires };
    return prices;
  },
};
