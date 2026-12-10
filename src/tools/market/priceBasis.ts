import type { MarketStats } from '@/core/capabilities/prices/stats';
import { sidePrice, type PriceMethod } from './priceMethod';

/**
 * 全站统一的价格口径：买单/卖单 × 最优价/5% 价。
 * 5% 价只在 `api/market/stats.ts` 里计算，这里只负责选取。
 */
export const PRICE_SIDES = ['buy', 'sell'] as const;

export type PriceSide = (typeof PRICE_SIDES)[number];

export const PRICE_BASES = ['buyBest', 'buyFivePercent', 'sellBest', 'sellFivePercent'] as const;

export type PriceBasis = (typeof PRICE_BASES)[number];

export const isPriceBasis = (value: unknown): value is PriceBasis =>
  typeof value === 'string' && (PRICE_BASES as readonly string[]).includes(value);

export const basisSide = (basis: PriceBasis): PriceSide =>
  basis.startsWith('buy') ? 'buy' : 'sell';

export const basisMethod = (basis: PriceBasis): PriceMethod =>
  basis.endsWith('Best') ? 'best' : 'fivePercent';

export const makeBasis = (side: PriceSide, method: PriceMethod): PriceBasis =>
  `${side}${method === 'best' ? 'Best' : 'FivePercent'}` as PriceBasis;

/** 按口径从统计结果里取单价；缺数据时返回 0 */
export const basisPrice = (stats: MarketStats | undefined, basis: PriceBasis): number =>
  sidePrice(stats?.[basisSide(basis)], basisMethod(basis));

/** 解析存储值；兼容旧的 buyPercentile / sellPercentile，认不出来用默认值 */
export const parsePriceBasis = (raw: unknown, fallback: PriceBasis): PriceBasis => {
  if (raw === 'buyPercentile') {
    return 'buyFivePercent';
  }
  if (raw === 'sellPercentile') {
    return 'sellFivePercent';
  }
  return isPriceBasis(raw) ? raw : fallback;
};
