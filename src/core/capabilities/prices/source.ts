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
  /** 一次请求多个物品的逐档吃单（自建后端的 `/v1/market/walk`） */
  batchWalk?: boolean;
}

/** ESI 的「地点」是星域 + 可选空间站；以后自建后端可以扩展建筑 */
export interface MarketLocation {
  regionId: number;
  stationId?: number;
  /** 任意星系：按订单所在星系过滤（交易中心用 stationId，更精确） */
  systemId?: number;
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

/** 所有星域合并的历史走势（自建后端由 EVE Ref 每日归档汇总） */
export interface UniverseHistory {
  /** 首次回填是否完成；没完成时只覆盖最近的一段 */
  complete: boolean;
  /** 已覆盖的最早 / 最新一天（UTC，YYYY-MM-DD）；一天都没有时没有这两项 */
  from?: string;
  to?: string;
  entries: HistoryEntry[];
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
  /** 实时部分之外、由订单快照补上的星域（只有自建后端给） */
  snapshotRegions?: number[];
  /** 这些星域里最旧 / 最新的快照时间（毫秒时间戳） */
  snapshotOldestAt?: number;
  snapshotNewestAt?: number;
  /** 订单里出现的、名字公开的玩家建筑（id -> 名字） */
  structureNames?: Record<string, string>;
}

/** 逐档吃单一侧的结果（与估价页的 `WalkFill` 同形） */
export interface MarketWalkSide {
  /** 能成交的数量，不超过要估的数量 */
  filled: number;
  /** 能成交部分的总金额 */
  total: number;
  /** 能成交部分的均价；一个都成交不了时为 0 */
  average: number;
  /** 挂单量不够 */
  short: boolean;
}

export interface MarketWalkItem {
  typeId: number;
  quantity: number;
}

/** 最近一个完整交易日的星域均价（后端从 EVE Ref 的每日市场历史读出） */
export interface RegionalAverage {
  average: number;
  volume: number;
  /** 交易日（UTC，YYYY-MM-DD） */
  date: string;
}

export interface MarketWalkResult {
  buy: MarketWalkSide;
  sell: MarketWalkSide;
  /** 没有数据时为 null；直连兜底路径没有这个字段 */
  regionalAverage?: RegionalAverage | null;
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
  /** 一个物品在数据源已采集到的所有星域里的订单（只有自建后端有；没有时门面用交易中心星域代替） */
  getUniverseOrders?: (typeId: number) => Promise<UniverseOrders>;
  /** 所有星域合并的历史走势（只有自建后端有；ESI 只按星域提供） */
  getUniverseHistory?: (typeId: number) => Promise<UniverseHistory>;
  /**
   * 批量逐档吃单（只有自建后端有）：位置不可用或请求失败时抛出，调用方改用逐物品路径。
   * 每个请求项都有结果；请求里的物品要先去重，一次最多 1000 项。
   */
  walkBatch?: (
    location: MarketLocation,
    items: MarketWalkItem[],
    onProgress?: (done: number, total: number) => void,
  ) => Promise<Map<number, MarketWalkResult>>;
}

export type { MarketOrder, MarketSideStats, MarketStats };
