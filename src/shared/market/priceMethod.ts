import type { MarketSideStats } from '@/core/capabilities/prices/stats';

/** 估价取价方式：最优单价，或最优 5% 数量的加权平均价（口径见 `core/capabilities/prices/stats.ts`） */
export const PRICE_METHODS = ['best', 'fivePercent'] as const;
export type PriceMethod = (typeof PRICE_METHODS)[number];
export const DEFAULT_PRICE_METHOD: PriceMethod = 'best';
export const isPriceMethod = (value: unknown): value is PriceMethod =>
  typeof value === 'string' && (PRICE_METHODS as readonly string[]).includes(value);

/** 按取价方式从一侧统计里取单价；缺数据时返回 0 */
export const sidePrice = (side: MarketSideStats | undefined, method: PriceMethod): number =>
  side?.[method === 'best' ? 'best' : 'percentile'] ?? 0;
