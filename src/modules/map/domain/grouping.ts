/**
 * 按星座或星域合并星图上的点，和游戏里的星图一样：每个星座（星域）只画一个点，
 * 连线变成它们之间的连线；展开的那几个仍画成一个个星系。
 */
import type { MapSystem } from '@/shared/route/types';

export const GROUP_LEVELS = ['system', 'constellation', 'region'] as const;
export type GroupLevel = (typeof GROUP_LEVELS)[number];

/** 星域、星座、星系的 ID 各占一段，不会相同 */
const FIRST_SYSTEM_ID = 30000000;
export const isGroup = (id: number): boolean => id < FIRST_SYSTEM_ID;

/** 星系属于哪一个点；不合并时为 undefined */
export const groupOf = (level: GroupLevel, system: MapSystem | undefined): number | undefined =>
  level === 'system' ? undefined : system?.[`${level}ID`] || undefined;

interface Place {
  id: number;
  x: number;
  y: number;
  z: number;
}

/** 每个星座或星域的中心 */
export function centres(places: readonly Place[], keyOf: (id: number) => number | undefined) {
  const sums = new Map<number, [x: number, y: number, z: number, count: number]>();
  for (const { id, x, y, z } of places) {
    const key = keyOf(id);
    if (!key) continue;
    const sum = sums.get(key) ?? [0, 0, 0, 0];
    sums.set(key, [sum[0] + x, sum[1] + y, sum[2] + z, sum[3] + 1]);
  }
  return new Map(
    [...sums].map(([id, [x, y, z, n]]) => [id, { id, x: x / n, y: y / n, z: z / n }] as const),
  );
}

/** 选中的这些星系在哪些点里：选中的部分总是展开成星系 */
export const openedBy = (
  chosen: Iterable<number>,
  keyOf: (id: number) => number | undefined,
): Set<number> => new Set([...chosen].flatMap((id) => keyOf(id) ?? []));

export interface Grouping<T extends Place> {
  nodes: (T | Place)[];
  edges: [number, number][];
  /** 星系画在哪个点上：自己，或它所在的星座、星域 */
  nodeOf: (id: number) => number;
}

/**
 * @param open 展开的星座或星域
 * @param single 另外要单独画出来的星系（路线经过的、跳跃范围内的）
 */
export function groupPoints<T extends Place>(
  places: readonly T[],
  edges: readonly [number, number][],
  keyOf: (id: number) => number | undefined,
  open: ReadonlySet<number>,
  single: ReadonlySet<number>,
): Grouping<T> {
  const nodeOf = (id: number) => {
    const key = keyOf(id);
    return !key || open.has(key) || single.has(id) ? id : key;
  };
  const alone = places.filter(({ id }) => nodeOf(id) === id);
  const used = new Set(places.map(({ id }) => nodeOf(id)));
  const groups = [...centres(places, keyOf).values()].filter(({ id }) => used.has(id));
  const links = new Map<string, [number, number]>();
  for (const [a, b] of edges) {
    const pair: [number, number] = [nodeOf(a), nodeOf(b)];
    if (pair[0] === pair[1]) continue;
    pair.sort((x, y) => x - y);
    links.set(pair.join(), pair);
  }
  return { nodes: [...alone, ...groups], edges: [...links.values()], nodeOf };
}

/** 在各星系的数值之外，加上每个星座或星域合并后的数值 */
export function withGroups(
  values: ReadonlyMap<number, number>,
  keyOf: (id: number) => number | undefined,
  how: 'sum' | 'average',
): Map<number, number> {
  const sums = new Map<number, [total: number, count: number]>();
  for (const [id, value] of values) {
    const key = keyOf(id);
    if (!key) continue;
    const [total, count] = sums.get(key) ?? [0, 0];
    sums.set(key, [total + value, count + 1]);
  }
  const merged = new Map(values);
  for (const [key, [total, count]] of sums) merged.set(key, how === 'sum' ? total : total / count);
  return merged;
}

/** 代表整个星座或星域的“星系”：安全等级取平均，用来上色 */
export function groupSystem(id: number, members: readonly MapSystem[]): MapSystem {
  const total = members.reduce((sum, system) => sum + system.security, 0);
  return { ...members[0]!, id, security: total / members.length };
}
