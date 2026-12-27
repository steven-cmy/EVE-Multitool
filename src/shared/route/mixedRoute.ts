/**
 * 一条路线里过门和跳跃混着走（纯函数）：起点、途经点、终点之间的每一段各选一种走法。
 * 过门段和普通路线一样算，跳跃段和跳跃规划一样算；一段走不通不影响其他段。
 */
import type { GateGraph } from '@/core/sde/gateRoute';
import { findFastGates, type GateTiming } from './fastGates';
import { gateBlocked, type GateLimits } from './gateLimits';
import { canJumpTo, findJumpRoute, FIRST_UNKNOWN_SPACE_ID } from './jump';
import type { LegKind } from './legKinds';
import { pickedJumpRoute } from './routePlan';
import { gateAvoided, type RouteAvoid } from './routeAvoid';
import { findRoute, type RouteMode, type RouteOptions } from './routing';
import { securityClass } from './security';
import type { MapSystem } from './types';

/**
 * ship：还没选跳跃的船；landing：跳不进终点；departure：虫洞星系里用不了跳跃引擎；
 * entry：船过不了通往终点的星门；path：按现在的设置没有路。
 */
export type LegFailure = 'ship' | 'landing' | 'departure' | 'entry' | 'path';

export interface RouteLeg {
  kind: LegKind;
  from: number;
  to: number;
  /** 途经的星系，含两端；走不通时为空 */
  systems: number[];
  failed?: LegFailure;
  /** 途中每一站都是定好的：用户挑的，或自动找出来的 */
  picked?: boolean;
}

export interface MixedPlan {
  stops: readonly number[];
  /** kinds[i] 是 stops[i] 到 stops[i + 1] 怎么走 */
  kinds: readonly LegKind[];
  avoid: RouteAvoid;
  mode: RouteMode;
  /** 过门按用时最短选路；不填按跳数最少 */
  timing?: GateTiming;
  /** 跳跃距离；没选船时为空 */
  range?: number;
  limits?: GateLimits;
  prefer?: (id: number) => boolean;
  /** legKey → 这一段中间的每一站 */
  picks?: ReadonlyMap<string, readonly number[]>;
}

/** 定好的过门路线；有一道门不能走，或经过要避开的星系时返回 undefined，改用自动路线 */
function pickedGateRoute(
  systems: ReadonlyMap<number, MapSystem>,
  graph: GateGraph,
  { avoid, limits, mode }: MixedPlan,
  route: readonly number[],
): number[] | undefined {
  const open = route.slice(1).every((id, index) => {
    const here = route[index]!;
    if (!graph.get(here)?.includes(id) || gateAvoided(avoid, here, id)) return false;
    if (limits && gateBlocked(systems.get(id), limits)) return false;
    if (index === route.length - 2) return true;
    return (
      !avoid.systems.has(id) &&
      (mode !== 'highsec' || securityClass(systems.get(id)?.security ?? 0) === 'high')
    );
  });
  return open ? [...route] : undefined;
}

export const legKey = (from: number, to: number): string => `${from}>${to}`;

export function planLegs(
  systems: ReadonlyMap<number, MapSystem>,
  graph: GateGraph,
  plan: MixedPlan,
): RouteLeg[] {
  const avoid = plan.avoid.systems;
  const { range, limits, stops, timing } = plan;
  const options: RouteOptions = {
    mode: plan.mode,
    avoid,
    securityOf: (id) => systems.get(id)?.security ?? 0,
    closed: (a, b) => gateAvoided(plan.avoid, a, b),
    blocked: limits && ((id) => gateBlocked(systems.get(id), limits)),
  };
  const kindOf = (index: number): LegKind => plan.kinds[index] ?? 'gate';
  const picksOf = (index: number) => plan.picks?.get(legKey(stops[index]!, stops[index + 1]!));
  const legs: RouteLeg[] = [];
  /** 用时最短的路线，后面连着的过门段一次算好 */
  const quick = new Map<number, number[]>();
  const fastPath = (index: number): number[] | undefined => {
    if (!quick.has(index)) {
      let end = index + 1;
      while (end < stops.length - 1 && kindOf(end) === 'gate' && !picksOf(end)) end++;
      const previous = legs[index - 1];
      const before =
        previous?.kind === 'gate' ? previous.systems[previous.systems.length - 2] : undefined;
      const solve = (to: number) =>
        findFastGates(graph, stops.slice(index, to + 1), options, timing!, before);
      // 后面有一段走不通时，只算这一段
      const paths = solve(end) ?? (end > index + 1 ? solve(index + 1) : undefined);
      paths?.forEach((path, i) => quick.set(index + i, path));
    }
    return quick.get(index);
  };
  const legOf = (to: number, index: number): RouteLeg => {
    const from = stops[index]!;
    const kind = kindOf(index);
    const fail = (failed: LegFailure): RouteLeg => ({ kind, from, to, systems: [], failed });
    const goal = systems.get(to);
    const picks = picksOf(index);
    if (kind === 'gate') {
      if (limits && from !== to && gateBlocked(goal, limits)) return fail('entry');
      const fixed = picks && pickedGateRoute(systems, graph, plan, [from, ...picks, to]);
      if (fixed) return { kind, from, to, systems: fixed, picked: true };
      const path = timing ? fastPath(index) : findRoute(graph, from, to, options);
      return path ? { kind, from, to, systems: path } : fail('path');
    }
    if (from >= FIRST_UNKNOWN_SPACE_ID) return fail('departure');
    if (goal && !canJumpTo(goal)) return fail('landing');
    if (!range) return fail('ship');
    const picked =
      picks && pickedJumpRoute(systems, { from, to, via: [], avoid: [...avoid] }, range, picks);
    if (picked) return { kind, from, to, systems: picked, picked: true };
    const path = findJumpRoute(systems, from, to, range, avoid, plan.prefer);
    return path ? { kind, from, to, systems: path } : fail('path');
  };
  stops.slice(1).forEach((to, index) => legs.push(legOf(to, index)));
  return legs;
}

// ---- 地址栏 ----

/** 定好的站：把每一段的站和途经点连成一串 */
export function picksText(legs: readonly RouteLeg[]): string {
  if (!legs.some((leg) => leg.picked)) return '';
  return legs
    .flatMap((leg, index) => [
      ...(leg.picked ? leg.systems.slice(1, -1) : []),
      ...(index < legs.length - 1 ? [leg.to] : []),
    ])
    .join(',');
}

export function parsePicks(
  ids: readonly number[],
  stops: readonly number[],
): Map<string, number[]> {
  const out = new Map<string, number[]>();
  let leg = 1;
  let between: number[] = [];
  const close = () => {
    if (between.length && leg < stops.length)
      out.set(legKey(stops[leg - 1]!, stops[leg]!), between);
    between = [];
    leg++;
  };
  for (const id of ids) {
    if (leg < stops.length - 1 && id === stops[leg]) close();
    else between.push(id);
  }
  close();
  return out;
}
