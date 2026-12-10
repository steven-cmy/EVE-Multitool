import type { MarketSideStats } from '@/core/capabilities/prices/stats';

import {
  DEFAULT_PRICE_METHOD,
  PRICE_METHODS,
  isPriceMethod,
  loadSettings,
  patchSettings,
  type PriceMethod,
} from '@/core/settings/settings';

// 取价方式存在总设置里（见 `settings/settings.ts`），这里保留原有的导出名
export { DEFAULT_PRICE_METHOD, PRICE_METHODS, isPriceMethod };
export type { PriceMethod };

export const readPriceMethod = (): PriceMethod => loadSettings().priceMethod;

export const writePriceMethod = (method: PriceMethod): void => {
  patchSettings({ priceMethod: method });
};

/** 按取价方式从一侧统计里取单价；缺数据时返回 0 */
export const sidePrice = (side: MarketSideStats | undefined, method: PriceMethod): number =>
  side?.[method === 'best' ? 'best' : 'percentile'] ?? 0;
