/**
 * 跳跃引擎规划（纯函数）。距离按星系三维坐标的直线距离（光年）。
 * 可以跳过去的目标：已知空间里安等低于 0.45 的星系；Pochven 和 Zarzakh 开不了诱导。
 */
import { MinQueue } from './queue';
import { securityClass } from './security';
import type { MapSystem } from './types';

export const POCHVEN_REGION = 10000070;
export const ZARZAKH = 30100000;
/** 虫洞等未知空间从这个 ID 开始 */
export const FIRST_UNKNOWN_SPACE_ID = 31000000;

/** 舰船的跳跃距离：基础值加「跳跃引擎校正」技能（每级百分比） */
export const jumpRange = (baseLy: number, skillLevel: number, bonusPercent: number): number =>
  baseLy * (1 + (bonusPercent * Math.min(5, Math.max(0, skillLevel))) / 100);

export const canJumpTo = (system: MapSystem): boolean =>
  system.id < FIRST_UNKNOWN_SPACE_ID &&
  securityClass(system.security) !== 'high' &&
  system.regionID !== POCHVEN_REGION &&
  system.id !== ZARZAKH;

export const lightYears = (a: MapSystem, b: MapSystem): number =>
  Math.hypot(
    a.position[0] - b.position[0],
    a.position[1] - b.position[1],
    a.position[2] - b.position[2],
  );

/** 从一个星系一跳能到的跳点 */
export const systemsInRange = (
  from: MapSystem,
  systems: Iterable<MapSystem>,
  range: number,
): { system: MapSystem; distance: number }[] => {
  const found: { system: MapSystem; distance: number }[] = [];
  for (const system of systems) {
    if (system.id === from.id || !canJumpTo(system)) continue;
    const distance = lightYears(from, system);
    if (distance <= range) found.push({ system, distance });
  }
  return found.sort((a, b) => a.distance - b.distance);
};

/** 跳数优先、总距离其次：一跳记的代价远大于任何距离 */
const HOP_COST = 1_000_000;
/** 跳数一样时，每经过一个不优先的星系记的代价 */
const UNPREFERRED_COST = 1_000;

/** 两点间的跳跃路线（含两端）；走不到返回 undefined。跳数相同时先走 prefer 认可的星系 */
export function findJumpRoute(
  systems: ReadonlyMap<number, MapSystem>,
  from: number,
  to: number,
  range: number,
  avoid?: ReadonlySet<number>,
  prefer?: (id: number) => boolean,
): number[] | undefined {
  const start = systems.get(from);
  const goal = systems.get(to);
  if (!start || !goal) return undefined;
  if (from === to) return [from];
  if (!canJumpTo(goal)) return undefined;
  let open = [...systems.values()].filter(
    (s) => s.id !== from && canJumpTo(s) && (s.id === to || !avoid?.has(s.id)),
  );
  const best = new Map<number, number>([[from, 0]]);
  const previous = new Map<number, number>();
  const settled = new Set<number>();
  const queue = new MinQueue<number>();
  queue.push(0, from);
  while (queue.size) {
    const { value } = queue.pop()!;
    if (settled.has(value)) continue;
    settled.add(value);
    if (value === to) {
      const path = [to];
      while (path[0] !== from) path.unshift(previous.get(path[0]!)!);
      return path;
    }
    const here = systems.get(value)!;
    const cost = best.get(value)!;
    open = open.filter((s) => !settled.has(s.id));
    for (const next of open) {
      const distance = lightYears(here, next);
      if (distance > range) continue;
      const detour = prefer && next.id !== to && !prefer(next.id) ? UNPREFERRED_COST : 0;
      const total = cost + HOP_COST + detour + distance;
      if (total < (best.get(next.id) ?? Infinity)) {
        best.set(next.id, total);
        previous.set(next.id, value);
        queue.push(total, next.id);
      }
    }
  }
  return undefined;
}

export function planJumpRoute(
  systems: ReadonlyMap<number, MapSystem>,
  stops: number[],
  range: number,
  avoid?: ReadonlySet<number>,
  prefer?: (id: number) => boolean,
): { systems: number[]; failed?: [number, number] } {
  const path = stops.slice(0, 1);
  for (let i = 1; i < stops.length; i++) {
    const leg = findJumpRoute(systems, stops[i - 1]!, stops[i]!, range, avoid, prefer);
    if (!leg) return { systems: path, failed: [stops[i - 1]!, stops[i]!] };
    path.push(...leg.slice(1));
  }
  return { systems: path };
}

export interface JumpAlternative {
  system: MapSystem;
  /** 从上一站跳过来、跳去下一站的光年 */
  before: number;
  after: number;
}

/** 能代替中间一站的星系：和前后两站都在跳跃距离内，总距离短的在前 */
export function jumpAlternatives(
  systems: ReadonlyMap<number, MapSystem>,
  previous: number,
  next: number,
  range: number,
  avoid?: ReadonlySet<number>,
): JumpAlternative[] {
  const [a, b] = [systems.get(previous), systems.get(next)];
  if (!a || !b) return [];
  const found: JumpAlternative[] = [];
  for (const system of systems.values()) {
    if (system.id === previous || system.id === next || avoid?.has(system.id) || !canJumpTo(system))
      continue;
    const before = lightYears(a, system);
    if (before > range) continue;
    const after = lightYears(system, b);
    if (after <= range) found.push({ system, before, after });
  }
  return found.sort((x, y) => x.before + x.after - (y.before + y.after));
}
