import type { MarketOrder, MarketSideStats, MarketStats, RegionalAverage } from './stats';

/**
 * 市场数据源接口：页面只依赖这一层，以后换成自建后端时不用改页面。
 * 现在只有一种实现：浏览器直接调 ESI（`esiSource.ts`）。
 */
export interface MarketSourceCapabilities {
  /** 一次请求多个物品统计（自建后端可用；现在的 ESI 实现按物品逐个请求，为 false） */
  batchStats: boolean;
  /** 一次请求多个物品逐档吃单结果（成交模式；自建后端可用） */
  batchWalk: boolean;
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

export interface WalkFillResult {
  filled: number;
  total: number;
  average: number;
  short: boolean;
}

export interface WalkQuote {
  typeId: number;
  quantity: number;
  buy: WalkFillResult;
  sell: WalkFillResult;
  regionalAverage?: RegionalAverage | null;
}

export interface WalkItemQuantity {
  typeId: number;
  quantity: number;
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

/**
 * 全宇宙聚合：一个物品在多个星域的订单合并，连同覆盖范围。
 * 后端只聚合它镜像并已采集到的星域，所以覆盖范围是“有多少显示多少”，前端据此提示。
 */
export interface UniverseOrders {
  orders: MarketOrder[];
  /** 数据源负责覆盖的星域 */
  mirroredRegions: number[];
  /** 其中实际计入 `orders` 的星域 */
  loadedRegions: number[];
  /** 计入的星域里最旧的数据时间（毫秒时间戳） */
  oldestFetchedAt: number;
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
  /** 批量逐档吃单（成交模式）；不支持的后端没有这个方法 */
  walkBatch?: (
    location: MarketLocation,
    items: WalkItemQuantity[],
    onProgress?: (done: number, total: number) => void,
  ) => Promise<Map<number, WalkQuote>>;
  /** 一个物品在星域内的全部原始订单（深度、滑点、跨中心对比用） */
  getOrders: (regionId: number, typeId: number) => Promise<MarketOrder[]>;
  /** 一个物品在数据源已采集到的所有星域里的订单（只有自建后端有；没有时门面用交易中心星域代替） */
  getUniverseOrders?: (typeId: number) => Promise<UniverseOrders>;
}

export type { MarketOrder, MarketSideStats, MarketStats, RegionalAverage };
