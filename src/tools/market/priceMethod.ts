import type { MarketSideStats } from '@/api/market/stats';

/** 估价取价方式：最优单价，或最优 5% 数量的加权平均价（口径见 `api/market/stats.ts`） */
export const PRICE_METHODS = ['best', 'fivePercent'] as const;

export type PriceMethod = (typeof PRICE_METHODS)[number];

export const DEFAULT_PRICE_METHOD: PriceMethod = 'best';

export const PRICE_METHOD_STORAGE_KEY = 'market-price-method';

export const isPriceMethod = (value: unknown): value is PriceMethod =>
  typeof value === 'string' && (PRICE_METHODS as readonly string[]).includes(value);

export const readPriceMethod = (): PriceMethod => {
  try {
    const raw = localStorage.getItem(PRICE_METHOD_STORAGE_KEY);
    return isPriceMethod(raw) ? raw : DEFAULT_PRICE_METHOD;
  } catch {
    return DEFAULT_PRICE_METHOD;
  }
};

export const writePriceMethod = (method: PriceMethod): void => {
  try {
    localStorage.setItem(PRICE_METHOD_STORAGE_KEY, method);
  } catch {
    // 忽略配额/隐私模式错误
  }
};

/** 按取价方式从一侧统计里取单价；缺数据时返回 0 */
export const sidePrice = (side: MarketSideStats | undefined, method: PriceMethod): number =>
  side?.[method === 'best' ? 'best' : 'percentile'] ?? 0;
