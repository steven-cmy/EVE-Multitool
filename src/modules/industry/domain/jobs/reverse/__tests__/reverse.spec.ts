import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RELIC_GROUP_IDS, inventionOrReverseLocation, isRelicGroup, parseReverseQuery, reverseLocation } from '../entry';
import { RELIC_TABLE, computeReverse, relicCondition, type ReverseInput } from '../reverse';
import { parseDecryptor } from '../../invention/invention';

const wiki = JSON.parse(readFileSync(join(process.cwd(), 'src/modules/industry/domain/__tests__/fixtures/blueprint-wiki/wiki-reverse-engineering.json'), 'utf8')) as {
  id: string;
  licence: string;
  relics: { condition: keyof typeof RELIC_TABLE; probability: number; runs: number; example: { sdeName: string; typeID: number } }[];
};

const base: ReverseInput = {
  baseProbability: 0.26,
  baseRuns: 20,
  skills: { encryption: 0, science1: 0, science2: 0 },
  eiv: 1_000_000,
  costIndex: 0.01,
  costBonus: 1,
  facilityTax: 0.0025,
  sccSurcharge: 0.04,
  alphaTax: 0.0025,
  alpha: false,
  datacoreCost: 600_000,
  sdeSeconds: 3600,
  timeFactor: 1,
  relicPrice: 10_000_000,
  decryptorPrice: 0,
  outcomeCount: 12,
};

describe('文档夹具 wiki-reverse-engineering', () => {
  it('带许可信息', () => {
    expect(wiki.id).toBe('wiki-reverse-engineering');
    expect(wiki.licence).toMatch(/CC BY-SA/);
  });
  for (const row of wiki.relics) {
    it(`${row.condition}：成功率 ${row.probability}、${row.runs} 流程与代码表一致`, () => {
      expect(RELIC_TABLE[row.condition]).toEqual({ probability: row.probability, runs: row.runs });
      expect(relicCondition(row.example.sdeName)).toBe(row.condition);
    });
  }
});

describe('relicCondition', () => {
  it('从英文名认状态，含 Small 前缀', () => {
    expect(relicCondition('Small Intact Hull Section')).toBe('intact');
    expect(relicCondition('Wrecked Thruster Sections')).toBe('wrecked');
    expect(relicCondition('Tritanium')).toBeUndefined();
  });
});

describe('computeReverse', () => {
  it('遗物计入每次尝试的成本；无解码器技能 0：成功率 = 基础概率，流程 = SDE 数量', () => {
    const plan = computeReverse(base);
    expect(plan.probability).toBeCloseTo(0.26);
    expect(plan.runs).toBe(20);
    expect(plan.parts.bpc).toBe(10_000_000);
    expect(plan.attemptTotal).toBeCloseTo(plan.parts.job + 600_000 + 10_000_000);
    expect(plan.expectedPerBpc).toBeCloseTo(plan.attemptTotal / 0.26);
    expect(plan.attemptSeconds).toBe(3600);
  });
  it('指定某一种的期望成本 = 每份期望成本 × 种类数（等概率估算）', () => {
    const plan = computeReverse(base);
    expect(plan.expectedPerSpecific).toBeCloseTo(plan.expectedPerBpc * 12);
  });
  it('解码器沿用 T2 规则：Attainment ×1.8，+4 流程', () => {
    const attainment = parseDecryptor(34202, 'Attainment', [
      { attributeID: 1112, value: 1.8 },
      { attributeID: 1113, value: -1 },
      { attributeID: 1114, value: 4 },
      { attributeID: 1124, value: 4 },
    ]);
    const plan = computeReverse({ ...base, decryptor: attainment, decryptorPrice: 0 });
    expect(plan.probability).toBeCloseTo(0.468);
    expect(plan.runs).toBe(24);
  });
});

describe('入口', () => {
  it('遗物物品组', () => {
    expect(RELIC_GROUP_IDS).toContain(997);
    expect(isRelicGroup(997)).toBe(true);
    expect(isRelicGroup(105)).toBe(false);
    expect(isRelicGroup(undefined)).toBe(false);
  });
  it('链接与解析', () => {
    expect(reverseLocation(30187)).toEqual({ name: 'industry', query: { activity: 'reverse', relic: '30187' } });
    expect(reverseLocation(30187, 45705)).toEqual({ name: 'industry', query: { activity: 'reverse', relic: '30187', outcome: '45705' } });
    expect(parseReverseQuery({ relic: '30187', outcome: '45705' })).toEqual({ relic: 30187, outcome: 45705 });
    expect(parseReverseQuery({})).toEqual({ relic: undefined, outcome: undefined });
  });
  it('详情页入口：遗物去逆向工程，普通蓝图去发明', () => {
    expect(inventionOrReverseLocation(997, 30187, 45705)).toEqual(reverseLocation(30187, 45705));
    expect(inventionOrReverseLocation(105, 49714)).toEqual({ name: 'industry', query: { activity: 'invention', blueprint: '49714' } });
  });
});
