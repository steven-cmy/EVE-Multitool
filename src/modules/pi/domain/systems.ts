/**
 * 星系 → 行星类型数量（public/sde/system-planets.json，由 scripts/systemPlanets.mjs 从 SDE mapPlanets 生成），
 * 以及按跳数 / 光年划范围汇总。纯函数。
 */
import { planetKeyOfTypeID, PLANET_KEYS, type PlanetKey } from '@/shared/planetary/planets';
import type { SystemPlanetRow } from '@/core/sde/systemPlanets';

export type { SystemPlanetRow };

export type PlanetCounts = Record<PlanetKey, number>;

export const emptyCounts = (): PlanetCounts =>
  Object.fromEntries(PLANET_KEYS.map((key) => [key, 0])) as PlanetCounts;


export interface SystemPlanetIndex {
  /** 星系 id → 各可殖民类型的数量 */
  counts: ReadonlyMap<number, PlanetCounts>;
  /** 星系 id → 不可殖民（破碎 / 烧焦）行星数量 */
  uncolonizable: ReadonlyMap<number, number>;
}

export function buildSystemPlanetIndex(rows: readonly SystemPlanetRow[]): SystemPlanetIndex {
  const counts = new Map<number, PlanetCounts>();
  const uncolonizable = new Map<number, number>();
  for (const row of rows) {
    const [id, ...rest] = row;
    if (id === undefined) continue;
    const entry = emptyCounts();
    let other = 0;
    for (let i = 0; i + 1 < rest.length; i += 2) {
      const key = planetKeyOfTypeID(rest[i]!);
      if (key) entry[key] += rest[i + 1]!;
      else other += rest[i + 1]!;
    }
    counts.set(id, entry);
    if (other > 0) uncolonizable.set(id, other);
  }
  return { counts, uncolonizable };
}

/** 把若干星系的行星数量加起来；索引里没有的星系忽略 */
export function sumCounts(index: SystemPlanetIndex, systemIds: Iterable<number>): PlanetCounts {
  const total = emptyCounts();
  for (const id of systemIds) {
    const entry = index.counts.get(id);
    if (!entry) continue;
    for (const key of PLANET_KEYS) total[key] += entry[key];
  }
  return total;
}

/** 手填数量里大于 0 的类型 */
export const presentKeys = (counts: Readonly<PlanetCounts>): PlanetKey[] =>
  PLANET_KEYS.filter((key) => counts[key] > 0);

/** 光年范围内的星系 id（含起点）；position 单位是 0.001 光年 */
export function systemsWithinLy(
  positions: ReadonlyMap<number, readonly [number, number, number]>,
  origin: number,
  ly: number,
): number[] {
  const from = positions.get(origin);
  if (!from) return [origin];
  const limit = ly * 1000;
  const result: number[] = [];
  for (const [id, p] of positions) {
    if (Math.hypot(p[0] - from[0], p[1] - from[1], p[2] - from[2]) <= limit) result.push(id);
  }
  return result;
}

/** 跳数范围内的星系 id：jumps 是从起点 BFS 得到的跳数表（见 gateRoute 的 jumpsFrom） */
export const systemsWithinJumps = (jumps: ReadonlyMap<number, number>, maxJumps: number): number[] =>
  [...jumps].filter(([, n]) => n <= maxJumps).map(([id]) => id);
