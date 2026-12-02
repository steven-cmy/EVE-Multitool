import { describe, expect, it } from 'vitest';
import {
  applyPercents,
  canUseModule,
  cloudCollectedUnits,
  cloudHarvestSeconds,
  computeHarvest,
  moduleLimit,
  type HarvestModule,
} from '../engine';

// 数值取自 SDE（2026-12 release）
const scoop1: HarvestModule = {
  typeID: 25266,
  kind: 'scoop',
  amount: 10,
  durationMs: 30000,
  wasteMultiplier: 0,
  wasteProbability: 0,
  requiredLevel: 1,
};
const scoop2: HarvestModule = {
  typeID: 25812,
  kind: 'scoop',
  amount: 20,
  durationMs: 40000,
  wasteMultiplier: 1,
  wasteProbability: 34,
  requiredLevel: 5,
};
const harvester2: HarvestModule = {
  typeID: 60314,
  kind: 'harvester',
  amount: 100,
  durationMs: 80000,
  wasteMultiplier: 1,
  wasteProbability: 34,
  requiredLevel: 5,
};

describe('applyPercents', () => {
  it('依次相乘，没有加成时不变', () => {
    expect(applyPercents(100, undefined)).toBe(100);
    expect(applyPercents(100, [])).toBe(100);
    expect(applyPercents(100, [-25, -30])).toBeCloseTo(100 * 0.75 * 0.7, 10);
    expect(applyPercents(10, [100])).toBe(20);
  });
});

describe('moduleLimit / canUseModule', () => {
  it('每级技能一个模块，再受槽位限制', () => {
    expect(moduleLimit(2, 2)).toBe(2);
    expect(moduleLimit(5, 2)).toBe(2);
    expect(moduleLimit(1, 3)).toBe(1);
    expect(moduleLimit(5, undefined)).toBe(5);
    expect(moduleLimit(0, 3)).toBe(0);
    expect(moduleLimit(9, undefined)).toBe(5);
  });
  it('T2 模块需要技能 V', () => {
    expect(canUseModule(scoop2, 4)).toBe(false);
    expect(canUseModule(scoop2, 5)).toBe(true);
    expect(canUseModule(scoop1, 1)).toBe(true);
  });
});

describe('computeHarvest', () => {
  it('Venture：2 个 Scoop I，Mining Frigate V（周期 -25%）+ 角色加成 +100% 采集量', () => {
    const result = computeHarvest({
      module: scoop1,
      moduleCount: 2,
      yieldPercents: [100],
      durationPercents: [-25],
      unitVolume: 10,
      unitPrice: 1000,
      holdCapacity: 5000,
    });
    expect(result.cycleSeconds).toBeCloseTo(22.5, 10);
    expect(result.cycleYield).toBe(20);
    expect(result.m3PerHour).toBeCloseTo((2 * 20 * 3600) / 22.5, 6); // 6400
    expect(result.unitsPerHour).toBeCloseTo(640, 6);
    expect(result.iskPerHour).toBeCloseTo(640000, 4);
    expect(result.cloudEfficiency).toBe(1); // Scoop I 没有残渣
    expect(result.holdFillSeconds).toBeCloseTo((5000 / 6400) * 3600, 6);
    expect(result.holdUnits).toBe(500);
    expect(result.holdValue).toBe(500000);
  });

  it('Hulk：2 个 Harvester II，Mining Barge V、Exhumers V（各 -15%）与角色加成 -30%', () => {
    const result = computeHarvest({
      module: harvester2,
      moduleCount: 2,
      durationPercents: [-15, -15, -30],
      unitVolume: 10,
    });
    expect(result.cycleSeconds).toBeCloseTo(80 * 0.85 * 0.85 * 0.7, 10);
    expect(result.m3PerHour).toBeCloseTo((2 * 100 * 3600) / (80 * 0.85 * 0.85 * 0.7), 6);
  });

  it('植入体与爆发的周期加成同样相乘', () => {
    const base = computeHarvest({ module: scoop1, moduleCount: 1, unitVolume: 1 });
    const boosted = computeHarvest({
      module: scoop1,
      moduleCount: 1,
      durationPercents: [-5, -15],
      unitVolume: 1,
    });
    expect(boosted.m3PerHour / base.m3PerHour).toBeCloseTo(1 / (0.95 * 0.85), 10);
  });

  it('残渣不改变每小时采集量，只让云消耗得更快', () => {
    const result = computeHarvest({ module: scoop2, moduleCount: 1, unitVolume: 10 });
    expect(result.wasteProbability).toBe(34);
    expect(result.cloudUnitsPerCollected).toBeCloseTo(1.34, 10);
    expect(result.cloudEfficiency).toBeCloseTo(1 / 1.34, 10);
    expect(result.m3PerHour).toBeCloseTo((20 * 3600) / 40, 6);
    expect(result.cloudUnitsConsumedPerHour).toBeCloseTo(result.unitsPerHour * 1.34, 10);
  });

  it('Mining Laser Efficiency 爆发降低残渣概率（相对值）', () => {
    const result = computeHarvest({
      module: scoop2,
      moduleCount: 1,
      unitVolume: 10,
      wasteProbabilityPercents: [-15],
    });
    expect(result.wasteProbability).toBeCloseTo(34 * 0.85, 10);
  });

  it('残渣概率限制在 0–100，模块数向下取整且不为负', () => {
    expect(
      computeHarvest({ module: scoop2, moduleCount: 1, unitVolume: 1, wasteProbabilityPercents: [500] })
        .wasteProbability,
    ).toBe(100);
    expect(computeHarvest({ module: scoop1, moduleCount: -3, unitVolume: 1 }).m3PerHour).toBe(0);
    const two = computeHarvest({ module: scoop1, moduleCount: 2.9, unitVolume: 1 });
    const exactTwo = computeHarvest({ module: scoop1, moduleCount: 2, unitVolume: 1 });
    expect(two.m3PerHour).toBe(exactTwo.m3PerHour);
  });

  it('没有体积、舱容量或价格时不产生 NaN', () => {
    const result = computeHarvest({ module: scoop1, moduleCount: 1, unitVolume: 0 });
    expect(result.unitsPerHour).toBe(0);
    expect(result.iskPerHour).toBe(0);
    expect(result.holdFillSeconds).toBeUndefined();
    const noZero = computeHarvest({ module: scoop1, moduleCount: 0, unitVolume: 1, holdCapacity: 100 });
    expect(noZero.holdFillSeconds).toBeUndefined();
  });
});

describe('cloud helpers', () => {
  it('采完一团云的时间与能装走的量', () => {
    const result = computeHarvest({ module: scoop2, moduleCount: 1, unitVolume: 10 });
    // 每小时消耗 = 单位/小时(180/10 = 18 → ×... ) 先算：m3/h 1800 → 180 单位/小时 → 消耗 241.2 单位/小时
    expect(cloudHarvestSeconds(2000, result)).toBeCloseTo((2000 / (180 * 1.34)) * 3600, 4);
    expect(cloudCollectedUnits(2000, result)).toBeCloseTo(2000 / 1.34, 6);
    expect(cloudHarvestSeconds(0, result)).toBeUndefined();
  });
});
