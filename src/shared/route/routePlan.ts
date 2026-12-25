/**
 * 星图和其他工具共用的路线：星图和生产计划的物流都从这里算，两边的结果总是一样。
 * 路线用地址栏参数传递：别的工具带着 use（回到哪个页面）和 key（是哪一条路线）打开星图，改好后再带回去。
 */
import type { GateGraph } from '@/core/sde/gateRoute';
import { jumpsFrom } from '@/core/sde/gateRoute';
import { kindsText, type LegKind } from './legKinds';
import { canJumpTo, lightYears, planJumpRoute } from './jump';
import { gateBlocked, type GateLimits } from './gateLimits';
import { findRoute, planRoute, type PlannedRoute, type RouteMode } from './routing';
import type { MapSystem } from './types';

export const ROUTE_MODES: readonly RouteMode[] = ['shortest', 'highsec', 'avoid'];

export interface RoutePlan {
  from: number;
  to: number;
  via: number[];
  avoid: number[];
  mode: RouteMode;
}
type Systems = ReadonlyMap<number, MapSystem>;
type Stops = Pick<RoutePlan, 'from' | 'to' | 'via'>;

export const stopsOf = ({ from, via, to }: Stops): number[] => [from, ...via, to];

export const gateRouteOf = (
  systems: Systems,
  graph: GateGraph,
  plan: RoutePlan,
  limits?: GateLimits,
): PlannedRoute =>
  planRoute(graph, stopsOf(plan), {
    mode: plan.mode,
    avoid: new Set(plan.avoid),
    securityOf: (id) => systems.get(id)?.security ?? 0,
    blocked: limits && ((id) => gateBlocked(systems.get(id), limits)),
  });

export const jumpRouteOf = (
  systems: Systems,
  plan: Omit<RoutePlan, 'mode'>,
  range: number,
  prefer?: (id: number) => boolean,
): PlannedRoute => planJumpRoute(systems, stopsOf(plan), range, new Set(plan.avoid), prefer);

/**
 * 用户逐站挑过的跳跃路线：picks 是起点和终点之间的每一站。
 * 起点、途经点、避开的星系或跳跃距离改过以后，有一跳对不上就返回 undefined，改用自动路线。
 */
export function pickedJumpRoute(
  systems: Systems,
  plan: Omit<RoutePlan, 'mode'>,
  range: number,
  picks: readonly number[],
): number[] | undefined {
  if (!picks.length) return undefined;
  const path = [plan.from, ...picks, plan.to];
  let passed = 0;
  for (const id of picks) if (id === plan.via[passed]) passed++;
  if (passed < plan.via.length) return undefined;
  const reachable = path.slice(1).every((id, index) => {
    const [here, there] = [systems.get(path[index]!), systems.get(id)];
    if (!here || !there || !canJumpTo(there) || lightYears(here, there) > range) return false;
    return id === plan.to || !plan.avoid.includes(id) || plan.via.includes(id);
  });
  return reachable ? path : undefined;
}

/** 每一跳多少光年 */
export const jumpDistances = (systems: Systems, route: readonly number[]): number[] =>
  route.slice(1).map((id, index) => lightYears(systems.get(route[index]!)!, systems.get(id)!));

export interface JumpDelivery {
  /** 跳跃经过的星系，含起点 */
  systems: number[];
  /** 最后跳到哪里；终点能直接跳进去时就是终点 */
  landing: number;
  /** 从 landing 到终点还要走几道星门 */
  gates: number;
  /** 走星门经过的星系，含 landing 和终点 */
  approach: number[];
}

/** 终点在高安时跳不进去：先跳到附近的星系，再走星门。指定了 landing 就只用它 */
export function jumpDelivery(
  systems: Systems,
  graph: GateGraph,
  plan: Omit<RoutePlan, 'mode'>,
  range: number,
  landing?: number,
  limits?: GateLimits,
): JumpDelivery | undefined {
  const goal = systems.get(plan.to);
  if (!goal) return undefined;
  let ends: [number, number][];
  if (canJumpTo(goal)) ends = [[plan.to, 0]];
  else {
    const near = jumpsFrom(graph, plan.to);
    ends = landing
      ? near.has(landing)
        ? [[landing, near.get(landing)!]]
        : []
      : [...near]
          .filter(
            ([id]) =>
              id !== plan.from &&
              !plan.avoid.includes(id) &&
              systems.has(id) &&
              canJumpTo(systems.get(id)!),
          )
          .sort((a, b) => a[1] - b[1])
          .slice(0, 5);
  }
  for (const [end] of ends) {
    const approach = findRoute(graph, end, plan.to, {
      mode: 'shortest',
      avoid: new Set(plan.avoid),
      securityOf: () => 0,
      blocked: limits && ((id) => gateBlocked(systems.get(id), limits)),
    });
    if (!approach) continue;
    const route = jumpRouteOf(systems, { ...plan, to: end }, range);
    if (!route.failed)
      return { systems: route.systems, landing: end, gates: approach.length - 1, approach };
  }
  return undefined;
}

// ---- 地址栏 ----

/** 哪个页面要用这条路线 */
export interface RouteUser {
  /** 路由名 */
  use: string;
  /** 那个页面自己认的标识，星图原样带回 */
  key: string;
}
export interface RouteOffer extends RoutePlan {
  tab: 'route' | 'jump';
  ship?: number;
  /** 跳跃引擎校对理论的等级 */
  skill?: number;
  /** 每一段怎么走；没写时按 tab，全程都一样 */
  legs?: readonly LegKind[];
  /** 对齐时间（秒），算过技能的 */
  align?: number;
}

export const routeQuery = (offer: RouteOffer): Record<string, string> => ({
  tab: offer.tab,
  from: String(offer.from),
  to: String(offer.to),
  ...(offer.via.length ? { via: offer.via.join(',') } : {}),
  ...(offer.avoid.length ? { avoid: offer.avoid.join(',') } : {}),
  ...(offer.mode === 'shortest' ? {} : { mode: offer.mode }),
  ...(offer.legs ? { legs: kindsText(offer.legs) } : {}),
  ...(offer.ship ? { ship: String(offer.ship) } : {}),
  ...(offer.ship && offer.align ? { align: offer.align.toFixed(2) } : {}),
  ...(offer.ship && offer.skill !== undefined ? { jdc: String(offer.skill) } : {}),
});

/** 打开星图规划一条路线；给了 user，星图上会有把路线带回去的按钮 */
export const mapRouteLocation = (offer: RouteOffer, user?: RouteUser) => ({
  name: 'map',
  query: { ...routeQuery(offer), ...user },
});

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const ids = (value: unknown): number[] =>
  text(value)
    .split(',')
    .map(Number)
    .filter((id) => Number.isInteger(id) && id > 0);

/** 读带回来的路线；缺起点、终点或标识时当作没有 */
export function parseRouteOffer(
  query: Record<string, unknown>,
): (RouteOffer & { key: string }) | undefined {
  const [from] = ids(query.from);
  const [to] = ids(query.to);
  const key = text(query.key);
  if (!from || !to || !key) return undefined;
  return {
    key,
    from,
    to,
    tab: query.tab === 'jump' ? 'jump' : 'route',
    via: ids(query.via),
    avoid: ids(query.avoid),
    mode: ROUTE_MODES.find((mode) => mode === query.mode) ?? 'shortest',
    ship: ids(query.ship)[0],
  };
}
