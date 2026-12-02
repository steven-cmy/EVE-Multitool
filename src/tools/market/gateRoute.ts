/**
 * 星门路线的本地计算（纯函数）：用来判断买单的「N 跳」收购范围。
 *
 * 按官方路线指南的「Shorter」成本函数：每过一道星门成本都是 1，等价于广度优先搜索，
 * 不考虑星系安等。图由 SDE 的 mapStargates 生成（见 scripts/build-sde-index.mjs 的 gates.json），
 * 不含虫洞、Ansiblex、Shipcaster 等玩家/临时连接。
 */

/** 邻接表：星系 ID → 相邻星系 ID */
export type GateGraph = ReadonlyMap<number, readonly number[]>;

/** 由无向边列表建图；自环和重复边忽略 */
export function buildGateGraph(edges: readonly (readonly [number, number])[]): GateGraph {
  const graph = new Map<number, Set<number>>();
  const link = (from: number, to: number) => {
    let set = graph.get(from);
    if (!set) graph.set(from, (set = new Set()));
    set.add(to);
  };
  for (const [a, b] of edges) {
    if (a === b) continue;
    link(a, b);
    link(b, a);
  }
  return new Map([...graph].map(([id, set]) => [id, [...set]]));
}

/** 从起点做一次广度优先搜索，得到到所有可达星系的跳数（含起点自身 = 0）；不可达的星系没有条目，起点不在图里时只含起点自身 */
export function jumpsFrom(graph: GateGraph, origin: number): ReadonlyMap<number, number> {
  const jumps = new Map<number, number>([[origin, 0]]);
  const queue = [origin];
  for (let head = 0; head < queue.length; head++) {
    const current = queue[head]!;
    const next = jumps.get(current)! + 1;
    for (const neighbour of graph.get(current) ?? []) {
      if (jumps.has(neighbour)) continue;
      jumps.set(neighbour, next);
      queue.push(neighbour);
    }
  }
  return jumps;
}

