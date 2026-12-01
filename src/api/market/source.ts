import type { MarketOrder, MarketSideStats, MarketStats } from './stats';

/**
 * 市场数据源接口：页面只依赖这一层，以后换成自建后端时不用改页面。
 * 现在只有一种实现：浏览器直接调 ESI（`esiSource.ts`）。
 */
export interface MarketSourceCapabilities {
  /** 一次请求多个物品统计（自建后端可用；现在的 ESI 实现按物品逐个请求，为 false） */
  batchStats: boolean;
  /** 支持按建筑（structure）查询 */
  structures: boolean;
  /** 支持参考价（F3；现在的 ESI 实现为 true，但 F2 阶段还没实现） */
  referencePrices: boolean;
}

/** ESI 的「地点」是星域 + 可选空间站；以后自建后端可以扩展建筑 */
export interface MarketLocation {
  regionId: number;
  stationId?: number;
  structureId?: number;
}

/** 历史走势（F3 使用） */
export interface HistoryEntry {
  date: string;
  average: number;
  highest: number;
  lowest: number;
  volume: number;
  orderCount: number;
}

/** 参考价（F3 使用） */
export interface ReferencePrice {
  typeId: number;
  adjustedPrice: number;
  averagePrice: number;
}

export interface MarketDataSource {
  id: string;
  capabilities: MarketSourceCapabilities;
  getStats: (
    location: MarketLocation,
    typeIds: number[],
    onProgress?: (done: number, total: number) => void,
  ) => Promise<Map<number, MarketStats>>;
  getHistory: (regionId: number, typeId: number) => Promise<HistoryEntry[]>;
  getReferencePrices: () => Promise<Map<number, ReferencePrice>>;
  /** 一个物品在星域内的全部原始订单（深度、滑点、跨中心对比用） */
  getOrders: (regionId: number, typeId: number) => Promise<MarketOrder[]>;
}

/** 供 `fetchRegionOrders` 这类纯 ESI 调用失败时使用 */
export const isAbortError = (error: unknown): boolean =>
  error instanceof Error && error.name === 'AbortError';

export type { MarketOrder, MarketSideStats, MarketStats };
