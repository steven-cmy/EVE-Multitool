import { createCapability } from '../registry';
import { esiMarketSource } from './esiSource';
import { isGlobalMarketType, marketLocationFor, marketRegionFor } from './globalMarket';
import { TRADE_HUBS } from './hubs';
import { isNpcOrder } from './npcOrder';
import type {
  UniverseHistory,
  UniverseOrders,
  HistoryEntry,
  MarketDataSource,
  MarketLocation,
  MarketOrder,
  MarketStats,
  MarketWalkItem,
  MarketWalkResult,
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
  return [actual.regionId, actual.stationId ?? 0, actual.systemId ?? 0, actual.structureId ?? 0, typeId].join('|');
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

export type { RegionalAverage } from './source';

export type {
  HistoryEntry,
  MarketDataSource,
  MarketLocation,
  MarketOrder,
  MarketSideStats,
  MarketStats,
  MarketWalkItem,
  MarketWalkResult,
  MarketWalkSide,
  ReferencePrice,
  UniverseHistory,
  UniverseOrders,
} from './source';

/** 后端一次请求最多问多少个物品（与 `/v1/market/walk` 的上限一致） */
export const WALK_BATCH_SIZE = 1000;
/** 同一时间在途的批次数 */
export const WALK_BATCH_CONCURRENCY = 2;

export interface WalkBatchOptions {
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
  /**
   * 后端不可用或某一批失败时改走的逐物品路径（页面提供，沿用逐个取订单再吃单）。
   * 门面在改走之前先调 `onFallback`，页面据此提示「直连 ESI 逐个获取」。
   */
  fallback: (
    items: MarketWalkItem[],
    onProgress: (done: number, total: number) => void,
    signal?: AbortSignal,
  ) => Promise<Map<number, MarketWalkResult>>;
  onFallback?: () => void;
}

/**
 * 批量逐档吃单。前端先把全部物品去重，按每批 1000 个切分，同一时间最多 2 批在途，进度按批更新；
 * 全宇宙市场的物品（PLEX）地点不同，不放进批里，直接走逐物品路径。
 * 后端不可用（离线、星域未镜像、玩家建筑）或请求失败时，整体改走 `fallback`，不截断。
 */
export async function getMarketWalkBatch(
  location: MarketLocation,
  items: MarketWalkItem[],
  options: WalkBatchOptions,
): Promise<{ results: Map<number, MarketWalkResult>; viaBackend: boolean }> {
  const { onProgress, signal, fallback, onFallback } = options;
  // 去重：同一物品只算第一次出现的那一项（页面保证同一批里物品不重复）
  const merged = new Map<number, number>();
  for (const item of items) {
    if (!merged.has(item.typeId)) {
      merged.set(item.typeId, item.quantity);
    }
  }
  const all = [...merged].map(([typeId, quantity]) => ({ typeId, quantity }));
  const batchable = all.filter((item) => !isGlobalMarketType(item.typeId));
  const special = all.filter((item) => isGlobalMarketType(item.typeId));
  const total = all.length;
  const results = new Map<number, MarketWalkResult>();
  let done = 0;
  const report = () => onProgress?.(done, total);

  const source = getMarketSource();
  const walkBatch = source.capabilities.batchWalk ? source.walkBatch : undefined;
  let viaBackend = false;

  if (batchable.length > 0) {
    let usedFallback = false;
    if (walkBatch) {
      const batches: MarketWalkItem[][] = [];
      for (let start = 0; start < batchable.length; start += WALK_BATCH_SIZE) {
        batches.push(batchable.slice(start, start + WALK_BATCH_SIZE));
      }
      const gathered = new Map<number, MarketWalkResult>();
      let next = 0;
      let doneBackend = 0;
      try {
        const worker = async () => {
          while (next < batches.length) {
            if (signal?.aborted) {
              return;
            }
            const batch = batches[next++]!;
            const part = await walkBatch.call(source, location, batch);
            for (const [typeId, value] of part) {
              gathered.set(typeId, value);
            }
            doneBackend += batch.length;
            done = doneBackend;
            report();
          }
        };
        await Promise.all(
          Array.from({ length: Math.min(WALK_BATCH_CONCURRENCY, batches.length) }, worker),
        );
        for (const [typeId, value] of gathered) {
          results.set(typeId, value);
        }
        viaBackend = true;
      } catch {
        usedFallback = true;
      }
    } else {
      usedFallback = true;
    }
    if (usedFallback) {
      done = 0;
      onFallback?.();
      const part = await fallback(
        batchable,
        (stepDone) => {
          done = stepDone;
          report();
        },
        signal,
      );
      for (const [typeId, value] of part) {
        results.set(typeId, value);
      }
    }
  }

  if (special.length > 0) {
    const base = done;
    const part = await fallback(
      special,
      (stepDone) => {
        done = base + stepDone;
        report();
      },
      signal,
    );
    for (const [typeId, value] of part) {
      results.set(typeId, value);
    }
  }
  return { results, viaBackend };
}

/** 星域内某物品的全部订单；缓存在 HTTP 层（按 ESI 的 Expires） */
export const getMarketOrders = (regionId: number, typeId: number): Promise<MarketOrder[]> =>
  getMarketSource().getOrders(marketRegionFor(regionId, typeId), typeId);

/** 星域内的订单按交易中心的空间站过滤后合并；某个中心取不到就跳过，有多少显示多少 */
export async function getHubOrders(typeId: number): Promise<MarketOrder[]> {
  const parts = await Promise.allSettled(
    TRADE_HUBS.map(async (hub) => {
      const orders = await getMarketOrders(hub.regionId, typeId);
      return orders.filter((order) => order.location_id === hub.stationId);
    }),
  );
  return parts.flatMap((part) => (part.status === 'fulfilled' ? part.value : []));
}

/**
 * 全宇宙市场：优先用自建后端已经采集到的所有星域（一次请求，不额外调用 ESI）；
 * 后端不在线或还没有这个接口时，退回五个交易中心所在的星域（直连 ESI，每个星域一次请求）。
 * 不会为了“全量”去逐个星域实时调用 ESI——覆盖范围由返回值里的 `loadedRegions` 说明。
 */
export async function getUniverseOrders(typeId: number): Promise<UniverseOrders> {
  const source = getMarketSource();
  if (source.getUniverseOrders) {
    try {
      return await source.getUniverseOrders(typeId);
    } catch {
      // 后端暂不可用：用下面的直连结果
    }
  }
  const regions = [...new Set(TRADE_HUBS.map((hub) => hub.regionId))];
  const parts = await Promise.allSettled(regions.map((region) => getMarketOrders(region, typeId)));
  const loaded = regions.filter((_, index) => parts[index]!.status === 'fulfilled');
  return {
    orders: parts.flatMap((part) => (part.status === 'fulfilled' ? part.value : [])),
    mirroredRegions: regions,
    loadedRegions: loaded,
    oldestFetchedAt: Date.now(),
  };
}

export interface NpcSells {
  orders: MarketOrder[];
  /** 其中最旧的数据时间（毫秒） */
  oldestAt: number;
}

let npcSells: { typeId: number; expires: number; value: Promise<NpcSells | undefined> } | undefined;

/**
 * NPC 正在卖的单（全宇宙）。只用能一次给出全部星域的数据源：没有时返回 undefined，请求失败时抛错，
 * 不像 `getUniverseOrders` 那样改成逐个星域直连。标签的显示条件和内容共用同一次请求。
 */
export function getNpcSells(typeId: number): Promise<NpcSells | undefined> {
  if (npcSells?.typeId === typeId && npcSells.expires > Date.now()) return npcSells.value;
  const load = async (): Promise<NpcSells | undefined> => {
    const result = await getMarketSource().getUniverseOrders?.(typeId);
    return (
      result && {
        orders: result.orders.filter((order) => !order.is_buy_order && isNpcOrder(order)),
        oldestAt: Math.min(result.oldestFetchedAt, result.snapshotOldestAt || Infinity),
      }
    );
  };
  const value = load().catch((error: unknown) => {
    if (npcSells?.value === value) npcSells = undefined;
    throw error;
  });
  npcSells = { typeId, expires: Date.now() + MARKET_STATS_TTL_MS, value };
  return value;
}

/** 历史走势（星域级日线，按日期升序） */
export const getMarketHistory = (regionId: number, typeId: number): Promise<HistoryEntry[]> =>
  getMarketSource().getHistory(marketRegionFor(regionId, typeId), typeId);

/** 所有星域合并的历史走势；数据源没有、后端离线或版本较旧时为 undefined，由页面改用单个星域 */
export const getUniverseHistory = async (typeId: number): Promise<UniverseHistory | undefined> => {
  try {
    return await getMarketSource().getUniverseHistory?.(typeId);
  } catch {
    return undefined;
  }
};

/** CCP 参考价（全宇宙 `/markets/prices`，`average_price` 才是可用的市场参考价） */
export const getReferencePrices = (): Promise<Map<number, ReferencePrice>> =>
  getMarketSource().getReferencePrices();

/** 市场分组下的物品 id（ESI 的 market groups 路由；SDE 没有反向关系） */
export { getMarketGroupTypeIds } from '../../esi/market';
