import type { MarketOrder } from '@/core/capabilities/prices/stats';

/** 玩家挂单可选的最长有效期（天） */
const MAX_PLAYER_DURATION = 90;

/**
 * NPC 的单有效期是 365 天，玩家的单最多 90 天。
 * 订单快照带同样的字段，一样判断；合同行的“有效期”是合同自己的，不算。
 */
export const isNpcOrder = (order: MarketOrder): boolean =>
  !order.contract && (order.duration ?? 0) > MAX_PLAYER_DURATION;
