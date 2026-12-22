import type { MarketOrder } from '@/core/capabilities/prices/stats';

const DAY_MS = 86_400_000;

/**
 * NPC 的常驻单：ESI 只返回有效的订单，玩家的单过了 `issued + duration` 就会消失，
 * 所以到期时间早已过去却仍在列表里的，只能是 NPC 的常驻单。留一天的时间误差。
 * 订单快照里的单、合同行不判断。
 */
export const isNpcOrder = (order: MarketOrder, now = Date.now()): boolean => {
  if (order.snapshot || order.contract || !order.issued || !order.duration) return false;
  const expires = new Date(order.issued).getTime() + order.duration * DAY_MS;
  return Number.isFinite(expires) && expires < now - DAY_MS;
};
