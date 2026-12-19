import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FORMULA_SOURCES, isEstimated } from '../formulaSources';
import { jobCost, jobTimeSeconds, materialQuantity, type ManufacturingInput } from '../manufacturing';
import { SCC_SURCHARGE, ALPHA_TAX } from '../constants';
import { copyingJobCost, copyingBaseTimeSeconds } from '../copying';
import {
  computeScrapYield,
  computeYield,
  npcStationTax,
  reprocessBatchOutput,
  type ReprocessParams,
} from '@/modules/reprocess/domain/yield';

const dir = join(process.cwd(), 'src/modules/industry/domain/__tests__/fixtures/industry');

interface Fixture {
  id: string;
  source: { screenshots: string[] };
  activity: string;
  status: string;
  alpha?: boolean;
  runs?: number;
  me?: number;
  te?: number;
  copies?: number;
  runsPerCopy?: number;
  facility?: { taxPercent: number | null; assumedTaxPercent?: number };
  implied?: { baseTimeTotal?: number; durationSeconds?: number };
  hardChecks: {
    materials?: Record<string, number>;
    jobCost?: {
      total: number;
      eivAtFixtureDate: number;
      costIndexAtFixtureDate: number;
      structureCostBonus?: number;
      tolerancePercent: number;
    };
  };
  notes?: string[];
}

const files = readdirSync(dir).filter((name) => name.endsWith('.json'));
const fixtures = files.map((name) => JSON.parse(readFileSync(join(dir, name), 'utf8')) as Fixture);
const byId = new Map(fixtures.map((fixture) => [fixture.id, fixture]));

/** 文档夹具：EVE University Wiki 的公式与数字，不是游戏截图 */
const wikiDir = join(process.cwd(), 'src/modules/industry/domain/__tests__/fixtures/reprocess-wiki');
interface WikiCase {
  name: string;
  params?: ReprocessParams & { scrapmetal?: number };
  standing?: number;
  portions?: number;
  materials?: { materialTypeID: number; quantity: number }[];
  expected: number | { typeID: number; quantity: number }[];
  tolerance?: number;
}
interface WikiFixture {
  id: string;
  formula: string;
  kind: 'yield' | 'scrap' | 'tax' | 'batch';
  source: { wikiPage: string; retrievedAt: string };
  licence: string;
  cases: WikiCase[];
}
const wikiFiles = readdirSync(wikiDir).filter((name) => name.endsWith('.json'));
const wikiFixtures = wikiFiles.map(
  (name) => JSON.parse(readFileSync(join(wikiDir, name), 'utf8')) as WikiFixture,
);
const wikiById = new Map(wikiFixtures.map((fixture) => [fixture.id, fixture]));
/** 采集工具的 Wiki 文档夹具（由 src/modules/mining/domain/harvest/__tests__/fixtures.spec.ts 复算） */
const harvestWikiIds = new Set(
  readdirSync(join(process.cwd(), 'src/modules/mining/domain/harvest/__tests__/fixtures'))
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.replace(/\.json$/, '')),
);

/** 采矿工具的 Wiki 文档夹具（由 src/modules/mining/domain/__tests__/fixtures.spec.ts 复算） */
const miningWikiIds = new Set(
  readdirSync(join(process.cwd(), 'src/modules/mining/domain/__tests__/fixtures'))
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.replace(/.json$/, '')),
);

/** 制造的手算夹具（改装件、T2；由 rigs.spec.ts 复算） */
const manufacturingHandIds = new Set(
  readdirSync(join(process.cwd(), 'src/modules/industry/domain/__tests__/fixtures/manufacturing-hand'))
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.replace(/.json$/, '')),
);

/** 图纸类工具（研究 / 复制 / 发明 / 逆向工程）的 Wiki 文档夹具（由各工具自己的测试复算） */
const blueprintWikiIds = new Set(
  readdirSync(join(process.cwd(), 'src/modules/industry/domain/__tests__/fixtures/blueprint-wiki'))
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.replace(/.json$/, '')),
);

describe('夹具格式', () => {
  it('至少有一组夹具', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(6);
  });

  it.each(files)('%s：id 与文件名一致，字段齐全', (name) => {
    const fixture = fixtures[files.indexOf(name)]!;
    expect(fixture.id).toBe(name.replace(/\.json$/, ''));
    expect(['manufacturing', 'reaction', 'invention', 'copying']).toContain(fixture.activity);
    expect(fixture.hardChecks).toBeTypeOf('object');
    expect(fixture.source.screenshots.length).toBeGreaterThan(0);
  });
});

describe('任务费复算（设施税是真实读到的夹具）', () => {
  const checkable = fixtures.filter(
    (fixture) => fixture.hardChecks.jobCost && typeof fixture.facility?.taxPercent === 'number',
  );

  it('有可复算的夹具', () => {
    expect(checkable.length).toBeGreaterThanOrEqual(3);
  });

  it.each(checkable.map((fixture) => fixture.id))('%s', (id) => {
    const fixture = byId.get(id)!;
    const check = fixture.hardChecks.jobCost!;
    const computed = jobCost(
      check.eivAtFixtureDate,
      check.costIndexAtFixtureDate,
      check.structureCostBonus ?? 1,
      fixture.facility!.taxPercent! / 100,
      SCC_SURCHARGE,
      ALPHA_TAX,
      fixture.alpha ?? false,
    ).total;
    expect(Math.abs(computed - check.total) / check.total).toBeLessThan(check.tolerancePercent / 100);
  });
});

describe('反应与拷贝（05 / 06）', () => {
  it('反应任务费：与制造同一公式，成本指数用反应指数', () => {
    const fixture = byId.get('05-reaction-c3ftm-oijanen')!;
    expect(fixture.activity).toBe('reaction');
    expect(fixture.hardChecks.jobCost?.total).toBe(665799);
  });

  const copy = () => {
    const fixture = byId.get('06-copy-armageddon-otitoh')!;
    const check = fixture.hardChecks.jobCost!;
    const input = {
      eiv: check.eivAtFixtureDate,
      runsPerCopy: fixture.runsPerCopy!,
      copies: fixture.copies!,
      costIndex: check.costIndexAtFixtureDate,
      costBonus: 1,
      facilityTax: fixture.facility!.assumedTaxPercent! / 100,
      sccSurcharge: SCC_SURCHARGE,
      alphaTax: ALPHA_TAX,
      alpha: false,
    };
    return { fixture, check, input };
  };

  it('拷贝任务费：数值在夹具登记的容差内（该夹具的指数和税是假定值，只算合理性检查）', () => {
    const { check, input } = copy();
    const computed = copyingJobCost(input).total;
    expect(Math.abs(computed - check.total) / check.total).toBeLessThan(check.tolerancePercent / 100);
  });

  it('拷贝任务费的形状：只有“流程数 × 份数”这个组合能对上，其它解释偏差一半以上', () => {
    const { check, input } = copy();
    const off = (runsPerCopy: number, copies: number) =>
      Math.abs(copyingJobCost({ ...input, runsPerCopy, copies }).total - check.total) / check.total;
    expect(off(input.runsPerCopy, input.copies)).toBeLessThan(0.01);
    expect(off(1, 1)).toBeGreaterThan(0.5);
    expect(off(1, input.copies)).toBeGreaterThan(0.5);
    expect(off(input.runsPerCopy, 1)).toBeGreaterThan(0.5);
  });

  it('拷贝基础总时间与截图持续时间相差一个 0.85 的系数（来源未知，不作断言）', () => {
    const { fixture } = copy();
    const base = copyingBaseTimeSeconds(14400, fixture.runsPerCopy!, fixture.copies!);
    expect(base).toBe(fixture.implied!.baseTimeTotal);
    expect(fixture.implied!.durationSeconds! / base).toBeCloseTo(0.85, 6);
  });
});

describe('材料与时间公式对上截图（02 NPC / 03 Raitaru，ME10 · TE18 · 20 流程）', () => {
  const skills: ManufacturingInput['skills'] = {
    industry: 5,
    advancedIndustry: 0,
    industryPerLevel: -4,
    advancedIndustryPerLevel: -3,
  };
  const timeInput = (timeBonus: number): ManufacturingInput => ({
    baseMaterials: [],
    runs: 20,
    me: 10,
    te: 18,
    baseTimeSeconds: 2340,
    materialBonus: 1,
    costBonus: 1,
    timeBonus,
    skills,
    facilityTax: 0,
    sccSurcharge: 0,
    alphaTax: 0,
    alpha: false,
    costIndex: 0,
    adjustedPrices: new Map(),
  });

  it('材料数量（含“每流程至少 1 个”与 Raitaru 0.99）', () => {
    // 基础数量来自 SDE 蓝图：3828 每流程 8 个，其余每流程 1 个
    const npc = byId.get('02-expanded-cargohold-npc-otitoh')!.hardChecks.materials!;
    const raitaru = byId.get('03-expanded-cargohold-raitaru-ikami')!.hardChecks.materials!;
    expect(materialQuantity(8, 20, 10, 1)).toBe(npc['3828']);
    expect(materialQuantity(1, 20, 10, 1)).toBe(npc['1317']);
    expect(materialQuantity(8, 20, 10, 0.99)).toBe(raitaru['3828']);
  });

  it('任务时间（技能等级由截图反推为 Industry V）', () => {
    expect(jobTimeSeconds(timeInput(1))).toBe(30701);
    expect(jobTimeSeconds(timeInput(0.85))).toBe(26096);
  });
});

describe('文档夹具（reprocess-wiki，Wiki 数字复算）', () => {
  it.each(wikiFiles)('%s：格式齐全', (name) => {
    const fixture = wikiFixtures[wikiFiles.indexOf(name)]!;
    expect(fixture.id).toBe(name.replace(/\.json$/, ''));
    expect(fixture.source.wikiPage).toMatch(/^https:\/\/wiki\.eveuniversity\.org\//);
    expect(fixture.source.retrievedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(fixture.licence).toContain('CC BY-SA');
    expect(fixture.cases.length).toBeGreaterThan(0);
  });

  const cases = wikiFixtures.flatMap((fixture) =>
    fixture.cases.map((item) => [`${fixture.id} / ${item.name}`, fixture.kind, item] as const),
  );
  const recompute = (kind: WikiFixture['kind'], item: WikiCase): number => {
    if (kind === 'scrap') {
      const { facility, stationEfficiency, scrapmetal } = item.params!;
      return computeScrapYield({ facility, stationEfficiency, scrapmetal: scrapmetal ?? 0 });
    }
    return kind === 'tax' ? npcStationTax(item.standing!) : computeYield(item.params!);
  };
  const numeric = cases.filter(([, kind]) => kind !== 'batch');
  const batches = cases.filter(([, kind]) => kind === 'batch');

  it.each(numeric)('%s', (_label, kind, item) => {
    const error = Math.abs(recompute(kind, item) - (item.expected as number));
    expect(error).toBeLessThanOrEqual(item.tolerance ?? 1e-6);
  });

  it.each(batches)('%s', (_label, _kind, item) => {
    expect(reprocessBatchOutput(item.materials!, computeYield(item.params!), item.portions!)).toEqual(item.expected);
  });
});

describe('公式口径登记', () => {
  it('每个登记的夹具都存在；verified 至少有一个夹具', () => {
    const missing = FORMULA_SOURCES.flatMap((entry) =>
      entry.fixtures.filter((id) => !byId.has(id) && !wikiById.has(id) && !harvestWikiIds.has(id) && !miningWikiIds.has(id) && !blueprintWikiIds.has(id) && !manufacturingHandIds.has(id)).map((id) => `${entry.id} → ${id}`),
    );
    const unbacked = FORMULA_SOURCES.filter(
      (entry) => entry.status === 'verified' && entry.fixtures.length === 0,
    ).map((entry) => entry.id);
    expect(missing).toEqual([]);
    expect(unbacked).toEqual([]);
  });

  it('没登记或没核对的公式一律按估算处理', () => {
    expect(isEstimated('manufacturing.jobCost')).toBe(false);
    expect(isEstimated('invention.inventionProbability')).toBe(true);
    expect(isEstimated('nobody.knows')).toBe(true);
  });
});
