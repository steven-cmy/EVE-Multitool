import { describe, expect, it } from 'vitest';
import { buildGateDistance } from '@/core/sde/gatePositions';
import { buildGateGraph } from '@/core/sde/gateRoute';
import { AVERAGE_WARP_AU, gateSeconds, gateWarps, routeTime } from '../gateTime';
import { ZARZAKH } from '../jump';
import { keepKinds, kindsText, parseKinds } from '../legKinds';
import { legKey, parsePicks, picksText, planLegs, type MixedPlan } from '../mixedRoute';
import { gateKey, NOTHING_TO_AVOID } from '../routeAvoid';
import type { MapSystem } from '../types';

const system = (id: number, x: number, security: number): MapSystem => ({
  id,
  name: String(id),
  regionID: 1,
  constellationID: 1,
  factionID: 0,
  security,
  position: [x, 0, 0],
});
// 1(低安) — 2(低安) — 3(低安) — 4(高安) — 5(低安)，每个相隔 4 光年；1 — 6(扎尔扎克) — 3
const systems = new Map(
  [
    system(1, 0, 0.3),
    system(2, 4, 0.3),
    system(3, 8, 0.2),
    system(4, 12, 0.8),
    system(5, 16, 0.1),
    system(ZARZAKH, 100, 0),
  ].map((s) => [s.id, s]),
);
const graph = buildGateGraph([
  [1, 2],
  [2, 3],
  [3, 4],
  [4, 5],
  [5, ZARZAKH],
]);
const base: MixedPlan = {
  stops: [1, 3, 5],
  kinds: ['gate', 'jump'],
  avoid: NOTHING_TO_AVOID,
  mode: 'shortest',
  range: 8,
};
const capital = { noHighsec: true, capitalSize: true };
const plan = (patch: Partial<MixedPlan>) =>
  planLegs(systems, graph, { ...base, ...patch }).map((leg) => leg.failed ?? leg.systems);

describe('过门和跳跃混着走', () => {
  it('每一段按自己的走法算', () => {
    expect(plan({})).toEqual([
      [1, 2, 3],
      [3, 5],
    ]);
    expect(plan({ kinds: ['jump', 'gate'] })).toEqual([
      [1, 3],
      [3, 4, 5],
    ]);
  });
  it('走不通的段说明原因，不影响别的段', () => {
    expect(plan({ range: undefined })).toEqual([[1, 2, 3], 'ship']);
    expect(plan({ stops: [1, 4, 5], kinds: ['jump', 'jump'] })).toEqual(['landing', [4, 5]]);
    expect(plan({ range: 3 })).toEqual([[1, 2, 3], 'path']);
    // 旗舰过不了高安，也进不了扎尔扎克
    expect(plan({ kinds: ['gate', 'gate'], limits: capital })).toEqual([[1, 2, 3], 'path']);
    expect(plan({ stops: [3, 4], kinds: ['gate'], limits: capital })).toEqual(['entry']);
    expect(plan({ stops: [5, ZARZAKH], kinds: ['gate'], limits: capital })).toEqual(['entry']);
    expect(plan({ stops: [5, ZARZAKH], kinds: ['gate'] })).toEqual([[5, ZARZAKH]]);
  });
  it('要避开的星系过门和跳跃都不经过；要避开的星门只管过门，两个方向都不走', () => {
    const systemsAvoid = { systems: new Set([2]), gates: new Set<string>() };
    expect(plan({ avoid: systemsAvoid })).toEqual(['path', [3, 5]]);
    expect(plan({ kinds: ['jump', 'jump'], range: 4, avoid: systemsAvoid })[0]).toBe('path');
    for (const key of [gateKey(1, 2), gateKey(2, 1)]) {
      const avoid = { systems: new Set<number>(), gates: new Set([key]) };
      expect(plan({ avoid })).toEqual(['path', [3, 5]]);
      expect(plan({ kinds: ['jump', 'jump'], range: 4, avoid })[0]).toEqual([1, 2, 3]);
    }
  });
});

describe('地址栏', () => {
  it('走法跟着星系走；新加的点和后面那段一样；换终点沿用最后一段', () => {
    expect(keepKinds([1, 2, 3], ['gate', 'jump'], [1, 2, 9, 3])).toEqual(['gate', 'jump', 'jump']);
    expect(keepKinds([1, 2, 3], ['gate', 'jump'], [1, 2, 7])).toEqual(['gate', 'jump']);
    expect(keepKinds([1, 2, 3], ['gate', 'jump'], [1, 3])).toEqual(['jump']);
    expect(kindsText(['gate', 'gate'])).toBe('');
    expect(parseKinds(kindsText(['gate', 'jump']), 2, 'gate')).toEqual(['gate', 'jump']);
    // 旧链接没有 legs
    expect(parseKinds('', 2, 'jump')).toEqual(['jump', 'jump']);
  });
  it('自己挑的站原样读回来', () => {
    const picks = new Map([[legKey(1, 3), [2]]]);
    const legs = planLegs(systems, graph, { ...base, kinds: ['jump', 'jump'], picks });
    expect(legs[0]).toMatchObject({ systems: [1, 2, 3], picked: true });
    expect(picksText(legs)).toBe('2,3');
    expect(parsePicks([2, 3], [1, 3, 5])).toEqual(picks);
    expect(picksText(planLegs(systems, graph, base))).toBe('');
  });
});

it('定好的过门路线照走；有一道门不能走时改用自动路线', () => {
  const ring = buildGateGraph([
    [1, 2],
    [2, 3],
    [1, 5],
    [5, 4],
    [4, 3],
  ]);
  const picks = new Map([[legKey(1, 3), [5, 4]]]);
  const go = (patch: Partial<MixedPlan>) =>
    planLegs(systems, ring, { ...base, stops: [1, 3], kinds: ['gate'], picks, ...patch })[0];
  expect(go({})).toMatchObject({ systems: [1, 5, 4, 3], picked: true });
  expect(picksText([go({})!])).toBe('5,4');
  expect(go({ limits: capital })!.systems).toEqual([1, 2, 3]);
  const gates = new Set([gateKey(4, 5)]);
  expect(go({ avoid: { systems: new Set(), gates } })!.systems).toEqual([1, 2, 3]);
});

describe('用时', () => {
  const flight = { align: 10, warp: 3, speed: 200 };
  it('途中按两座星门的真实距离，头尾和查不到的按平均', () => {
    const distance = buildGateDistance([
      [2, 1, 0, 0, 0],
      [2, 3, 30, 40, 0],
    ]);
    expect(gateWarps([1, 2, 3], distance)).toEqual([AVERAGE_WARP_AU, 5, AVERAGE_WARP_AU]);
    expect(gateWarps([2, 3], distance, { before: 1, last: false })).toEqual([5]);
    expect(gateWarps([1, 2, 1], undefined, { last: false })).toEqual([AVERAGE_WARP_AU, 0]);
    expect(gateWarps([1], distance)).toEqual([]);
  });
  it('总时间 = 过门 + 跳跃 + 还要等的冷却；过门期间冷却照常走', () => {
    const warps = [AVERAGE_WARP_AU];
    const gate = gateSeconds(flight, 1, warps, 5);
    const jump = { kind: 'jump' as const, lightYears: [5] };
    const time = routeTime([jump, { kind: 'gate', gates: 1, warps }, jump], flight, { pass: 5 });
    expect(gate).toBeLessThan(360);
    expect(time.wait).toBeCloseTo(360 - gate, 6);
    expect(time.total).toBeCloseTo(10 + 360, 6);
    expect(time.legs.map((leg) => leg.travel)).toEqual([5, gate, 5]);
    // 最后过门时疲劳也在消退
    const last = routeTime([jump, { kind: 'gate', gates: 1, warps }], flight);
    expect(last.fatigue).toBeCloseTo(60 - gate / 60, 6);
    expect(last.wait).toBe(0);
  });
  it('没有船的数据时过门时间算不出，不按 0 算', () => {
    expect(routeTime([{ kind: 'gate', gates: 1, warps: [1] }], undefined).total).toBeNaN();
  });
});
