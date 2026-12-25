import { describe, expect, it } from 'vitest';
import { buildGateGraph } from '@/core/sde/gateRoute';
import { buildGateDistance, type GatePositionRow } from '@/core/sde/gatePositions';
import { bestHolds, findFastest, type FastestInput, type FastestStep } from '../fastest';
import { gateSeconds, gateWarps, routeTime, type TimedLeg } from '../gateTime';
import { canJumpTo, lightYears } from '../jump';
import type { JumpTimer } from '../jumpCost';
import { gateKey, NOTHING_TO_AVOID } from '../routeAvoid';
import type { MapSystem } from '../types';

const flight = { align: 30, warp: 1.5, speed: 100 };
const system = (id: number, position: [number, number, number], security = 0): MapSystem => ({
  id,
  name: String(id),
  regionID: 1,
  constellationID: 1,
  factionID: 0,
  security,
  position,
});
const mapOf = (list: MapSystem[]) => new Map(list.map((s) => [s.id, s]));

/** 用公开的计时函数重算一遍结果 */
function replay(input: FastestInput, steps: readonly Pick<FastestStep, 'kind' | 'to' | 'hold'>[]) {
  const legs: TimedLeg[] = [];
  let here = input.stops[0]!;
  let before: number | undefined;
  steps.forEach((step, index) => {
    if (step.kind === 'jump') {
      const ly = lightYears(input.systems.get(here)!, input.systems.get(step.to)!);
      legs.push({ kind: 'jump', lightYears: [ly], holds: [step.hold] });
      before = undefined;
    } else {
      const last = index === steps.length - 1;
      const warps = gateWarps([here, step.to], input.distance, { before, last });
      legs.push({ kind: 'gate', gates: 1, warps, hold: step.hold });
      before = here;
    }
    here = step.to;
  });
  const { multiplier, pass, start } = input;
  const time = routeTime(legs, input.flight, { multiplier, pass, start });
  return { minutes: time.total / 60, fatigue: time.fatigue };
}

/** 穷举不超过 depth 步的所有走法，等待用很细的一档 */
function brute(input: FastestInput, depth: number): number {
  let best = Infinity;
  const goal = input.stops[input.stops.length - 1]!;
  const pass = input.pass / 60;
  const start = input.start ?? { fatigue: 0, cooldown: 0 };
  const walk = (route: { kind: 'gate' | 'jump'; to: number }[], here: number) => {
    if (here === goal && route.length) {
      const gates: number[] = [];
      const distances: number[] = [];
      let walked = 0;
      let at = input.stops[0]!;
      let before: number | undefined;
      route.forEach((step, index) => {
        if (step.kind === 'jump') {
          gates.push(walked);
          walked = 0;
          distances.push(
            input.multiplier * lightYears(input.systems.get(at)!, input.systems.get(step.to)!),
          );
          before = undefined;
        } else {
          const last = index === route.length - 1;
          const warps = gateWarps([at, step.to], input.distance, { before, last });
          walked += gateSeconds(input.flight, 1, warps, input.pass) / 60;
          before = at;
        }
        at = step.to;
      });
      const timing = bestHolds(
        { gates, distances, tail: walked },
        pass,
        start,
        input.maxFatigue,
        0.25,
      );
      if (timing) best = Math.min(best, timing.minutes);
      return;
    }
    if (route.length === depth) return;
    for (const to of input.graph.get(here) ?? []) walk([...route, { kind: 'gate', to }], to);
    for (const other of input.systems.values()) {
      if (other.id === here || !canJumpTo(other)) continue;
      if (lightYears(input.systems.get(here)!, other) > input.range) continue;
      walk([...route, { kind: 'jump', to: other.id }], other.id);
    }
  };
  walk([], input.stops[0]!);
  return best;
}

/** 固定的伪随机数，每次跑的例子一样 */
const random = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
function world(seed: number, count = 5): FastestInput {
  const next = random(seed);
  const systems = mapOf(
    Array.from({ length: count }, (_, i) =>
      system(i + 1, [next() * 14, next() * 6, next() * 2], next() < 0.2 ? 0.9 : 0),
    ),
  );
  const edges: [number, number][] = [];
  for (let i = 2; i <= count; i++) edges.push([i, 1 + Math.floor(next() * (i - 1))]);
  const graph = buildGateGraph(edges);
  const rows: GatePositionRow[] = [];
  for (const [a, list] of graph) {
    for (const b of list) rows.push([a, b, next() * 600, next() * 600, 0]);
  }
  return {
    systems,
    graph,
    distance: buildGateDistance(rows),
    stops: [1, count],
    avoid: NOTHING_TO_AVOID,
    mode: 'shortest',
    range: 7,
    multiplier: [1, 0.25, 0.1][seed % 3]!,
    pass: 5,
    flight,
  };
}

describe('每一跳前等多久', () => {
  it('和逐档穷举一样', () => {
    const start: JumpTimer = { fatigue: 30, cooldown: 2 };
    const distances = [5, 4, 6];
    const gates = [0, 3, 0];
    const naive = (limit: number) => {
      let best = Infinity;
      const legs = (holds: number[]): TimedLeg[] =>
        distances.map((ly, i) => ({ kind: 'jump', lightYears: [ly], holds: [holds[i]!] }));
      for (let a = 0; a <= 30; a += 2)
        for (let b = 0; b <= 60; b += 2)
          for (let c = 0; c <= 300; c += 2) {
            const [first, second, third] = legs([a, b, c]);
            // 3 分钟的过门：冷却和疲劳同时在走
            const walk: TimedLeg = { kind: 'gate', gates: 1, warps: [] };
            const time = routeTime([first!, walk, second!, third!], flight, { pass: 180, start });
            if (time.fatigue <= limit) best = Math.min(best, time.total / 60);
          }
      return best;
    };
    for (const limit of [300, 100, 70]) {
      const found = bestHolds({ gates, distances, tail: 0 }, 3, start, limit, 2);
      expect(found!.minutes).toBeLessThanOrEqual(naive(limit) + 1e-6);
      expect(found!.minutes).toBeGreaterThan(naive(limit) - 4);
      expect(found!.fatigue).toBeLessThanOrEqual(limit + 1e-6);
    }
    // 最后一跳 6 光年，疲劳至少 70
    expect(bestHolds({ gates, distances, tail: 0 }, 3, start, 69)).toBeUndefined();
  });
  it('多等一会，后面的冷却更短', () => {
    // 疲劳 200 时跳，冷却 20 分钟；等到 100 再跳就只要 10 分钟，总时间一样，但疲劳低得多
    const start = { fatigue: 200, cooldown: 0 };
    const now = bestHolds({ gates: [0, 0], distances: [1, 1], tail: 0 }, 0, start, 300)!;
    const calm = bestHolds({ gates: [0, 0], distances: [1, 1], tail: 0 }, 0, start, 100)!;
    expect(now.minutes).toBeLessThan(calm.minutes);
    expect(calm.holds.some((wait) => wait > 0)).toBe(true);
    expect(calm.fatigue).toBeLessThanOrEqual(100);
  });
});

describe('自动找最快的路线', () => {
  it('和小地图上的穷举差不到 2%，重算的时间和疲劳对得上', () => {
    const rows = Array.from({ length: 12 }, (_, i) => i + 1).flatMap((seed) => {
      const start = seed % 4 === 0 ? { fatigue: 120, cooldown: 8 } : undefined;
      return [undefined, 60].map((maxFatigue) => {
        const input = { ...world(seed), start, maxFatigue };
        const found = findFastest(input);
        return { best: brute(input, 3), found, limit: maxFatigue ?? Infinity, input };
      });
    });
    const solved = rows.flatMap(({ found, input, ...row }) =>
      'failed' in found ? [] : [{ ...row, found, again: replay(input, found.steps) }],
    );
    expect(solved.length).toBeGreaterThan(12);
    // 找不到的，穷举也找不到
    expect(rows.filter((row) => 'failed' in row.found).every((row) => row.best === Infinity)).toBe(
      true,
    );
    for (const { best, found, again, limit } of solved) {
      expect(found.minutes / best).toBeLessThan(1.02);
      // 等待取整到秒
      expect(Math.abs(again.minutes - found.minutes)).toBeLessThan(0.1);
      expect(again.fatigue).toBeLessThanOrEqual(limit + 1e-6);
    }
  }, 30_000);

  // 1 — 2 — 3 过门；1 到 3 也能直接跳
  const systems = mapOf([
    system(1, [0, 0, 0]),
    system(2, [50, 0, 0]),
    system(3, [5, 0, 0]),
    system(4, [100, 0, 0]),
  ]);
  const graph = buildGateGraph([
    [1, 2],
    [2, 3],
  ]);
  const base: FastestInput = {
    systems,
    graph,
    stops: [1, 3],
    avoid: NOTHING_TO_AVOID,
    mode: 'shortest',
    range: 7,
    multiplier: 1,
    pass: 5,
    flight,
  };
  const kinds = (patch: Partial<FastestInput>) => {
    const found = findFastest({ ...base, ...patch });
    return 'failed' in found ? found : found.steps.map((step) => `${step.kind} ${step.to}`);
  };
  it('不限疲劳就直接跳；限制低了改过门；没有跳跃引擎也只过门', () => {
    expect(kinds({})).toEqual(['jump 3']);
    expect(kinds({ maxFatigue: 59 })).toEqual(['gate 2', 'gate 3']);
    expect(kinds({ range: 0 })).toEqual(['gate 2', 'gate 3']);
  });
  it('做不到时给出最低能到多少；根本走不到时不给', () => {
    const noGate = { systems: new Set([2]), gates: new Set<string>() };
    expect(kinds({ maxFatigue: 59, avoid: noGate })).toEqual({ failed: true, minFatigue: 60 });
    expect(kinds({ stops: [1, 4] })).toMatchObject({ failed: true, minFatigue: undefined });
  });
  it('避开星系、星门，过不了的星门，途经点，中途只能在哪里落地', () => {
    const gates = { systems: new Set<number>(), gates: new Set([gateKey(3, 2)]) };
    expect(kinds({ range: 0, avoid: gates })).toMatchObject({ failed: true });
    expect(kinds({ range: 0, limits: { noHighsec: true, capitalSize: true } })).toHaveLength(2);
    expect(kinds({ range: 0, mode: 'highsec' })).toMatchObject({ failed: true });
    expect(kinds({ range: 0, mode: 'avoid' })).toHaveLength(2);
    expect(kinds({ range: 0, stops: [1, 2, 3] })).toEqual(['gate 2', 'gate 3']);
    const far = mapOf([
      system(1, [0, 0, 0]),
      system(2, [5, 0, 0]),
      system(3, [10, 0, 0]),
      system(5, [5, 2, 0]),
    ]);
    const only = kinds({ systems: far, graph: new Map(), landings: new Set([5]) });
    expect(only).toEqual(['jump 5', 'jump 3']);
  });
});
