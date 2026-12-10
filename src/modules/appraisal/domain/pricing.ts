/**
 * 估价页精确模式的计价方式。
 *
 * - walk（成交模式，默认）：按所选范围内的挂单从最优价起逐档吃单，吃到要估的数量为止；
 *   挂单不够时只计能成交的部分。
 * - best / fivePercent：一个单价乘以数量（单价口径见 `tools/market/priceMethod.ts`）。
 */
import type { MarketOrder } from '@/core/capabilities/prices/stats';
import { PRICE_METHODS } from '@/shared/market/priceMethod';

export const APPRAISAL_PRICINGS = ['walk', ...PRICE_METHODS] as const;

export type AppraisalPricing = (typeof APPRAISAL_PRICINGS)[number];

export const DEFAULT_APPRAISAL_PRICING: AppraisalPricing = 'walk';

const KEY = 'appraisal-pricing';

export const isAppraisalPricing = (value: unknown): value is AppraisalPricing =>
  typeof value === 'string' && (APPRAISAL_PRICINGS as readonly string[]).includes(value);

export function readAppraisalPricing(): AppraisalPricing {
  try {
    const raw = localStorage.getItem(KEY);
    return isAppraisalPricing(raw) ? raw : DEFAULT_APPRAISAL_PRICING;
  } catch {
    return DEFAULT_APPRAISAL_PRICING;
  }
}

export function writeAppraisalPricing(pricing: AppraisalPricing): void {
  try {
    localStorage.setItem(KEY, pricing);
  } catch {
    // 忽略存储失败
  }
}

export interface WalkFill {
  /** 能成交的数量，不超过要估的数量 */
  filled: number;
  /** 能成交部分的总金额 */
  total: number;
  /** 能成交部分的均价；一个都成交不了时为 0 */
  average: number;
  /** 挂单量不够 */
  short: boolean;
}

/**
 * 逐档吃单。`side` 要求最优价在前（卖单升序、买单降序，见 `buildBook`）。
 * 订单要求的最小成交量大于还没成交的数量时跳过这张单（订单余量小于最小成交量时按余量算）。
 */
export function walkOrders(side: MarketOrder[], quantity: number): WalkFill {
  let filled = 0;
  let total = 0;
  for (const order of side) {
    const remaining = quantity - filled;
    if (remaining <= 0) {
      break;
    }
    if (remaining < Math.min(order.min_volume ?? 1, order.volume_remain)) {
      continue;
    }
    const taken = Math.min(order.volume_remain, remaining);
    filled += taken;
    total += taken * order.price;
  }
  return { filled, total, average: filled > 0 ? total / filled : 0, short: filled < quantity };
}
