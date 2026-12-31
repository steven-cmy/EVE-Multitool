import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALPHA_TAX, SCC_SURCHARGE } from '../constants';
import {
  computeManufacturing,
  jobCost,
  manufacturingProfit,
  materialQuantity,
  profitPerHour,
  shoppingListText,
  splitRuns,
  MAX_JOB_SECONDS,
  type ManufacturingInput,
} from '../manufacturing';
import {
  MANUFACTURING_RIG_GROUP_IDS,
  combineRigs,
  rigGroupApplies,
  RIG_GROUP_FILTERS,
  TARGET_FILTERS,
  totalCalibration,
  type ManufacturingRigBonus,
  type RigProduct,
} from '../rigs';
import { INDUSTRY_SKILL_IDS, migrateLegacyParams, parseIndustrySetup } from '../setup';

const dir = join(process.cwd(), 'src/modules/industry/domain/__tests__/fixtures/manufacturing-hand');
const load = <T>(name: string): T => JSON.parse(readFileSync(join(dir, name), 'utf8')) as T;

interface RigSde {
  name: string;
  groupID: number;
  '2594': number;
  '2593': number;
  '2595': number;
  '2355': number;
  '2356': number;
  '2357': number;
}
interface RigsFixture {
  structure: { materialFactor: number; costFactor: number; timeFactor: number };
  rigsSde: Record<string, RigSde>;
  product: {
    productCategoryID: number;
    productGroupID: number;
    productMetaGroupID: number;
    baseTimeSeconds: number;
    baseMaterials: Record<string, number>;
  };
  job: { runs: number; me: number; te: number; skills: ManufacturingInput['skills'] };
  cases: {
    name: string;
    rigs: number[];
    security: 'hi' | 'low' | 'null';
    rigMaterialFactor: number;
    rigTimeFactor: number;
    expected: { materials: Record<string, number>; timeSeconds: number };
  }[];
  cost: {
    adjustedPrices: Record<string, number>;
    eiv: number;
    costIndex: number;
    facilityTaxPercent: number;
    expected: { costIndexPart: number; facilityTax: number; scc: number; total: number };
  };
}

const rigs = load<RigsFixture>('rigs-hammerhead-ii-raitaru.json');
const bonusOf = (id: string): ManufacturingRigBonus => {
  const sde = rigs.rigsSde[id]!;
  return {
    typeID: Number(id),
    groupID: sde.groupID,
    materialPercent: sde['2594'],
    timePercent: sde['2593'],
    costPercent: sde['2595'],
    hiSec: sde['2355'],
    lowSec: sde['2356'],
    nullSec: sde['2357'],
  };
};
const product: RigProduct = {
  categoryID: rigs.product.productCategoryID,
  groupID: rigs.product.productGroupID,
};
const baseMaterials = Object.entries(rigs.product.baseMaterials).map(([typeID, quantity]) => ({ typeID: Number(typeID), quantity }));
const prices = new Map(Object.entries(rigs.cost.adjustedPrices).map(([id, price]) => [Number(id), price]));

const input = (over: Partial<ManufacturingInput>): ManufacturingInput => ({
  baseMaterials,
  runs: rigs.job.runs,
  me: rigs.job.me,
  te: rigs.job.te,
  baseTimeSeconds: rigs.product.baseTimeSeconds,
  materialBonus: rigs.structure.materialFactor,
  costBonus: rigs.structure.costFactor,
  timeBonus: rigs.structure.timeFactor,
  skills: rigs.job.skills,
  facilityTax: 0.01,
  sccSurcharge: SCC_SURCHARGE,
  alphaTax: ALPHA_TAX,
  alpha: false,
  costIndex: rigs.cost.costIndex,
  adjustedPrices: prices,
  ...over,
});

describe('改装件手算夹具（rigs-hammerhead-ii-raitaru）', () => {
  it.each(rigs.cases.map((entry) => entry.name))('%s', (name) => {
    const entry = rigs.cases.find((candidate) => candidate.name === name)!;
    const factors = combineRigs(entry.rigs.map((id) => bonusOf(String(id))), product, entry.security);
    expect(factors.material).toBeCloseTo(entry.rigMaterialFactor, 7);
    expect(factors.time).toBeCloseTo(entry.rigTimeFactor, 7);

    const result = computeManufacturing(input({ rigs: factors }));
    expect(Object.fromEntries(result.materials.map((m) => [String(m.typeID), m.quantity]))).toEqual(entry.expected.materials);
    expect(result.timeSeconds).toBe(entry.expected.timeSeconds);
  });

  it('任务费：EIV × (指数 × 建筑费用系数 + 设施税 + SCC)，改装件费用系数 1 时不变', () => {
    const result = computeManufacturing(input({ rigs: { material: 1, time: 1, cost: 1 } }));
    expect(result.eiv).toBe(rigs.cost.eiv);
    expect(result.costBreakdown.costIndexPart).toBeCloseTo(rigs.cost.expected.costIndexPart, 6);
    expect(result.costBreakdown.facilityTax).toBeCloseTo(rigs.cost.expected.facilityTax, 6);
    expect(result.costBreakdown.sccSurcharge).toBeCloseTo(rigs.cost.expected.scc, 6);
    expect(result.jobCost).toBeCloseTo(rigs.cost.expected.total, 6);
  });

  it('改装件费用系数只乘到成本指数部分', () => {
    const plain = jobCost(470000, 0.05, 0.97, 0.01, SCC_SURCHARGE, ALPHA_TAX, false);
    const rigged = jobCost(470000, 0.05, 0.97, 0.01, SCC_SURCHARGE, ALPHA_TAX, false, 0.9);
    expect(rigged.costIndexPart).toBeCloseTo(plain.costIndexPart * 0.9, 6);
    expect(rigged.facilityTax).toBe(plain.facilityTax);
    expect(rigged.sccSurcharge).toBe(plain.sccSurcharge);
  });
});

describe('T2 手算夹具（t2-hammerhead-ii-bpc）', () => {
  interface T2Fixture {
    bpc: { me: number; te: number; runs: number };
    skills: ManufacturingInput['skills'];
    npc: { materials: Record<string, number>; timeSeconds: number };
    split: { wantedRuns: number; secondsPerRun: number; expected: { maxRunsPerJob: number; jobs: number; perJob: number[]; limit: string } };
    perJobRounding: { base: number; me: number; runs: number; oneJob: number; threeJobs: number };
  }
  const t2 = load<T2Fixture>('t2-hammerhead-ii-bpc.json');

  it('BPC ME 2 / TE 4、10 流程、NPC 空间站', () => {
    const result = computeManufacturing(
      input({ me: t2.bpc.me, te: t2.bpc.te, runs: t2.bpc.runs, materialBonus: 1, costBonus: 1, timeBonus: 1, skills: t2.skills }),
    );
    expect(Object.fromEntries(result.materials.map((m) => [String(m.typeID), m.quantity]))).toEqual(t2.npc.materials);
    expect(result.timeSeconds).toBe(t2.npc.timeSeconds);
  });

  it('BPC 只有 10 流程：25 流程拆成 3 个任务', () => {
    const split = splitRuns(t2.split.wantedRuns, t2.bpc.runs, t2.split.secondsPerRun);
    expect(split).toMatchObject(t2.split.expected);
    expect(split.perJob.reduce((a, b) => a + b, 0)).toBe(25);
    expect(split.longestSeconds).toBe(Math.round(9 * t2.split.secondsPerRun));
  });

  it('取整按任务做：3 流程一个任务比 3 个单流程任务少用材料', () => {
    const { base, me, runs, oneJob, threeJobs } = t2.perJobRounding;
    expect(materialQuantity(base, runs, me, 1)).toBe(oneJob);
    expect(materialQuantity(base, 1, me, 1) * runs).toBe(threeJobs);
  });
});

describe('材料取整：多个系数先相乘再取整，不是逐个取整', () => {
  it('ME10 × 零安改装件 0.958：基础 21 × 5 流程合并后 91，逐步取整会多算到 92', () => {
    // 合并：21 × 5 × 0.9 × 0.958 = 90.531 → 90.53 → 91
    expect(materialQuantity(21, 5, 10, 1, undefined, 0.958)).toBe(91);
    // 逐步取整（游戏不是这样做的）：ceil(94.5) = 95，再 95 × 0.958 = 91.01 → 92
    expect(Math.ceil(Math.ceil(21 * 5 * 0.9) * 0.958)).toBe(92);
  });

  it('Raitaru 0.99 × ME10：8 × 20 → 143（夹具 03）；再叠零安改装件 0.958 → 137', () => {
    expect(materialQuantity(8, 20, 10, 0.99)).toBe(143);
    expect(materialQuantity(8, 20, 10, 0.99, undefined, 0.958)).toBe(137);
  });

  it('改装件材料系数把结果压到流程数以下时取流程数', () => {
    expect(materialQuantity(1, 100, 10, 0.99, undefined, 0.9)).toBe(100);
  });
});

describe('改装件适用范围（组 → 产物，SDE 原表）', () => {
  const frigateT1: RigProduct = { categoryID: 6, groupID: 25 };
  const frigateT2: RigProduct = { categoryID: 6, groupID: 324 };
  const cruiserT1: RigProduct = { categoryID: 6, groupID: 26 };
  const battleshipT2: RigProduct = { categoryID: 6, groupID: 900 };
  const dread: RigProduct = { categoryID: 6, groupID: 485 };
  const module: RigProduct = { categoryID: 7, groupID: 55 };
  const ammo: RigProduct = { categoryID: 8, groupID: 85 };
  const component: RigProduct = { categoryID: 17, groupID: 334 };
  const capComponent: RigProduct = { categoryID: 17, groupID: 873 };

  it('舰船按尺寸与基础 / 高级分开', () => {
    expect(rigGroupApplies(1824, frigateT1)).toBe(true); // Basic Small
    expect(rigGroupApplies(1824, frigateT2)).toBe(false);
    expect(rigGroupApplies(1830, frigateT2)).toBe(true); // Advanced Small
    expect(rigGroupApplies(1826, cruiserT1)).toBe(true); // Basic Medium
    expect(rigGroupApplies(1826, frigateT1)).toBe(false);
    expect(rigGroupApplies(1834, battleshipT2)).toBe(true); // Advanced Large
    expect(rigGroupApplies(1828, battleshipT2)).toBe(false);
  });

  it('L / XL 一组同时给材料与时间，XL 舰船组覆盖所有舰船，旗舰组只覆盖旗舰', () => {
    expect(rigGroupApplies(1854, cruiserT1)).toBe(true);
    expect(rigGroupApplies(1868, frigateT1)).toBe(true);
    expect(rigGroupApplies(1868, dread)).toBe(true);
    expect(rigGroupApplies(1859, dread)).toBe(true);
    expect(rigGroupApplies(1859, cruiserT1)).toBe(false);
  });

  it('装备 / 弹药 / 组件 / 旗舰组件', () => {
    expect(rigGroupApplies(1816, module)).toBe(true);
    expect(rigGroupApplies(1816, ammo)).toBe(false);
    expect(rigGroupApplies(1820, ammo)).toBe(true);
    expect(rigGroupApplies(1836, component)).toBe(true);
    expect(rigGroupApplies(1836, capComponent)).toBe(false);
    expect(rigGroupApplies(1838, capComponent)).toBe(true);
    expect(rigGroupApplies(1867, ammo)).toBe(true);
  });

  it('表和官方 SDE 的两张原表一致', () => {
    const sde = load<{
      targetFilters: Record<string, { categories: number[]; groups: number[] }>;
      rigGroups: Record<string, number[]>;
    }>('sde-rig-filters.json');
    const filters = Object.fromEntries(
      Object.entries(TARGET_FILTERS).map(([id, filter]) => [
        id,
        { categories: [...(filter.categories ?? [])], groups: [...(filter.groups ?? [])] },
      ]),
    );
    const plain = Object.fromEntries(
      Object.entries(sde.targetFilters).map(([id, { categories, groups }]) => [id, { categories, groups }]),
    );
    expect(filters).toEqual(plain);
    expect(RIG_GROUP_FILTERS).toEqual(sde.rigGroups);
  });

  it('容易弄错的：高级旗舰组件算组件，货舰算大型 T1，跳跃货舰算大型 T2，子系统算中型 T2', () => {
    const advancedCapital: RigProduct = { categoryID: 17, groupID: 913 };
    expect(rigGroupApplies(1836, advancedCapital)).toBe(true);
    expect(rigGroupApplies(1838, advancedCapital)).toBe(false);
    expect(rigGroupApplies(1828, { categoryID: 6, groupID: 513 })).toBe(true);
    expect(rigGroupApplies(1834, { categoryID: 6, groupID: 902 })).toBe(true);
    expect(rigGroupApplies(1832, { categoryID: 32, groupID: 954 })).toBe(true);
  });

  it('未知组不生效', () => {
    expect(rigGroupApplies(99999, module)).toBe(false);
    expect(MANUFACTURING_RIG_GROUP_IDS.length).toBe(new Set(MANUFACTURING_RIG_GROUP_IDS).size);
  });

  it('不适用的改装件不进合计，校准合计', () => {
    const rig = (groupID: number): ManufacturingRigBonus => ({
      typeID: groupID, groupID, materialPercent: -2, timePercent: -20, costPercent: 0, hiSec: 1, lowSec: 1.9, nullSec: 2.1,
    });
    const factors = combineRigs([rig(1826), rig(1816)], module, 'low');
    expect(factors.applied).toEqual([1816]);
    expect(factors.material).toBeCloseTo(1 - 0.02 * 1.9, 10);
    expect(totalCalibration([100, 150, 150])).toBe(400);
  });
});

describe('利润、每小时 ISK、拆分、采购清单', () => {
  it('卖单扣销售税 + 经纪费；直接卖买单只扣销售税', () => {
    const sell = manufacturingProfit(1_000_000, 600_000, 50_000, 0.075, 0.03);
    expect(sell.fees).toBeCloseTo(105_000, 6);
    expect(sell.profit).toBeCloseTo(245_000, 6);
    const buy = manufacturingProfit(1_000_000, 600_000, 50_000, 0.075, 0);
    expect(buy.profit).toBeCloseTo(275_000, 6);
  });

  it('每小时 ISK 按任务时长折算，时长 0 返回 undefined', () => {
    expect(profitPerHour(1_000_000, 7200)).toBe(500_000);
    expect(profitPerHour(1, 0)).toBeUndefined();
  });

  it('30 天时长限制：单流程 10 天 → 一个任务最多 3 流程', () => {
    const split = splitRuns(10, 1000, 10 * 86400);
    expect(split.maxRunsPerJob).toBe(3);
    expect(split.jobs).toBe(4);
    expect(split.perJob).toEqual([3, 3, 2, 2]);
    expect(split.limit).toBe('duration');
    expect(MAX_JOB_SECONDS).toBe(2_592_000);
  });

  it('不超限时一个任务', () => {
    const split = splitRuns(5, 10, 3600);
    expect(split).toMatchObject({ jobs: 1, perJob: [5], limit: 'none' });
  });

  it('采购清单：名称 x 数量，数量为 0 的不列', () => {
    expect(
      shoppingListText([{ typeID: 34, quantity: 100 }, { typeID: 35, quantity: 0 }, { typeID: 36, quantity: 7 }], (id) => `T${id}`),
    ).toBe('T34 x 100\nT36 x 7');
  });
});

describe('制造设置', () => {
  it('旧的 industry-params 迁移到新设置', () => {
    const migrated = migrateLegacyParams({ structureKind: 'raitaru', systemId: 30000159, taxPercent: 1, alpha: true, industrySkill: 4, advancedIndustrySkill: 3 });
    expect(migrated).toMatchObject({ structure: 'raitaru', systemId: 30000159, taxPercent: 1, alpha: true });
    expect(migrated.manualLevels[INDUSTRY_SKILL_IDS.industry]).toBe(4);
    expect(migrated.manualLevels[INDUSTRY_SKILL_IDS.advancedIndustry]).toBe(3);
  });

  it('改装件去重、最多 3 个；NPC 空间站没有改装件', () => {
    expect(parseIndustrySetup({ structure: 'azbel', rigs: [1, 1, 2, 3, 4] }).rigs).toEqual([1, 2, 3]);
    expect(parseIndustrySetup({ structure: 'npc', rigs: [1, 2] }).rigs).toEqual([]);
    expect(parseIndustrySetup({ structure: 'bogus' }).structure).toBe('npc');
  });
});

describe('夹具目录', () => {
  it('手算夹具都有 id、来源与公式登记', () => {
    const files = readdirSync(dir).filter((name) => name.endsWith('.json'));
    expect(files.length).toBeGreaterThanOrEqual(2);
    for (const name of files) {
      const fixture = load<{ id: string; kind?: string; source: { sde: string; method?: string }; formula: string[] }>(name);
      expect(fixture.id).toBe(name.replace(/\.json$/, ''));
      expect(fixture.source.sde).toBeTruthy();
      // 没有计算过程的是 SDE 原表和第三方结果
      expect(fixture.source.method ?? fixture.kind).toMatch(/手算|^sde$|^third-party$/);
      expect(fixture.formula.length).toBeGreaterThan(0);
    }
  });
});
