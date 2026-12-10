import type { MarketOrder } from '@/core/capabilities/prices/stats';

/**
 * 按角色位置标记订单（纯函数，不发请求）。
 *
 * 判定规则（"当前"指角色此刻所在的星系/空间站）：
 *  * - 卖单：挂在当前星系 → 淡绿；其中不在当前空间站（含未停靠）→ 黄色背景（盖过淡绿）。
 *   其他星系的卖单不标记。
 * - 买单：卖给它的人要处在它的收购范围内。
 *   station = 必须停靠在同一空间站；solarsystem = 同星系；region = 同星域；
 *   N 跳 = 当前星系到订单星系的跳数 ≤ N。范围内 → 淡绿，范围外 → 淡红。
 *   N 跳的订单在不可达或还没算出来时不标记（unknown），避免误导。
 */

export type OrderTone = 'near' | 'far';
export type OrderBackground = 'dock';

export interface OrderMark {
  /** 淡绿 near / 淡红 far；undefined = 不标记 */
  tone?: OrderTone;
  /** 黄色背景：卖单在当前星系但不在当前空间站 */
  background?: OrderBackground;
}

export interface MarkContext {
  currentSystemId: number;
  /** 角色当前停靠的空间站或建筑；未停靠时 undefined */
  currentDockId?: number;
  currentRegionId?: number;
  /** 订单星系所在星域；未知返回 undefined */
  regionOf: (systemId: number) => number | undefined;
  /** 当前星系到该星系的跳数；不可达或还没算出来返回 undefined */
  jumpsTo: (systemId: number) => number | undefined;
}

/** 范围字符串里的跳数；station / solarsystem / region / 缺失返回 undefined */
export function rangeJumps(range: string | undefined): number | undefined {
  if (range === undefined) return undefined;
  const jumps = Number(range);
  return Number.isInteger(jumps) && jumps >= 0 ? jumps : undefined;
}

/** 买单是否在收购范围内；无法判断返回 undefined */
export function buyInRange(order: MarketOrder, context: MarkContext): boolean | undefined {
  const systemId = order.system_id;
  if (systemId === undefined) return undefined;
  switch (order.range) {
    case undefined:
      return undefined;
    case 'station':
      return context.currentDockId !== undefined && order.location_id === context.currentDockId;
    case 'solarsystem':
      return systemId === context.currentSystemId;
    case 'region': {
      const region = context.regionOf(systemId);
      return region === undefined || context.currentRegionId === undefined
        ? undefined
        : region === context.currentRegionId;
    }
    default: {
      const limit = rangeJumps(order.range);
      if (limit === undefined) return undefined;
      if (systemId === context.currentSystemId) return true;
      const jumps = context.jumpsTo(systemId);
      return jumps === undefined ? undefined : jumps <= limit;
    }
  }
}

export function markOrder(order: MarketOrder, context: MarkContext): OrderMark {
  const systemId = order.system_id;
  if (order.is_buy_order) {
    const inRange = buyInRange(order, context);
    return { tone: inRange === undefined ? undefined : inRange ? 'near' : 'far' };
  }
  if (systemId !== context.currentSystemId) return {};
  const docked = context.currentDockId !== undefined && order.location_id === context.currentDockId;
  return { tone: 'near', background: docked ? undefined : 'dock' };
}
