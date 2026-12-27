import { describe, expect, it } from 'vitest';
import { buildGateDistance } from '@/core/sde/gatePositions';
import { buildGateGraph } from '@/core/sde/gateRoute';
import { findFastGates } from '../fastGates';
import { gateSeconds, gateWarps } from '../gateTime';
import { planLegs, type MixedPlan } from '../mixedRoute';
import { NOTHING_TO_AVOID } from '../routeAvoid';
import type { RouteOptions } from '../routing';
import type { MapSystem } from '../types';

// 1 — 2 — 5 — 6：在 2 里要跃迁 200 AU；1 — 3 — 4 — 5 多一跳，但每次只跃迁 1 AU
const graph = buildGateGraph([
  [1, 2],
  [2, 5],
  [1, 3],
  [3, 4],
  [4, 5],
  [5, 6],
]);
const distance = buildGateDistance([
  [2, 1, 0, 0, 0],
  [2, 5, 2000, 0, 0],
  [3, 1, 0, 0, 0],
  [3, 4, 10, 0, 0],
  [4, 3, 0, 0, 0],
  [4, 5, 10, 0, 0],
  // 在 5 里：从 4 进来要去 6 很远，从 2 进来很近
  [5, 4, 0, 0, 0],
  [5, 2, 3000, 0, 0],
  [5, 6, 3010, 0, 0],
]);
const flight = { align: 5, warp: 3, speed: 200 };
const timing = { flight, pass: 5, distance };
const security: Record<number, number> = { 1: 0.9, 2: 0.9, 3: 0.2, 4: 0.9, 5: 0.9, 6: 0.9 };
const options: RouteOptions = { mode: 'shortest', securityOf: (id) => security[id]! };

describe('用时最短的过门路线', () => {
  it('跳数多但跃迁近的更快', () => {
    expect(findFastGates(graph, [1, 5], options, timing)).toEqual([[1, 3, 4, 5]]);
  });
  it('从哪座门进来会影响后面，按整条路线算', () => {
    expect(findFastGates(graph, [1, 6], options, timing)).toEqual([[1, 2, 5, 6]]);
    expect(findFastGates(graph, [1, 5, 6], options, timing)).toEqual([
      [1, 2, 5],
      [5, 6],
    ]);
  });
  it('只走高安、避开的星系照样有效', () => {
    expect(findFastGates(graph, [1, 5], { ...options, mode: 'highsec' }, timing)).toEqual([
      [1, 2, 5],
    ]);
    expect(findFastGates(graph, [1, 5], { ...options, mode: 'avoid' }, timing)).toEqual([
      [1, 2, 5],
    ]);
    const avoid = new Set([4]);
    expect(findFastGates(graph, [1, 5], { ...options, avoid }, timing)).toEqual([[1, 2, 5]]);
    expect(
      findFastGates(graph, [1, 5], { ...options, avoid, closed: (a, b) => a + b === 7 }, timing),
    ).toBeUndefined();
  });
  it('没有星门距离时按平均距离，等于跳数最少', () => {
    expect(findFastGates(graph, [1, 5], options, { flight })).toEqual([[1, 2, 5]]);
  });
});

describe('路线里按用时选路', () => {
  const systems = new Map(
    [1, 2, 3, 4, 5, 6].map((id): [number, MapSystem] => [
      id,
      {
        id,
        name: String(id),
        regionID: 1,
        constellationID: 1,
        factionID: 0,
        security: security[id]!,
        position: [id, 0, 0],
      },
    ]),
  );
  const base: MixedPlan = {
    stops: [1, 5, 6],
    kinds: ['gate', 'gate'],
    avoid: NOTHING_TO_AVOID,
    mode: 'shortest',
  };
  const seconds = (path: number[]) =>
    gateSeconds(flight, path.length - 1, gateWarps(path, distance), 5);
  it('连着的过门段一起算，走不通的段不影响别的段', () => {
    expect(planLegs(systems, graph, { ...base, timing }).map((leg) => leg.systems)).toEqual([
      [1, 2, 5],
      [5, 6],
    ]);
    const broken = planLegs(systems, graph, { ...base, stops: [1, 5, 99], timing });
    expect(broken.map((leg) => leg.failed ?? leg.systems)).toEqual([[1, 3, 4, 5], 'path']);
  });
  it('估算用时不比跳数最少的长', () => {
    expect(seconds([1, 3, 4, 5])).toBeLessThan(seconds([1, 2, 5]));
    expect(seconds([1, 2, 5, 6])).toBeLessThan(seconds([1, 3, 4, 5, 6]));
  });
});
