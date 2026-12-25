/**
 * 星门路线（纯函数，图来自 SDE 的 gates.json）。
 * - shortest：跳数最少；
 * - highsec：途经的星系必须是高安（起点、途经点、终点除外），走不通就没有路线；
 * - avoid：尽量避开低安和 0.0（每进入一个这样的星系记很大的代价），实在绕不开仍然给路线。
 * 三种模式都可以再指定要绕开的星系。按用时最短选路见 fastGates.ts。
 */
import type { GateGraph } from '@/core/sde/gateRoute';
import { MinQueue } from './queue';
import { securityClass } from './security';

export type RouteMode = 'shortest' | 'highsec' | 'avoid';

export interface RouteOptions {
  mode: RouteMode;
  avoid?: ReadonlySet<number>;
  securityOf: (id: number) => number;
  /** 船进不去的星系，终点也不行 */
  blocked?: (id: number) => boolean;
  /** 不能走的星门连接 */
  closed?: (from: number, to: number) => boolean;
}

const UNSAFE_PENALTY = 100_000;

/** 两点间的路线（含两端）；走不通返回 undefined */
export function findRoute(
  graph: GateGraph,
  from: number,
  to: number,
  { mode, avoid, securityOf, blocked, closed }: RouteOptions,
): number[] | undefined {
  if (from === to) return [from];
  const best = new Map<number, number>([[from, 0]]);
  const previous = new Map<number, number>();
  const queue = new MinQueue<number>();
  queue.push(0, from);
  while (queue.size) {
    const { cost, value } = queue.pop()!;
    if (value === to) {
      const path = [to];
      while (path[0] !== from) path.unshift(previous.get(path[0]!)!);
      return path;
    }
    if (cost > best.get(value)!) continue;
    for (const next of graph.get(value) ?? []) {
      if (blocked?.(next) || closed?.(value, next) || (next !== to && avoid?.has(next))) continue;
      const safe = securityClass(securityOf(next)) === 'high';
      if (mode === 'highsec' && !safe && next !== to) continue;
      const total = cost + 1 + (mode === 'avoid' && !safe ? UNSAFE_PENALTY : 0);
      if (total < (best.get(next) ?? Infinity)) {
        best.set(next, total);
        previous.set(next, value);
        queue.push(total, next);
      }
    }
  }
  return undefined;
}

export interface PlannedRoute {
  /** 整条路线上的星系，含起点 */
  systems: number[];
  /** 走不通的那一段 [起, 止]；有它时 systems 只到这一段之前 */
  failed?: [number, number];
}

/** 依次经过各个点（起点、途经点、终点） */
export function planRoute(graph: GateGraph, stops: number[], options: RouteOptions): PlannedRoute {
  const systems = stops.slice(0, 1);
  for (let i = 1; i < stops.length; i++) {
    const leg = findRoute(graph, stops[i - 1]!, stops[i]!, options);
    if (!leg) return { systems, failed: [stops[i - 1]!, stops[i]!] };
    systems.push(...leg.slice(1));
  }
  return { systems };
}
