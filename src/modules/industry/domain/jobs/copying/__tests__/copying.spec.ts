import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALPHA_TAX, SCC_SURCHARGE } from '@/modules/industry/domain/constants';
import {
  amortize,
  computeCopying,
  copyTimeFactor,
  copyingBaseTimeSeconds,
  maxRunsPerCopy,
  singleRunCopy,
  type CopyingPlanInput,
} from '../copying';
import { copyingLocation, isCopyingActivity, parseCopyingQuery } from '../entry';

const root = process.cwd();
const wiki = JSON.parse(readFileSync(join(root, 'src/modules/industry/domain/__tests__/fixtures/blueprint-wiki/wiki-copy-time.json'), 'utf8')) as {
  id: string;
  licence: string;
  source: { wikiPage: string };
  cases: { name: string; sdeSeconds: number; runsPerCopy: number; copies: number; factor: number; expectedSeconds: number }[];
};
const fixture06 = JSON.parse(readFileSync(join(root, 'src/modules/industry/domain/__tests__/fixtures/industry/06-copy-armageddon-otitoh.json'), 'utf8')) as {
  copies: number;
  runsPerCopy: number;
  facility: { assumedTaxPercent: number };
  hardChecks: { jobCost: { total: number; eivAtFixtureDate: number; costIndexAtFixtureDate: number } };
  implied: { durationSeconds: number; baseTimeTotal: number };
};

describe('文档夹具 wiki-copy-time（Wiki 数字复算）', () => {
  it('格式', () => {
    expect(wiki.id).toBe('wiki-copy-time');
    expect(wiki.source.wikiPage).toMatch(/^https:\/\/wiki\.eveuniversity\.org\//);
    expect(wiki.licence).toContain('CC BY-SA');
  });
  it.each(wiki.cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const plan = computeCopying({ ...base, sdeSeconds: c.sdeSeconds, runsPerCopy: c.runsPerCopy, copies: c.copies, timeFactor: c.factor });
    expect(plan.totalSeconds).toBe(c.expectedSeconds);
  });
});

const base: CopyingPlanInput = {
  sdeSeconds: 14400,
  runsPerCopy: 9,
  copies: 8,
  jobs: 1,
  timeFactor: 1,
  eiv: 106_876_149,
  costIndex: 0.0452,
  costBonus: 1,
  facilityTax: 0.0025,
  sccSurcharge: SCC_SURCHARGE,
  alphaTax: ALPHA_TAX,
  alpha: false,
};

describe('对照夹具 06（Armageddon，Otitoh，9 流程 × 8 份）', () => {
  it('时间：基础 1036800 秒，技能系数 0.85 对上截图持续时间（Science III 或 Advanced Industry V，来源未定）', () => {
    expect(copyingBaseTimeSeconds(14400, 9, 8)).toBe(fixture06.implied.baseTimeTotal);
    const science3 = copyTimeFactor({ science: 3, advancedIndustry: 0, structureTime: 1, rigTimePercent: 0, security: 'hi' });
    const ai5 = copyTimeFactor({ science: 0, advancedIndustry: 5, structureTime: 1, rigTimePercent: 0, security: 'hi' });
    expect(science3).toBeCloseTo(0.85, 10);
    expect(ai5).toBeCloseTo(0.85, 10);
    expect(computeCopying({ ...base, timeFactor: science3 }).totalSeconds).toBe(fixture06.implied.durationSeconds);
  });

  it('任务费：和截图相差 0.56%，在合理性检查容差（1%）内；形状只有“流程数 × 份数”对得上', () => {
    const plan = computeCopying({ ...base, costIndex: fixture06.hardChecks.jobCost.costIndexAtFixtureDate });
    const diff = Math.abs(plan.fee - fixture06.hardChecks.jobCost.total) / fixture06.hardChecks.jobCost.total;
    expect(diff).toBeLessThan(0.01);
    expect(diff).toBeGreaterThan(0.005);
  });
});

describe('拆成多个任务并行', () => {
  it('墙钟时间按最大任务计，费用和总工时不变', () => {
    const one = computeCopying({ ...base, copies: 10, jobs: 1 });
    const three = computeCopying({ ...base, copies: 10, jobs: 3 });
    expect(three.fee).toBeCloseTo(one.fee, 4);
    expect(three.totalSeconds).toBe(one.totalSeconds);
    expect(three.wallSeconds).toBe(Math.round(14400 * 9 * 4));
    expect(one.wallSeconds).toBe(one.totalSeconds);
  });
  it('任务数不会超过份数', () => {
    expect(computeCopying({ ...base, copies: 2, jobs: 9 }).jobs).toBe(2);
  });
});

describe('摊销', () => {
  it('每流程 / 每份费用与占比', () => {
    const plan = computeCopying(base);
    expect(plan.outputRuns).toBe(72);
    expect(plan.feePerRun).toBeCloseTo(plan.fee / 72, 6);
    expect(plan.feePerCopy).toBeCloseTo(plan.fee / 8, 6);
    const share = amortize({ feePerRun: 10, materialCostPerRun: 200, productValuePerRun: 400 });
    expect(share.shareOfMaterials).toBeCloseTo(0.05, 10);
    expect(share.shareOfProduct).toBeCloseTo(0.025, 10);
    expect(amortize({ feePerRun: 1, materialCostPerRun: 0, productValuePerRun: 0 }).shareOfProduct).toBeUndefined();
  });
  it('1 流程 T1 拷贝（发明输入）费用只取决于 EIV', () => {
    const single = singleRunCopy({ ...base, sdeSeconds: 4800 });
    const plan = computeCopying({ ...base, sdeSeconds: 4800, runsPerCopy: 1, copies: 1 });
    expect(single.fee).toBeCloseTo(plan.fee, 6);
    expect(single.seconds).toBe(4800);
  });
  it('maxProductionLimit 取整', () => {
    expect(maxRunsPerCopy(10)).toBe(10);
    expect(maxRunsPerCopy(undefined)).toBe(1);
  });
});

describe('复制入口', () => {
  it('只有拷贝活动有入口，链接可读回', () => {
    expect(isCopyingActivity('copying')).toBe(true);
    expect(isCopyingActivity('invention')).toBe(false);
    expect(copyingLocation(997)).toEqual({ name: 'industry', query: { activity: 'copying', blueprint: '997' } });
    expect(parseCopyingQuery({ blueprint: '997', runs: '5', copies: '3' })).toEqual({ blueprintTypeID: 997, runs: 5, copies: 3 });
    expect(parseCopyingQuery({ blueprint: 'x', runs: '0' })).toEqual({ blueprintTypeID: undefined, runs: undefined, copies: undefined });
  });
});
