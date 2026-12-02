import type { MarketOrder } from '@/api/market/stats';

/**
 * 按角色位置和导航路径标记订单（纯函数，不发请求）。
 *
 * 判定规则（"当前"指角色此刻所在的星系/空间站）：
 * - 路径：导航路径经过的星系（含当前星系和目的地星系），订单所在星系名标黄字。
 * - 卖单：挂在当前星系 → 淡绿；其中不在当前空间站（含未停靠）→ 黄色背景（盖过淡绿）。
 *   其他星系的卖单不标记。
 * - 买单：卖给它的人要处在它的收购范围内。
 *   station = 必须停靠在同一空间站；solarsystem = 同星系；region = 同星域；
 *   N 跳 = 当前星系到订单星系的跳数 ≤ N。范围内 → 淡绿，范围外 → 淡红。
 *   N 跳的订单在路线还没算出来时不标记（unknown），避免误导。
 */

export type OrderTone = 'near' | 'far';
export type OrderBackground = 'dock';

export interface OrderMark {
  /** 订单所在星系在导航路径上 */
  onPath: boolean;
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
  /** 导航路径上的星系 */
  path: ReadonlySet<number>;
  /** 订单星系所在星域；未知返回 undefined */
  regionOf: (systemId: number) => number | undefined;
  /** 当前星系到该星系的跳数；还没算出来返回 undefined */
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
  const onPath = systemId !== undefined && context.path.has(systemId);
  if (order.is_buy_order) {
    const inRange = buyInRange(order, context);
    return { onPath, tone: inRange === undefined ? undefined : inRange ? 'near' : 'far' };
  }
  if (systemId !== context.currentSystemId) return { onPath };
  const docked = context.currentDockId !== undefined && order.location_id === context.currentDockId;
  return { onPath, tone: 'near', background: docked ? undefined : 'dock' };
}

/**
 * 判断买单范围需要向 ESI 查路线的星系：只有「N 跳」范围、且不在当前星系的买单才需要。
 * 去重后按订单出现顺序最多返回 `limit` 个，避免对路线接口一次发太多请求。
 */
export function systemsNeedingRoute(
  orders: readonly MarketOrder[],
  currentSystemId: number,
  limit: number,
): number[] {
  const systems = new Set<number>();
  for (const order of orders) {
    if (systems.size >= limit) break;
    if (!order.is_buy_order || order.system_id === undefined || order.system_id === currentSystemId) continue;
    if (rangeJumps(order.range) === undefined) continue;
    systems.add(order.system_id);
  }
  return [...systems];
}

/** 路线（星系 ID 数组，含起点和终点）的跳数 */
export const routeJumps = (route: readonly number[]): number => Math.max(0, route.length - 1);

/**
 * 把地点名拆成「星系名 + 其余」，用来单独给星系名上色。
 * 空间站/建筑名通常以星系名开头（"Jita IV - Moon 4 - …"）；不是这样时返回 undefined（整个名称一起上色）。
 */
export function splitLocation(
  label: string,
  systemNames: readonly (string | undefined)[],
): string | undefined {
  for (const name of systemNames) {
    if (!name || !label.startsWith(name)) continue;
    const next = label.charAt(name.length);
    if (next === '' || next === ' ' || next === '-') return name;
  }
  return undefined;
}
