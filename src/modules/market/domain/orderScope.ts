/**
 * 订单过滤策略：决定在某个地点能与哪些订单成交。订单簿、滑点和套利都经过这里。
 * 目前只按订单所在空间站过滤。
 *
 * TODO: 纳入范围买单。买单带 `range`（station / solarsystem / region / 跳数）和 `system_id`，
 * 判断一张买单能否在目标空间站成交，需要它到目标星系的星门跳数（SDE 星门连接图，或
 * ESI 路线接口）。实现时扩充 `MarketOrder` 的字段，再提供一个按跳数判断的 `OrderScope`；
 * 卖单仍然只能在挂单所在的空间站成交。
 */
import type { MarketLocation } from '@/core/capabilities/prices/source';
import type { MarketOrder } from '@/core/capabilities/prices/stats';

export type OrderScope = (order: MarketOrder) => boolean;

/** 看所选地点的订单：交易中心看空间站，任意星系看星系，星域不过滤 */
export const locationScope = (
  location: Pick<MarketLocation, 'stationId' | 'systemId'>,
): OrderScope | undefined =>
  location.stationId !== undefined
    ? stationScope(location.stationId)
    : location.systemId === undefined
      ? undefined
      : (order) => order.system_id === location.systemId;

/** 只看挂在该空间站的订单；不传空间站（整个星域模式）= 不过滤 */
export const stationScope = (stationId: number | undefined): OrderScope | undefined =>
  stationId === undefined ? undefined : (order) => order.location_id === stationId;
