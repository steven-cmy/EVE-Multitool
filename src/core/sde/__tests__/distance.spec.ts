import { describe, expect, it } from 'vitest';
import {
  METERS_PER_LIGHT_YEAR,
  buildPositionMap,
  distanceLy,
  metersToUnits,
} from '../distance';

describe('metersToUnits', () => {
  it('1 光年 = 1000 个单位', () => {
    expect(METERS_PER_LIGHT_YEAR).toBe(9.4607304725808e15);
    expect(metersToUnits(METERS_PER_LIGHT_YEAR)).toBe(1000);
    expect(metersToUnits(-2.5 * METERS_PER_LIGHT_YEAR)).toBe(-2500);
    expect(metersToUnits(0)).toBe(0);
  });
});

describe('distanceLy', () => {
  const map = buildPositionMap([
    [1, 0, 0, 0],
    [2, 3000, 4000, 0],
    [3, -1000, 0, 0],
  ]);

  it('直线距离，单位光年', () => {
    expect(distanceLy(map, 1, 2)).toBe(5);
    expect(distanceLy(map, 2, 3)).toBeCloseTo(Math.hypot(4000, 4000) / 1000);
  });

  it('对称', () => {
    expect(distanceLy(map, 1, 2)).toBe(distanceLy(map, 2, 1));
  });

  it('同星系为 0（位置已知时）', () => {
    expect(distanceLy(map, 2, 2)).toBe(0);
  });

  it('位置未知返回 undefined（含同星系但无数据）', () => {
    expect(distanceLy(map, 1, 99)).toBeUndefined();
    expect(distanceLy(map, 99, 1)).toBeUndefined();
    expect(distanceLy(map, 99, 99)).toBeUndefined();
  });
});
