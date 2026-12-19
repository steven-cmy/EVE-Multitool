import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeManufacturing,
  estimatedItemValue,
  jobCost,
  jobTimeSeconds,
  materialQuantity,
  type ManufacturingInput,
  type RigEffect,
} from '../manufacturing';

const noRig: RigEffect | undefined = undefined;

const skills = (
  industry: number,
  advancedIndustry: number,
): ManufacturingInput['skills'] => ({
  industry,
  advancedIndustry,
  industryPerLevel: -4,
  advancedIndustryPerLevel: -3,
});

const baseInput = (): ManufacturingInput => ({
  baseMaterials: [
    { typeID: 34, quantity: 32000 },
    { typeID: 35, quantity: 6000 },
  ],
  runs: 1,
  me: 0,
  te: 0,
  baseTimeSeconds: 12000,
  materialBonus: 1,
  costBonus: 1,
  timeBonus: 1,
  skills: skills(5, 0),
  facilityTax: 0.0025,
  sccSurcharge: 0.04,
  alphaTax: 0.0025,
  alpha: false,
  costIndex: 0.1714,
  adjustedPrices: new Map([
    [34, 4],
    [35, 5],
  ]),
});

describe('materialQuantity', () => {
  it('ME0 等于基础数量 × 流程数', () => {
    expect(materialQuantity(32000, 1, 0, 1, noRig)).toBe(32000);
    expect(materialQuantity(32000, 3, 0, 1, noRig)).toBe(96000);
  });

  it('ME10 减少 10%', () => {
    expect(materialQuantity(32000, 1, 10, 1, noRig)).toBe(28800);
  });

  it('浮点误差不会多算 1（32000 × 0.9 × 0.99 = 28512）', () => {
    expect(materialQuantity(32000, 1, 10, 0.99, noRig)).toBe(28512);
  });

  it('每种材料至少等于流程数（一个流程至少 1 个）', () => {
    expect(materialQuantity(1, 10, 10, 1, noRig)).toBe(10);
  });

  it('改装件按安全等级系数放大（-2% × 2.1 = -4.2%）', () => {
    const rig: RigEffect = { materialPercent: -2, timePercent: 0, securityMultiplier: 2.1 };
    expect(materialQuantity(1000, 1, 0, 1, rig)).toBe(958);
  });
});

describe('jobTimeSeconds', () => {
  it('Industry 5（每级 -4%）把 12000 秒压到 9600 秒', () => {
    expect(jobTimeSeconds(baseInput())).toBe(9600);
  });

  it('Raitaru 时间系数 0.85', () => {
    expect(jobTimeSeconds({ ...baseInput(), timeBonus: 0.85 })).toBe(8160);
  });

  it('TE20 与 Advanced Industry 5 叠加', () => {
    expect(jobTimeSeconds({ ...baseInput(), te: 20, timeBonus: 0.85 })).toBe(6528);
    expect(
      jobTimeSeconds({
        ...baseInput(),
        timeBonus: 0.85,
        skills: skills(5, 5),
      }),
    ).toBe(6936);
  });

  it('技能等级会被夹到 0～5', () => {
    expect(jobTimeSeconds({ ...baseInput(), skills: skills(99, -3) })).toBe(9600);
  });
});

describe('estimatedItemValue', () => {
  it('ME0 材料 × 流程数 × adjusted_price', () => {
    expect(
      estimatedItemValue(
        [
          { typeID: 34, quantity: 32000 },
          { typeID: 35, quantity: 6000 },
        ],
        2,
        new Map([
          [34, 4],
          [35, 5],
        ]),
      ),
    ).toBe(316000);
  });

  it('缺价格时按 0 计算', () => {
    expect(estimatedItemValue([{ typeID: 34, quantity: 10 }], 1, new Map())).toBe(0);
  });
});

describe('jobCost', () => {
  it('EIV 58,251,120 + 指数 0.1714 + 4% SCC + 0.25% 设施税 = 12,459,915', () => {
    const cost = jobCost(58251120, 0.1714, 1, 0.0025, 0.04, 0.0025, false);
    expect(cost.total).toBeCloseTo(12459914.6, 0);
    expect(cost.alphaTax).toBe(0);
  });

  it('Alpha 税只有 alpha 为 true 时才加', () => {
    const base = jobCost(1000000, 0.1, 1, 0.0025, 0.04, 0.0025, false);
    const alpha = jobCost(1000000, 0.1, 1, 0.0025, 0.04, 0.0025, true);
    expect(alpha.total - base.total).toBeCloseTo(2500, 6);
  });

  it('建筑费用系数作用于成本指数部分', () => {
    const npc = jobCost(1000000, 0.1, 1, 0, 0, 0, false);
    const raitaru = jobCost(1000000, 0.1, 0.97, 0, 0, 0, false);
    expect(npc.total).toBeCloseTo(100000, 6);
    expect(raitaru.total).toBeCloseTo(97000, 6);
  });
});

describe('computeManufacturing', () => {
  it('汇总材料、时间、EIV、任务费与材料成本', () => {
    const result = computeManufacturing({
      ...baseInput(),
      me: 10,
      materialPrices: new Map([
        [34, 4],
        [35, 5],
      ]),
    });

    expect(result.materials).toEqual([
      { typeID: 34, quantity: 28800 },
      { typeID: 35, quantity: 5400 },
    ]);
    expect(result.timeSeconds).toBe(9600);
    // EIV 用 ME0 的数量：1 × (32000×4 + 6000×5)
    expect(result.eiv).toBe(158000);
    expect(result.jobCost).toBeCloseTo(158000 * 0.2139, 6);
    expect(result.materialCost).toBeCloseTo(28800 * 4 + 5400 * 5, 6);
  });

  it('没有 materialPrices 时退回 adjustedPrices', () => {
    const result = computeManufacturing(baseInput());
    expect(result.materialCost).toBeCloseTo(32000 * 4 + 6000 * 5, 6);
  });
});

describe('游戏截图夹具 01（可选的合理性检查）', () => {
  const fixture = JSON.parse(
    readFileSync(
      join(
        process.cwd(),
        'src/modules/industry/domain/__tests__/fixtures/industry/01-drekavac-npc-jita.json',
      ),
      'utf8',
    ),
  ) as {
    hardChecks: {
      jobCost: { eivAtFixtureDate: number; costIndexAtFixtureDate: number; computed: number; tolerancePercent: number };
    };
  };

  it('Drekavac 任务费与截图一致（误差 0.1% 内）', () => {
    const checks = fixture.hardChecks.jobCost;
    const computed = jobCost(
      checks.eivAtFixtureDate,
      checks.costIndexAtFixtureDate,
      1,
      0.0025,
      0.04,
      0.0025,
      false,
    ).total;

    const relative = Math.abs(computed - checks.computed) / checks.computed;
    expect(relative).toBeLessThan(checks.tolerancePercent / 100);
  });
});
