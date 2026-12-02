import { describe, expect, it } from 'vitest';
import {
  compressionUnitsPerRaw,
  computeMining,
  computeOreValue,
  crystalMatchesOre,
  haulTripsPerHour,
  stackedMultiplier,
  stackingFactor,
} from '../engine';

describe('stackingFactor / stackedMultiplier', () => {
  it('第一个效果全额，之后按 e^-((n-1)/2.67)² 递减', () => {
    expect(stackingFactor(0)).toBe(1);
    expect(stackingFactor(1)).toBeCloseTo(0.8691, 3);
    expect(stackingFactor(2)).toBeCloseTo(0.5706, 3);
    expect(stackingFactor(3)).toBeCloseTo(0.2830, 3);
  });

  it('空列表、0 与非有限值不改变结果', () => {
    expect(stackedMultiplier([])).toBe(1);
    expect(stackedMultiplier([0, Number.NaN])).toBe(1);
  });

  it('按绝对值从大到小排序后再惩罚，与输入顺序无关', () => {
    expect(stackedMultiplier([5, 10])).toBeCloseTo(stackedMultiplier([10, 5]), 12);
    expect(stackedMultiplier([10, 5])).toBeCloseTo(1.1 * (1 + 0.05 * stackingFactor(1)), 12);
  });

  it('正、负效果各自分开计算', () => {
    expect(stackedMultiplier([10, -10])).toBeCloseTo(1.1 * 0.9, 12);
    expect(stackedMultiplier([-9, -15])).toBeCloseTo(0.85 * (1 - 0.09 * stackingFactor(1)), 12);
  });
});

describe('computeMining', () => {
  const base = { amount: 120, durationMs: 45000, moduleCount: 1 };

  it('没有任何加成：每小时 = 数量 × 采矿量 × 3600 / 周期', () => {
    const result = computeMining(base);
    expect(result.cycleSeconds).toBe(45);
    expect(result.cycleYield).toBe(120);
    expect(result.m3PerHour).toBeCloseTo(9600, 6);
    expect(computeMining({ ...base, moduleCount: 3 }).m3PerHour).toBeCloseTo(28800, 6);
  });

  it('晶体产量/周期倍数与技能、舰船加成相乘', () => {
    const result = computeMining({
      ...base,
      crystalYield: 1.8,
      crystalDuration: 0.8,
      yieldPercents: [25, 18], // 技能 + 舰船
      durationPercents: [-10],
    });
    expect(result.cycleYield).toBeCloseTo(120 * 1.8 * 1.25 * 1.18, 9);
    expect(result.cycleSeconds).toBeCloseTo(45 * 0.8 * 0.9, 9);
  });

  it('增幅器受堆叠惩罚，技能类加成不受', () => {
    const upgrades = computeMining({ ...base, penalizedYieldPercents: [9, 9, 9] });
    expect(upgrades.cycleYield).toBeCloseTo(120 * 1.09 * (1 + 0.09 * 0.8691) * (1 + 0.09 * 0.5706), 2);
    const skills = computeMining({ ...base, yieldPercents: [9, 9, 9] });
    expect(skills.cycleYield).toBeCloseTo(120 * 1.09 ** 3, 9);
  });

  it('周期缩短让每小时产量上升；额外产量直接叠加', () => {
    const faster = computeMining({ ...base, penalizedDurationPercents: [-15] });
    expect(faster.cycleSeconds).toBeCloseTo(45 * 0.85, 9);
    expect(computeMining({ ...base, extraM3PerHour: 1000 }).m3PerHour).toBeCloseTo(10600, 6);
    expect(computeMining({ ...base, moduleCount: 0, extraM3PerHour: 500 }).m3PerHour).toBe(500);
  });

  it('残渣：每采到 1 单位，矿体消耗 1 + p × m', () => {
    const result = computeMining({ ...base, wasteProbability: 34, wasteMultiplier: 1 });
    expect(result.rockPerCollected).toBeCloseTo(1.34, 9);
    expect(computeMining({ ...base, wasteProbability: 250, wasteMultiplier: 2 }).wasteProbability).toBe(100);
  });

  it('舱容量：装满时间，加上往返卸货后的利用率', () => {
    const noTrip = computeMining({ ...base, holdCapacity: 9600 });
    expect(noTrip.holdFillSeconds).toBeCloseTo(3600, 6);
    expect(noTrip.utilisation).toBe(1);
    const trip = computeMining({ ...base, holdCapacity: 9600, roundTripSeconds: 1200 });
    expect(trip.utilisation).toBeCloseTo(0.75, 9);
    expect(trip.effectiveM3PerHour).toBeCloseTo(7200, 6);
    // 没有舱容量时无法计算往返，按不打折
    expect(computeMining({ ...base, roundTripSeconds: 1200 }).utilisation).toBe(1);
    expect(computeMining({ ...base, moduleCount: 0, holdCapacity: 100 }).holdFillSeconds).toBeUndefined();
  });

  it('周期为 0 或模块数为负时不出现 NaN', () => {
    expect(computeMining({ ...base, durationMs: 0 }).m3PerHour).toBe(0);
    expect(computeMining({ ...base, moduleCount: -2 }).m3PerHour).toBe(0);
  });
});

describe('compressionUnitsPerRaw', () => {
  it('每份个数与产出都相同＝1:1', () => {
    const veldspar = { portionSize: 100, materials: [{ materialTypeID: 34, quantity: 400 }] };
    expect(compressionUnitsPerRaw(veldspar, veldspar)).toBe(1);
  });

  it('压缩矿每份只有 1 个但产出是 100 个的量时，每个原矿对应 0.01 个压缩矿', () => {
    const raw = { portionSize: 100, materials: [{ materialTypeID: 34, quantity: 400 }] };
    const compressed = { portionSize: 1, materials: [{ materialTypeID: 34, quantity: 400 }] };
    expect(compressionUnitsPerRaw(raw, compressed)).toBeCloseTo(0.01, 12);
  });

  it('没有共同材料时返回 undefined', () => {
    expect(
      compressionUnitsPerRaw(
        { portionSize: 1, materials: [{ materialTypeID: 1, quantity: 1 }] },
        { portionSize: 1, materials: [{ materialTypeID: 2, quantity: 1 }] },
      ),
    ).toBeUndefined();
  });
});

describe('computeOreValue', () => {
  const ore = { m3PerHour: 1000, rawVolume: 0.1, rawPrice: 10 };

  it('原矿：每小时个数 = m³ / 体积，收益 = 个数 × 单价', () => {
    const value = computeOreValue(ore);
    expect(value.rawUnitsPerHour).toBeCloseTo(10000, 6);
    expect(value.rawIskPerHour).toBeCloseTo(100000, 6);
    expect(value.compressedIskPerHour).toBeUndefined();
    expect(value.best).toBe('raw');
  });

  it('压缩矿：按压缩比换算个数，运输体积缩小', () => {
    const value = computeOreValue({
      ...ore,
      compressedPerRaw: 1,
      compressedVolume: 0.001,
      compressedPrice: 12,
    });
    expect(value.compressedIskPerHour).toBeCloseTo(120000, 6);
    expect(value.compressedM3PerHour).toBeCloseTo(10, 6);
    expect(value.best).toBe('compressed');
  });

  it('精炼更高时给出 refine 建议；缺价时建议为 unknown 且不参与最优', () => {
    const better = computeOreValue({ ...ore, refinedPerRaw: 15 });
    expect(better.refinedIskPerHour).toBeCloseTo(150000, 6);
    expect(better.best).toBe('refine');
    expect(better.refineAdvice).toBe('refine');

    const worse = computeOreValue({ ...ore, refinedPerRaw: 5 });
    expect(worse.best).toBe('raw');
    expect(worse.refineAdvice).toBe('sell');

    const missing = computeOreValue({ ...ore, refinedPerRaw: 50, refinedMissingPrice: true });
    expect(missing.best).toBe('raw');
    expect(missing.refineAdvice).toBe('unknown');
  });

  it('没有价格或体积为 0 时不出现 NaN', () => {
    const value = computeOreValue({ m3PerHour: 1000, rawVolume: 0, rawPrice: 0 });
    expect(value.rawUnitsPerHour).toBe(0);
    expect(value.best).toBeUndefined();
    expect(value.refineAdvice).toBe('unknown');
  });
});

describe('haulTripsPerHour / crystalMatchesOre', () => {
  it('运输趟数 = 每小时运输体积 / 货舱容量', () => {
    expect(haulTripsPerHour(5000, 10000)).toBeCloseTo(0.5, 9);
    expect(haulTripsPerHour(5000, 0)).toBeUndefined();
    expect(haulTripsPerHour(5000, undefined)).toBeUndefined();
  });

  it('晶体按类型列表（物品或物品组）匹配矿石', () => {
    const list = { typeIDs: new Set([1230]), groupIDs: new Set([450]) };
    expect(crystalMatchesOre(list, { typeID: 1230, groupID: 462 })).toBe(true);
    expect(crystalMatchesOre(list, { typeID: 99, groupID: 450 })).toBe(true);
    expect(crystalMatchesOre(list, { typeID: 99, groupID: 1 })).toBe(false);
    expect(crystalMatchesOre(undefined, { typeID: 1230, groupID: 462 })).toBe(false);
  });
});
