import { createCapability } from '../registry';
import { esiMarketSource } from './esiSource';
import { isGlobalMarketType, marketLocationFor, marketRegionFor } from './globalMarket';
import type {
  HistoryEntry,
  MarketDataSource,
  MarketLocation,
  MarketOrder,
  MarketStats,
  ReferencePrice,
} from './source';

/**
 * 市场数据门面：**页面/组件只允许通过这里取市场数据**，
 * 这样以后换成自建后端时只需要替换 数据源，页面不用改。
 */

/** 价格能力：默认提供者是 ESI，其它提供者通过 `pricesCapability.register` 加入 */
export const pricesCapability = createCapability<MarketDataSource>('prices', 'esi', esiMarketSource);

export const getMarketSource = (): MarketDataSource => pricesCapability.current();

/** 给测试或未来的自建后端用；页面不要直接调 */
export const setMarketSource = (next: MarketDataSource): void => {
  pricesCapability.register('custom', next);
  pricesCapability.use('custom');
};

/** 统计缓存有效期：5 分钟（与 ESI 订单的更新频率一致） */
export const MARKET_STATS_TTL_MS = 5 * 60_000;

interface CacheEntry {
  expires: number;
  value: MarketStats;
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<MarketStats | undefined>>();

const cacheKey = (location: MarketLocation, typeId: number): string => {
  const actual = marketLocationFor(location, typeId);
  return [actual.regionId, actual.stationId ?? 0, actual.structureId ?? 0, typeId].join('|');
};

const readFresh = (key: string): MarketStats | undefined => {
  const entry = cache.get(key);
  if (!entry) {
    return undefined;
  }
  if (entry.expires <= Date.now()) {
    cache.delete(key);
    return undefined;
  }
  return entry.value;
};

const write = (key: string, value: MarketStats): void => {
  cache.set(key, { value, expires: Date.now() + MARKET_STATS_TTL_MS });
};

/** 单个物品的统计；同 key 的并发请求会合并成一次 */
export async function getMarketStats(
  location: MarketLocation,
  typeId: number,
): Promise<MarketStats | undefined> {
  const key = cacheKey(location, typeId);
  const fresh = readFresh(key);
  if (fresh) {
    return fresh;
  }

  const running = inflight.get(key);
  if (running) {
    return running;
  }

  const request = getMarketSource()
    .getStats(marketLocationFor(location, typeId), [typeId])
    .then((stats) => {
      const value = stats.get(typeId);
      if (value) {
        write(key, value);
      }
      return value;
    })
    .finally(() => {
      inflight.delete(key);
    });

  inflight.set(key, request);
  return request;
}

/**
 * 批量统计。命中缓存的直接返回，剩下的交给数据源；
 * 数据源不支持批量时逐个调 `getMarketStats`（仍然受缓存与并发合并保护）。
 */
export async function getMarketStatsBatch(
  location: MarketLocation,
  typeIds: number[],
  onProgress?: (done: number, total: number) => void,
): Promise<Map<number, MarketStats>> {
  const unique = [...new Set(typeIds)];
  const result = new Map<number, MarketStats>();
  const missing: number[] = [];

  for (const typeId of unique) {
    const fresh = readFresh(cacheKey(location, typeId));
    if (fresh) {
      result.set(typeId, fresh);
    } else {
      missing.push(typeId);
    }
  }

  const total = unique.length;
  let done = result.size;
  if (done > 0) {
    onProgress?.(done, total);
  }

  // 全宇宙市场的物品地点不同，不能混在同一批里
  const batch = missing.filter((typeId) => !isGlobalMarketType(typeId));
  if (batch.length > 0 && getMarketSource().capabilities.batchStats) {
    const stats = await getMarketSource().getStats(location, batch, (stepDone, stepTotal) => {
      onProgress?.(done + stepDone, Math.max(total, done + stepTotal));
    });
    for (const [typeId, value] of stats) {
      result.set(typeId, value);
      write(cacheKey(location, typeId), value);
    }
    for (const typeId of missing.filter(isGlobalMarketType)) {
      const value = await getMarketStats(location, typeId);
      if (value) {
        result.set(typeId, value);
      }
    }
    return result;
  }

  await Promise.all(
    missing.map(async (typeId) => {
      const value = await getMarketStats(location, typeId);
      if (value) {
        result.set(typeId, value);
      }
      done++;
      onProgress?.(done, total);
    }),
  );

  return result;
}

/** 清空门面缓存（切换数据源或测试时使用） */
export const clearMarketStatsCache = (): void => {
  cache.clear();
  inflight.clear();
};

export type {
  HistoryEntry,
  MarketDataSource,
  MarketLocation,
  MarketOrder,
  MarketSideStats,
  MarketStats,
  ReferencePrice,
} from './source';

/** 星域内某物品的全部订单；缓存在 HTTP 层（按 ESI 的 Expires） */
export const getMarketOrders = (regionId: number, typeId: number): Promise<MarketOrder[]> =>
  getMarketSource().getOrders(marketRegionFor(regionId, typeId), typeId);

/** 历史走势（星域级日线，按日期升序） */
export const getMarketHistory = (regionId: number, typeId: number): Promise<HistoryEntry[]> =>
  getMarketSource().getHistory(marketRegionFor(regionId, typeId), typeId);

/** CCP 参考价（全宇宙 `/markets/prices`，`average_price` 才是可用的市场参考价） */
export const getReferencePrices = (): Promise<Map<number, ReferencePrice>> =>
  getMarketSource().getReferencePrices();

/** 市场分组下的物品 id（ESI 的 market groups 路由；SDE 没有反向关系） */
export { getMarketGroupTypeIds } from '../../esi/market';
