import type { MarketStats } from '@/api/market';

/** 采气页的价格口径 */
export const PRICE_BASES = ['buyPercentile', 'buyBest', 'sellPercentile', 'sellBest'] as const;

export type PriceBasis = (typeof PRICE_BASES)[number];

export const DEFAULT_PRICE_BASIS: PriceBasis = 'buyPercentile';

export const PRICE_BASIS_STORAGE_KEY = 'harvest-price-basis';

export const isPriceBasis = (value: unknown): value is PriceBasis =>
  typeof value === 'string' && (PRICE_BASES as readonly string[]).includes(value);

export const readPriceBasis = (): PriceBasis => {
  if (typeof localStorage === 'undefined') {
    return DEFAULT_PRICE_BASIS;
  }
  try {
    const raw = localStorage.getItem(PRICE_BASIS_STORAGE_KEY);
    return isPriceBasis(raw) ? raw : DEFAULT_PRICE_BASIS;
  } catch {
    return DEFAULT_PRICE_BASIS;
  }
};

export const writePriceBasis = (basis: PriceBasis): void => {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(PRICE_BASIS_STORAGE_KEY, basis);
  } catch {
    // 忽略配额/隐私模式错误
  }
};

/** 按口径从一份统计结果里取单价；缺数据时返回 0 */
export const priceForBasis = (stats: MarketStats | undefined, basis: PriceBasis): number => {
  if (!stats) {
    return 0;
  }
  switch (basis) {
    case 'buyBest':
      return stats.buy.best;
    case 'sellPercentile':
      return stats.sell.percentile;
    case 'sellBest':
      return stats.sell.best;
    case 'buyPercentile':
    default:
      return stats.buy.percentile;
  }
};
