import { describe, expect, it } from 'vitest';
import {
  canJumpTo,
  findJumpRoute,
  jumpAlternatives,
  jumpRange,
  planJumpRoute,
  systemsInRange,
} from '../jump';
import type { MapSystem } from '../types';

const system = (id: number, x: number, security = -0.5, regionID = 1): MapSystem => ({
  id,
  name: `S${id}`,
  regionID,
  constellationID: 1,
  security,
  factionID: 0,
  position: [x, 0, 0],
});

const all = [
  system(30000001, 0),
  { ...system(30000002, 4), position: [4, 1, 0] as [number, number, number] },
  system(30000003, 8),
  system(30000004, 6, 0.9), // 高安：不能作跳点
  system(30000005, 12),
  system(30000006, 100),
];
const systems = new Map(all.map((s) => [s.id, s]));
const [a, b, c, , e, far] = all.map((s) => s.id) as number[];

describe('jumpRange', () => {
  it('每级技能加百分比，等级限制在 0–5', () => {
    expect(jumpRange(3.5, 0, 20)).toBeCloseTo(3.5);
    expect(jumpRange(3.5, 5, 20)).toBeCloseTo(7);
    expect(jumpRange(3.5, 9, 20)).toBeCloseTo(7);
  });
});

describe('canJumpTo', () => {
  it('高安、Pochven、Zarzakh、虫洞都不能作跳点', () => {
    expect(canJumpTo(system(30000002, 0, 0.4))).toBe(true);
    expect(canJumpTo(system(30000002, 0, 0.45))).toBe(false);
    expect(canJumpTo(system(30000002, 0, -1, 10000070))).toBe(false);
    expect(canJumpTo(system(30100000, 0, -1))).toBe(false);
    expect(canJumpTo(system(31000001, 0, -1))).toBe(false);
  });
});

describe('systemsInRange', () => {
  it('按距离排序，排除自己和不能跳的', () => {
    expect(systemsInRange(all[0]!, all, 8).map((r) => r.system.id)).toEqual([b, c]);
  });
});

describe('findJumpRoute', () => {
  it('跳数最少', () => {
    expect(findJumpRoute(systems, a!, e!, 9)).toEqual([a, c, e]);
  });

  it('避开指定星系', () => {
    expect(findJumpRoute(systems, a!, e!, 9, new Set([c!]))).toEqual([a, b, e]);
  });

  it('超出范围或终点是高安时走不到', () => {
    expect(findJumpRoute(systems, a!, far!, 8)).toBeUndefined();
    expect(findJumpRoute(systems, a!, 30000004, 8)).toBeUndefined();
  });

  it('分段规划并指出走不通的一段', () => {
    expect(planJumpRoute(systems, [a!, c!, far!], 8)).toEqual({
      systems: [a, c],
      failed: [c, far],
    });
  });
});

describe('换一站', () => {
  // a(0) 和 far(12) 之间能停的：b(4)、c(8)；高安的 d 不行
  it('只列和前后两站都够得到的，总距离短的在前', () => {
    const rows = jumpAlternatives(systems, a!, e!, 8.5);
    expect(rows.map((row) => row.system.id)).toEqual([c, b]);
    expect(rows[0]).toMatchObject({ before: 8, after: 4 });
    expect(jumpAlternatives(systems, a!, e!, 8).map((row) => row.system.id)).toEqual([c]);
    expect(
      jumpAlternatives(systems, a!, e!, 8.5, new Set([c!])).map((row) => row.system.id),
    ).toEqual([b]);
  });
  it('跳数一样时先走优先的星系，但不为它多跳一次', () => {
    expect(findJumpRoute(systems, a!, e!, 8.5)).toEqual([a, c, e]);
    expect(findJumpRoute(systems, a!, e!, 8.5, undefined, (id) => id === b)).toEqual([a, b, e]);
    expect(findJumpRoute(systems, a!, e!, 12, undefined, (id) => id === b)).toEqual([a, e]);
  });
});
