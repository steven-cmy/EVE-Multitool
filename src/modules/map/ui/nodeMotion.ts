/** 一种画法：星系画在哪个点上，每个点排第几 */
export interface NodeLayout {
  nodeOf: (system: number) => number;
  index: ReadonlyMap<number, number>;
}

/**
 * 点合并或展开时怎么移动。都用点的序号：
 * - starts：新的点 → 从哪个旧点出发。原来就有的从原处，展开出来的从它们原来所在的那个点；
 *   由几个旧点合成的不在里面，直接出现在自己的位置。
 * - ghosts：图上不再有的旧点 → 并进哪个新点。
 */
export function startsAndGhosts(systems: Iterable<number>, before: NodeLayout, after: NodeLayout) {
  const cameFrom = new Map<number, Set<number>>();
  const wentTo = new Map<number, Set<number>>();
  const add = (map: Map<number, Set<number>>, key: number, value: number) => {
    const known = map.get(key);
    if (known) known.add(value);
    else map.set(key, new Set([value]));
  };
  for (const system of systems) {
    const old = before.index.get(before.nodeOf(system));
    const next = after.index.get(after.nodeOf(system));
    if (old === undefined || next === undefined) continue;
    add(cameFrom, next, old);
    add(wentTo, old, next);
  }
  const starts = new Map<number, number>();
  for (const [id, next] of after.index) {
    const same = before.index.get(id);
    const [from, more] = cameFrom.get(next) ?? [];
    if (same !== undefined) starts.set(next, same);
    else if (from !== undefined && more === undefined) starts.set(next, from);
  }
  const ghosts = new Map<number, number>();
  for (const [id, old] of before.index) {
    if (after.index.has(id)) continue;
    const [to, more] = wentTo.get(old) ?? [];
    if (to !== undefined && more === undefined) ghosts.set(old, to);
  }
  return { starts, ghosts };
}
