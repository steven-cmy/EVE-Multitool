import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  RESEARCH_LEVEL_SECONDS,
  computeResearch,
  cumulativeBaseSeconds,
  efficiencyOfLevel,
  levelOfEfficiency,
  rankFromSdeTime,
  researchBaseValue,
  researchJobSeconds,
  researchPayback,
  researchTimeFactor,
  teSavedSeconds,
  type ResearchCostParams,
} from '../research';
import { laboratorySlots, rigFactor, securityClassOf, skillTimeFactor } from '@/modules/industry/domain/blueprints/science';

interface WikiCase {
  name: string;
  sdeSeconds: number;
  from: number;
  to: number;
  factor: number;
  expectedSeconds: number;
}
const fixture = JSON.parse(
  readFileSync(join(process.cwd(), 'src/modules/industry/domain/__tests__/fixtures/blueprint-wiki/wiki-research-time.json'), 'utf8'),
) as { id: string; source: { wikiPage: string; retrievedAt: string }; licence: string; cases: WikiCase[] };

describe('文档夹具 wiki-research-time（Wiki 数字复算）', () => {
  it('格式齐全', () => {
    expect(fixture.id).toBe('wiki-research-time');
    expect(fixture.source.wikiPage).toMatch(/^https:\/\/wiki\.eveuniversity\.org\//);
    expect(fixture.licence).toContain('CC BY-SA');
  });
  it.each(fixture.cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    expect(researchJobSeconds(c.sdeSeconds, c.from, c.to, c.factor)).toBe(c.expectedSeconds);
  });
});

describe('等级与效率', () => {
  it('ME 等级 = 效率，TE 等级 = 效率 / 2', () => {
    expect(levelOfEfficiency('material', 7)).toBe(7);
    expect(levelOfEfficiency('time', 20)).toBe(10);
    expect(levelOfEfficiency('time', 13)).toBe(7);
    expect(efficiencyOfLevel('time', 10)).toBe(20);
    expect(efficiencyOfLevel('material', 99)).toBe(10);
  });
  it('rank = SDE time / 105（Armageddon 6300 → 60）', () => {
    expect(rankFromSdeTime(6300)).toBe(60);
    expect(cumulativeBaseSeconds(60, 1)).toBe(6300);
    expect(RESEARCH_LEVEL_SECONDS).toHaveLength(11);
  });
});

describe('时间系数', () => {
  const base = { kind: 'material' as const, researchSkill: 0, advancedIndustry: 0, structureTime: 1, rigTimePercent: 0, security: 'hi' as const };
  it('技能每级线性缩短，等级夹在 0～5', () => {
    expect(skillTimeFactor(5, 5)).toBeCloseTo(0.75, 10);
    expect(skillTimeFactor(9, 5)).toBeCloseTo(0.75, 10);
    expect(skillTimeFactor(-1, 5)).toBe(1);
  });
  it('ME 用 Metallurgy 5% + AI 3%，叠乘建筑与改装件', () => {
    expect(researchTimeFactor({ ...base, researchSkill: 5, advancedIndustry: 5 })).toBeCloseTo(0.6375, 10);
    expect(researchTimeFactor({ ...base, researchSkill: 5, advancedIndustry: 5, structureTime: 0.85 })).toBeCloseTo(0.541875, 10);
    expect(researchTimeFactor({ ...base, rigTimePercent: -24, security: 'null' })).toBeCloseTo(1 - 0.24 * 2.1, 10);
  });
  it('槽位与安等', () => {
    expect(laboratorySlots(5, 0)).toBe(6);
    expect(laboratorySlots(5, 5)).toBe(11);
    expect(securityClassOf(0.9)).toBe('hi');
    expect(securityClassOf(0.3)).toBe('low');
    expect(securityClassOf(-0.5)).toBe('null');
    expect(rigFactor(-20, 'low')).toBeCloseTo(0.62, 10);
  });
});

describe('逐级计算', () => {
  const cost: ResearchCostParams = { costIndex: 0.0452, costBonus: 1, facilityTax: 0.0025, sccSurcharge: 0.04, alphaTax: 0.0025, alpha: false };
  const input = { sdeSeconds: 6300, from: 0, to: 10, timeFactor: 0.6375, eiv: 106_876_149, cost };

  it('逐级时间之和与整段时间只差取整误差，累计列正确', () => {
    const result = computeResearch('material', input);
    expect(result.rows).toHaveLength(10);
    expect(result.rows[9]!.cumulativeSeconds).toBe(result.totalSeconds);
    expect(Math.abs(result.totalSeconds - 9_792_000)).toBeLessThanOrEqual(5);
    expect(result.baseSeconds).toBe(15_360_000);
    expect(result.rows[0]!.efficiency).toBe(1);
  });

  it('TE 的效率列是 2、4、…、20', () => {
    const result = computeResearch('time', input);
    expect(result.rows.map((r) => r.efficiency)).toEqual([2, 4, 6, 8, 10, 12, 14, 16, 18, 20]);
  });

  it('任务费：费用可加，拆成逐级与整段总额相同（两组对照，Wiki 公式）', () => {
    const all = computeResearch('material', input);
    expect(all.totalFee).toBeCloseTo(all.feeBreakdown.total, 0);
    // 手算对照 1：ME 0→10，NPC
    const expected1 = (256000 * 0.02 / 105) * 106_876_149 * (0.0452 * 1 + 0.0025 + 0.04);
    expect(all.feeBreakdown.total / expected1).toBeCloseTo(1, 9);
    // 手算对照 2：ME 9→10，Raitaru 费用系数 0.97
    const raitaru = computeResearch('material', { ...input, from: 9, cost: { ...cost, costBonus: 0.97 } });
    const expected2 = ((256000 - 107700) * 0.02 / 105) * 106_876_149 * (0.0452 * 0.97 + 0.0025 + 0.04);
    expect(raitaru.totalFee / expected2).toBeCloseTo(1, 9);
  });

  it('from ≥ to 时没有任务', () => {
    const none = computeResearch('material', { ...input, from: 5, to: 5 });
    expect(none.rows).toEqual([]);
    expect(none.totalFee).toBe(0);
    expect(researchBaseValue(7, 3, 1e6)).toBe(0);
  });

  it('0→1 级的基数是 EIV 的 2%，和蓝图 rank 无关', () => {
    expect(researchBaseValue(0, 1, 1e6)).toBeCloseTo(20_000, 6);
    const fee = (sdeSeconds: number) => computeResearch('material', { ...input, sdeSeconds }).totalFee;
    expect(fee(6300)).toBeCloseTo(fee(105), 6);
  });

  it('Alpha 税只在 Alpha 时计入', () => {
    const a = computeResearch('material', { ...input, cost: { ...cost, alpha: true } }).totalFee;
    const b = computeResearch('material', input).totalFee;
    expect(a).toBeGreaterThan(b);
  });
});

describe('回本分析（用制造的材料取整）', () => {
  const materials = [{ typeID: 34, quantity: 100 }, { typeID: 35, quantity: 3 }];
  const prices = new Map([[34, 10], [35, 100]]);
  it('每批节省 = ME 前后材料价差，批数 = 研究费 / 节省', () => {
    // runs=100：ME0 → 10000 + 300×... 100 个 × 100 流程 = 10000 / 300；ME10 → 9000 / 270
    const r = researchPayback({ materials, runs: 100, meFrom: 0, meTo: 10, prices, researchCost: 1_000_000 });
    expect(r.costBefore).toBe(10000 * 10 + 300 * 100);
    expect(r.costAfter).toBe(9000 * 10 + 270 * 100);
    expect(r.savedPerBatch).toBe(13000);
    expect(r.batches).toBeCloseTo(1_000_000 / 13000, 6);
    expect(r.runsToBreakEven).toBeCloseTo((1_000_000 / 13000) * 100, 6);
  });
  it('单流程小数量材料被“每流程至少 1 个”吃掉，不节省则回本为无穷', () => {
    const r = researchPayback({ materials: [{ typeID: 35, quantity: 3 }], runs: 1, meFrom: 0, meTo: 3, prices, researchCost: 1000 });
    expect(r.savedPerBatch).toBe(0);
    expect(r.batches).toBe(Number.POSITIVE_INFINITY);
  });
  it('TE 每批节省时间', () => {
    expect(teSavedSeconds(18000, 10, 0, 20)).toBe(36000);
  });
});
