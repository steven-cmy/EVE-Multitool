import { describe, expect, it } from 'vitest';
import {
  classifyInventionSkills,
  computeInvention,
  inventionProbability,
  type Decryptor,
} from '../invention';

const decryptor: Decryptor = {
  typeID: 34201,
  probabilityMultiplier: 1.2,
  meModifier: 2,
  teModifier: 10,
  runsModifier: 4,
};

describe('inventionProbability（I4）', () => {
  it('技能 0：等于基础概率', () => {
    expect(inventionProbability(0.3, { encryption: 0, science1: 0, science2: 0 })).toBeCloseTo(0.3);
  });

  it('加密 5 + 两个科学 5：0.3 × 1.4583', () => {
    expect(inventionProbability(0.3, { encryption: 5, science1: 5, science2: 5 })).toBeCloseTo(
      0.3 * (1 + 5 / 40 + 10 / 30),
    );
  });

  it('解码器概率系数参与乘法', () => {
    expect(
      inventionProbability(0.3, { encryption: 0, science1: 0, science2: 0 }, decryptor),
    ).toBeCloseTo(0.36);
  });

  it('概率封顶 100%', () => {
    expect(
      inventionProbability(
        0.9,
        { encryption: 5, science1: 5, science2: 5 },
        { ...decryptor, probabilityMultiplier: 1.5 },
      ),
    ).toBe(1);
  });
});

describe('computeInvention', () => {
  const base = {
    baseProbability: 0.3,
    baseRuns: 1,
    skills: { encryption: 0, science1: 0, science2: 0 },
    eiv: 1_000_000_000,
    costIndex: 0.1,
    costBonus: 1,
    facilityTax: 0.0025,
    sccSurcharge: 0.04,
    alphaTax: 0.0025,
    alpha: false,
  };

  it('无解码器：ME2 / TE4 / runs = 产物数量', () => {
    const result = computeInvention(base);
    expect(result.me).toBe(2);
    expect(result.te).toBe(4);
    expect(result.runs).toBe(1);
  });

  it('有解码器：ME/TE/流程数按修正值', () => {
    const result = computeInvention({ ...base, decryptor });
    expect(result.me).toBe(4);
    expect(result.te).toBe(14);
    expect(result.runs).toBe(5);
  });

  it('发明任务费 = EIV×0.02 ×（成本指数 + 设施税 + SCC）', () => {
    const result = computeInvention(base);
    const expected = 1_000_000_000 * 0.02 * (0.1 + 0.0025 + 0.04);
    expect(result.attemptCost).toBeCloseTo(expected);
  });

  it('期望成本 = 单次成本 ÷ 概率', () => {
    const result = computeInvention({ ...base, decryptor });
    expect(result.expectedCostPerBpc).toBeCloseTo(result.attemptCost / result.probability);
  });

  it('概率为 0 时期望成本为无穷大', () => {
    const result = computeInvention({ ...base, baseProbability: 0 });
    expect(result.expectedCostPerBpc).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('classifyInventionSkills', () => {
  it('按名字里的 Encryption 区分加密技能与两个科学技能', () => {
    const names = new Map<number, string>([
      [1, 'Gallente Encryption Methods'],
      [2, 'Mechanical Engineering'],
      [3, 'Electronics Engineering'],
    ]);
    const result = classifyInventionSkills([1, 2, 3], (id) => names.get(id) ?? '');
    expect(result.encryption).toBe(1);
    expect(result.sciences).toEqual([2, 3]);
  });
});
