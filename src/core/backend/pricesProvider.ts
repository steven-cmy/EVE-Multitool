import { esiMarketSource } from '../capabilities/prices/esiSource';
import { pricesCapability } from '../capabilities/prices';
import type {
  HistoryEntry,
  MarketDataSource,
  MarketLocation,
  ReferencePrice,
  WalkItemQuantity,
  WalkQuote,
} from '../capabilities/prices/source';
import { computeStats, type MarketOrder, type MarketStats } from '../capabilities/prices/stats';
import { backendBase, backendUrl, isBackendOnline } from '.';
import type { components } from './schema';

/**
 * 价格能力的后端提供者：后端在线、星域被镜像时走后端，
 * 其余情况（离线、没配置、星域未镜像、请求失败、建筑市场）逐次退回回退提供者，
 * 用户看到的行为和直连时一致。
 */
type SideStats = components['schemas']['SideStats'];
type TypeStats = components['schemas']['TypeStats'];

const REQUEST_TIMEOUT_MS = 15_000;
const STATS_CHUNK = 1000;
const WALK_CHUNK = 1000;
const WALK_CONCURRENCY = 2;

type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

class Unavailable extends Error {}

const side = (value: SideStats) => ({
  best: value.best,
  weightedAverage: value.weightedAverage,
  median: value.median,
  percentile: value.percentile,
  volume: value.volume,
  orderCount: value.orderCount,
});

export const createBackendMarketSource = (
  fallback: MarketDataSource,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): MarketDataSource => {
  /** 后端明确说“不镜像这个星域”的，本次会话里不再问 */
  const unmirrored = new Set<number>();

  const eligible = (regionId: number, location?: MarketLocation): boolean =>
    isBackendOnline() &&
    !unmirrored.has(regionId) &&
    (location === undefined || location.structureId === undefined);

  const request = async <T>(
    path: string,
    init?: { method?: string; body?: unknown },
    region?: number,
  ): Promise<T> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetchImpl(backendUrl(path), {
        method: init?.method ?? 'GET',
        headers: init?.body === undefined ? undefined : { 'content-type': 'application/json' },
        body: init?.body === undefined ? undefined : JSON.stringify(init.body),
        signal: controller.signal,
      });
      if (response.status === 404 && region !== undefined) {
        unmirrored.add(region);
      }
      if (!response.ok) {
        throw new Unavailable(`backend ${response.status}`);
      }
      return (await response.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    id: 'backend',
    capabilities: { batchStats: true, batchWalk: true, structures: false, referencePrices: true },

    async getStats(location, typeIds, onProgress) {
      const unique = [...new Set(typeIds)];
      if (!eligible(location.regionId, location)) {
        return fallback.getStats(location, typeIds, onProgress);
      }
      try {
        const result = new Map<number, MarketStats>();
        const fetchedAt = Date.now();
        for (let start = 0; start < unique.length; start += STATS_CHUNK) {
          const chunk = unique.slice(start, start + STATS_CHUNK);
          const body = await request<{ types: TypeStats[] }>(
            '/v1/market/stats',
            {
              method: 'POST',
              body: { regionId: location.regionId, stationId: location.stationId, typeIds: chunk },
            },
            location.regionId,
          );
          for (const row of body.types) {
            result.set(row.typeId, {
              typeId: row.typeId,
              buy: side(row.buy),
              sell: side(row.sell),
              fetchedAt,
              regionalAverage: row.regionalAverage ?? null,
            });
          }
          onProgress?.(Math.min(start + chunk.length, unique.length), unique.length);
        }
        // 后端只返回有订单的物品；其余和直连一样给全零统计
        for (const typeId of unique) {
          if (!result.has(typeId)) {
            result.set(typeId, computeStats(typeId, [], location.stationId));
          }
        }
        return result;
      } catch {
        return fallback.getStats(location, typeIds, onProgress);
      }
    },

    async walkBatch(location, items, onProgress): Promise<Map<number, WalkQuote>> {
      if (!eligible(location.regionId, location)) {
        throw new Unavailable('backend unavailable for walk');
      }
      // 去重后按每批 1000 个切分，同一时间最多 2 批在途
      const unique = new Map<number, WalkItemQuantity>();
      for (const item of items) {
        if (!unique.has(item.typeId)) {
          unique.set(item.typeId, item);
        }
      }
      const list = [...unique.values()];
      const chunks: WalkItemQuantity[][] = [];
      for (let start = 0; start < list.length; start += WALK_CHUNK) {
        chunks.push(list.slice(start, start + WALK_CHUNK));
      }
      const result = new Map<number, WalkQuote>();
      let next = 0;
      let done = 0;
      const worker = async () => {
        while (next < chunks.length) {
          const chunk = chunks[next++]!;
          const body = await request<components['schemas']['WalkResponse']>(
            '/v1/market/walk',
            {
              method: 'POST',
              body: { regionId: location.regionId, stationId: location.stationId, items: chunk },
            },
            location.regionId,
          );
          for (const row of body.items) {
            result.set(row.typeId, {
              typeId: row.typeId,
              quantity: row.quantity,
              buy: row.buy,
              sell: row.sell,
              regionalAverage: row.regionalAverage ?? null,
            });
          }
          done += chunk.length;
          onProgress?.(Math.min(done, list.length), list.length);
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(WALK_CONCURRENCY, chunks.length) }, () => worker()),
      );
      return result;
    },
    async getOrders(regionId, typeId): Promise<MarketOrder[]> {
      if (!eligible(regionId)) {
        return fallback.getOrders(regionId, typeId);
      }
      try {
        return await request<MarketOrder[]>(
          `/v1/market/${regionId}/${typeId}/orders`,
          undefined,
          regionId,
        );
      } catch {
        return fallback.getOrders(regionId, typeId);
      }
    },

    /** 失败直接抛出：门面会改用交易中心星域直连 */
    async getUniverseOrders(typeId) {
      if (!isBackendOnline()) {
        throw new Unavailable('backend offline');
      }
      const body = await request<components['schemas']['UniverseOrders']>(
        `/v1/market/universe/${typeId}/orders`,
      );
      return {
        orders: body.orders,
        mirroredRegions: body.mirroredRegions,
        loadedRegions: body.loadedRegions,
        oldestFetchedAt: body.oldestFetchedAt,
      };
    },

    async getHistory(regionId, typeId): Promise<HistoryEntry[]> {
      if (!eligible(regionId)) {
        return fallback.getHistory(regionId, typeId);
      }
      try {
        const rows = await request<components['schemas']['HistoryEntry'][]>(
          `/v1/market/${regionId}/${typeId}/history`,
          undefined,
          regionId,
        );
        return rows
          .map((row) => ({
            date: row.date,
            average: row.average,
            highest: row.highest,
            lowest: row.lowest,
            volume: row.volume,
            orderCount: row.order_count,
          }))
          .sort((a, b) => a.date.localeCompare(b.date));
      } catch {
        return fallback.getHistory(regionId, typeId);
      }
    },

    async getReferencePrices(): Promise<Map<number, ReferencePrice>> {
      if (!isBackendOnline()) {
        return fallback.getReferencePrices();
      }
      try {
        const rows =
          await request<components['schemas']['ReferencePrice'][]>('/v1/market/reference');
        return new Map(
          rows.map((row) => [
            row.type_id,
            {
              typeId: row.type_id,
              averagePrice: row.average_price ?? 0,
              adjustedPrice: row.adjusted_price ?? 0,
            },
          ]),
        );
      } catch {
        return fallback.getReferencePrices();
      }
    },
  };
};

/** 启动时调用：配置了后端地址就把价格能力切到“后端优先、直连回退” */
export const installBackendPrices = (): void => {
  if (!backendBase()) {
    return;
  }
  pricesCapability.register('backend', createBackendMarketSource(esiMarketSource));
  pricesCapability.use('backend');
};
