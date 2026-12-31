import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ALPHA_TAX,
  EXORDIUM_REGION_ID,
  EXORDIUM_TAX,
  SCC_SURCHARGE,
  exordiumTaxOf,
  sccSurchargeOf,
} from '../constants';
import { jobCost, jobTimeSeconds, requiredSkillTimeFactor } from '../manufacturing';

const everef = JSON.parse(
  readFileSync(
    join(process.cwd(), 'src/modules/industry/domain/__tests__/fixtures/manufacturing-hand/everef-industry-cost.json'),
    'utf8',
  ),
) as {
  time: { name: string; baseTimeSeconds: number; te: number; skills: number[]; expectedSeconds: number }[];
  invention: { name: string; productEiv: number; inventionBase: number; scc: number }[];
};

describe('蓝图要求的技能缩短制造时间', () => {
  it.each(everef.time)('$name：和 EVE Ref 一致', ({ baseTimeSeconds, te, skills, expectedSeconds }) => {
    const seconds = jobTimeSeconds({
      baseTimeSeconds,
      baseMaterials: [],
      runs: 1,
      me: 0,
      te,
      materialBonus: 1,
      costBonus: 1,
      timeBonus: 1,
      facilityTax: 0,
      sccSurcharge: SCC_SURCHARGE,
      alphaTax: ALPHA_TAX,
      alpha: false,
      costIndex: 0,
      adjustedPrices: new Map(),
      skills: {
        industry: 5,
        advancedIndustry: 5,
        industryPerLevel: -4,
        advancedIndustryPerLevel: -3,
        requiredFactor: requiredSkillTimeFactor(skills.map((typeID) => ({ typeID })), () => 5),
      },
    });
    expect(Math.abs(seconds - expectedSeconds)).toBeLessThanOrEqual(1);
  });

  it('没有这个属性的技能不影响，Mutagenic Stabilization 每级 2%', () => {
    expect(requiredSkillTimeFactor(undefined, () => 5)).toBe(1);
    expect(requiredSkillTimeFactor([{ typeID: 3380 }], () => 5)).toBe(1);
    expect(requiredSkillTimeFactor([{ typeID: 81896 }], () => 5)).toBeCloseTo(0.9, 10);
    expect(requiredSkillTimeFactor([{ typeID: 11452 }], () => 0)).toBe(1);
  });
});

describe('发明任务费的基数', () => {
  it.each(everef.invention)('$name：产物 EIV × 2%', ({ productEiv, inventionBase, scc }) => {
    expect(inventionBase / (productEiv * 0.02)).toBeCloseTo(1, 5);
    expect(scc / (inventionBase * SCC_SURCHARGE)).toBeCloseTo(1, 5);
  });
});

describe('Exordium 工业税和研究的 SCC 附加费', () => {
  it('Manifest V 的实测：EIV 386,830 收 19,342', () => {
    const tax = exordiumTaxOf('manufacturing', EXORDIUM_REGION_ID);
    const cost = jobCost(386_830, 0.02337, 1, 0.0025, SCC_SURCHARGE, ALPHA_TAX, true, 1, tax);
    expect(cost.exordiumTax).toBeCloseTo(19_341.5, 6);
    expect(Math.abs(cost.total - 45_789)).toBeLessThan(5);
  });

  it('只有制造、研究、发明收，拷贝和反应不收；别的星域和没读到星系时不收', () => {
    const of = (activity: string) => exordiumTaxOf(activity, EXORDIUM_REGION_ID);
    expect(
      ['manufacturing', 'researching_material_efficiency', 'researching_time_efficiency', 'invention'].map(of),
    ).toEqual(Array(4).fill(EXORDIUM_TAX));
    expect(['copying', 'reaction'].map(of)).toEqual([0, 0]);
    expect(exordiumTaxOf('manufacturing', 10000002)).toBe(0);
    expect(exordiumTaxOf('manufacturing', undefined)).toBe(0);
  });

  it('ME / TE 研究的 SCC 是 2%，其余 4%', () => {
    expect(sccSurchargeOf('researching_material_efficiency')).toBe(0.02);
    expect(sccSurchargeOf('researching_time_efficiency')).toBe(0.02);
    expect(sccSurchargeOf('copying')).toBe(0.04);
  });
});
