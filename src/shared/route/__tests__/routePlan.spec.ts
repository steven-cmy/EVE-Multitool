import { describe, expect, it } from 'vitest';
import { buildGateGraph } from '@/core/sde/gateRoute';
import { gateRouteOf, jumpDelivery, jumpDistances, mapRouteLocation, parseRouteOffer } from '../routePlan';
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
// 1(高安) — 2(低安) — 3(低安) — 4(高安)，每个相隔 4 光年
const systems = new Map([system(1, 0, 0.9), system(2, 4, 0.3), system(3, 8, 0.2), system(4, 12, 0.8)].map((s) => [s.id, s]));
const graph = buildGateGraph([[1, 2], [2, 3], [3, 4]]);
const plan = { from: 1, to: 4, via: [], avoid: [], mode: 'shortest' as const };

describe('共用路线', () => {
  it('终点在高安：跳到最近的低安，再走星门；指定落点时用指定的', () => {
    expect(jumpDelivery(systems, graph, plan, 5)).toEqual({ systems: [1, 2, 3], landing: 3, gates: 1 });
    expect(jumpDelivery(systems, graph, plan, 5, 2)).toEqual({ systems: [1, 2], landing: 2, gates: 2 });
    expect(jumpDelivery(systems, graph, plan, 3)).toBeUndefined();
    expect(jumpDistances(systems, [1, 2, 3])).toEqual([4, 4]);
  });
  it('要绕开的星系在星门路线里也绕开', () => {
    expect(gateRouteOf(systems, graph, plan).systems).toEqual([1, 2, 3, 4]);
    expect(gateRouteOf(systems, graph, { ...plan, avoid: [2] }).failed).toEqual([1, 4]);
  });
  it('带去星图的参数能原样读回来', () => {
    const offer = { ...plan, via: [2], avoid: [9], mode: 'avoid' as const, tab: 'jump' as const, ship: 28844 };
    const { query } = mapRouteLocation(offer, { use: 'industry-plan', key: 'in:1:4' });
    expect(parseRouteOffer(query)).toEqual({ ...offer, key: 'in:1:4' });
    expect(parseRouteOffer({ from: '1', to: '4' })).toBeUndefined();
  });
});
