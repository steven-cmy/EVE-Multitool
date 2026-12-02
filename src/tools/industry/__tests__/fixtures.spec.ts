import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FORMULA_SOURCES, isEstimated } from '../formulaSources';
import { jobCost, jobTimeSeconds, materialQuantity, type ManufacturingInput } from '../manufacturing';
import { SCC_SURCHARGE, ALPHA_TAX } from '../constants';

const dir = join(process.cwd(), 'fixtures/industry');

interface Fixture {
  id: string;
  source: { screenshots: string[] };
  activity: string;
  status: string;
  alpha?: boolean;
  runs?: number;
  me?: number;
  te?: number;
  facility?: { taxPercent: number | null };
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

describe('夹具格式', () => {
  it('至少有一组夹具', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(4);
  });

  it.each(files)('%s：id 与文件名一致，截图存在，字段齐全', (name) => {
    const fixture = fixtures[files.indexOf(name)]!;
    expect(fixture.id).toBe(name.replace(/\.json$/, ''));
    expect(['manufacturing', 'reaction', 'invention', 'copying']).toContain(fixture.activity);
    expect(fixture.hardChecks).toBeTypeOf('object');
    expect(fixture.source.screenshots.length).toBeGreaterThan(0);
    expect(fixture.source.screenshots.filter((shot) => !existsSync(join(dir, shot)))).toEqual([]);
  });
});

describe('任务费复算（设施税是真实读到的夹具）', () => {
  const checkable = fixtures.filter(
    (fixture) => fixture.hardChecks.jobCost && typeof fixture.facility?.taxPercent === 'number',
  );

  it('有可复算的夹具', () => {
    expect(checkable.length).toBeGreaterThanOrEqual(2);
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

describe('公式口径登记', () => {
  it('每个登记的夹具都存在；verified 至少有一个夹具', () => {
    const missing = FORMULA_SOURCES.flatMap((entry) =>
      entry.fixtures.filter((id) => !byId.has(id)).map((id) => `${entry.id} → ${id}`),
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
