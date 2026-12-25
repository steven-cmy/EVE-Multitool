/**
 * 用时最短的过门路线（纯函数），用时和 gateTime.ts 的估算是同一套算法。
 *
 * 在一个星系里要跃迁多远，取决于从哪座星门进来、去哪座星门，所以状态是“从哪里进到哪个星系”，不只是星系。
 * 几段连着的过门一起算：到途经点时从哪座门进来，会影响下一段。
 */
import type { GateDistance } from '@/core/sde/gatePositions';
import type { GateGraph } from '@/core/sde/gateRoute';
import { AVERAGE_WARP_AU, DEFAULT_PASS_SECONDS, warpSeconds, type Flight } from './gateTime';
import { MinQueue } from './queue';
import type { RouteOptions } from './routing';
import { securityClass } from './security';

export interface GateTiming {
  flight: Flight;
  /** 通过时间，秒 */
  pass?: number;
  /** 没有时按平均距离估算 */
  distance?: GateDistance;
}

/** 比任何路线都长，但相加不会丢掉秒以下的精度 */
const UNSAFE_PENALTY = 10_000_000;

interface Visit {
  node: number;
  /** 从哪个星系过门进来的；0 是不知道在星系里的哪里 */
  came: number;
  /** 正在去第几个点 */
  stage: number;
  parent?: Visit;
}

/** 依次经过 stops 的每一段（各含两端）；有一段走不通就返回 undefined。before：从哪个星系过门进到起点的 */
export function findFastGates(
  graph: GateGraph,
  stops: readonly number[],
  { mode, avoid, securityOf, blocked, closed }: RouteOptions,
  { flight, pass = DEFAULT_PASS_SECONDS, distance }: GateTiming,
  before = 0,
): number[][] | undefined {
  const warp = (au: number) =>
    au > 0 ? flight.align + warpSeconds(au, flight.warp, flight.speed) : 0;
  const average = warp(AVERAGE_WARP_AU);
  const best = stops.map(() => new Map<number, number>());
  const queue = new MinQueue<Visit>();
  // 星系 ID 都小于 10^8，两个拼起来仍是安全整数
  const put = (cost: number, visit: Visit) => {
    const key = visit.came * 1e8 + visit.node;
    const known = best[visit.stage]!;
    if (cost >= (known.get(key) ?? Infinity)) return;
    known.set(key, cost);
    queue.push(cost, visit);
  };
  put(0, { node: stops[0]!, came: before, stage: 1 });
  while (queue.size) {
    const { cost, value: here } = queue.pop()!;
    const { node, came, stage } = here;
    if (cost > best[stage]!.get(came * 1e8 + node)!) continue;
    const goal = stops[stage]!;
    if (node === goal) {
      if (stage === stops.length - 1) return pathsOf(here);
      put(cost, { node, came, stage: stage + 1, parent: here });
      continue;
    }
    for (const next of graph.get(node) ?? []) {
      if (blocked?.(next) || closed?.(node, next) || (next !== goal && avoid?.has(next))) continue;
      const safe = securityClass(securityOf(next)) === 'high';
      if (mode === 'highsec' && !safe && next !== goal) continue;
      const au = came === next ? 0 : came ? distance?.(node, came, next) : undefined;
      const seconds = (au === undefined ? average : warp(au)) + pass;
      put(cost + seconds + (mode === 'avoid' && !safe ? UNSAFE_PENALTY : 0), {
        node: next,
        came: node,
        stage,
        parent: here,
      });
    }
  }
  return undefined;
}

function pathsOf(last: Visit): number[][] {
  const paths: number[][] = Array.from({ length: last.stage }, () => []);
  for (let at: Visit | undefined = last; at; at = at.parent) paths[at.stage - 1]!.unshift(at.node);
  return paths;
}
