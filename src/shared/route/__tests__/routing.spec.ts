import { describe, expect, it } from 'vitest';
import { buildGateGraph } from '@/core/sde/gateRoute';
import { findRoute, planRoute, type RouteOptions } from '../routing';

// 1 - 2 - 3 是高安直路上夹着低安 2；1 - 4 - 5 - 3 是更长的高安绕路
const links: [number, number][] = [
  [1, 2],
  [2, 3],
  [1, 4],
  [4, 5],
  [5, 3],
];
const graph = new Map<number, number[]>();
for (const [a, b] of links) {
  graph.set(a, [...(graph.get(a) ?? []), b]);
  graph.set(b, [...(graph.get(b) ?? []), a]);
}
graph.set(9, []);
const securityOf = (id: number) => (id === 2 ? 0.3 : 0.9);
const options = (mode: RouteOptions['mode'], avoid?: number[]): RouteOptions => ({
  mode,
  securityOf,
  avoid: new Set(avoid),
});

describe('findRoute', () => {
  it('最短路线不管安等', () => {
    expect(findRoute(graph, 1, 3, options('shortest'))).toEqual([1, 2, 3]);
  });

  it('只走高安时绕开低安', () => {
    expect(findRoute(graph, 1, 3, options('highsec'))).toEqual([1, 4, 5, 3]);
  });

  it('只走高安时终点本身可以是低安', () => {
    expect(findRoute(graph, 1, 2, options('highsec'))).toEqual([1, 2]);
  });

  it('尽量避开低安：绕得开就绕，绕不开仍给路线', () => {
    expect(findRoute(graph, 1, 3, options('avoid'))).toEqual([1, 4, 5, 3]);
    expect(findRoute(graph, 1, 3, options('avoid', [4]))).toEqual([1, 2, 3]);
  });

  it('指定要避开的星系不经过，走不通返回 undefined', () => {
    expect(findRoute(graph, 1, 3, options('shortest', [2]))).toEqual([1, 4, 5, 3]);
    expect(findRoute(graph, 1, 3, options('shortest', [2, 4]))).toBeUndefined();
    expect(findRoute(graph, 1, 9, options('shortest'))).toBeUndefined();
  });
});

describe('planRoute', () => {
  it('依次经过途经点', () => {
    expect(planRoute(graph, [1, 5, 2], options('shortest'))).toEqual({
      systems: [1, 4, 5, 3, 2],
    });
  });

  it('指出走不通的那一段', () => {
    expect(planRoute(graph, [1, 3, 9], options('shortest'))).toEqual({
      systems: [1, 2, 3],
      failed: [3, 9],
    });
  });
});

it('避开低安和零安：零安算两倍，和 ESI 的 Safer 一致', () => {
  // 1 — 2(零安) — 5；1 — 3(低安) — 4(高安) — 5
  const graph = buildGateGraph([
    [1, 2],
    [2, 5],
    [1, 3],
    [3, 4],
    [4, 5],
  ]);
  const security: Record<number, number> = { 1: 0.9, 2: -0.2, 3: 0.3, 4: 0.8, 5: 0.9 };
  expect(findRoute(graph, 1, 5, { mode: 'avoid', securityOf: (id) => security[id]! })).toEqual([
    1, 3, 4, 5,
  ]);
});
