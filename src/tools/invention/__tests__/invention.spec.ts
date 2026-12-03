import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DECRYPTOR_ATTRIBUTES, classifyInventionSkills } from '../../industry/invention';
import { inventionLocation, isInventionActivity, parseInventionQuery } from '../entry';
import {
  bpcCost,
  compareDecryptors,
  computeInventionPlan,
  inventionProbability,
  inventionSourcesOf,
  inventionTimeFactor,
  parseDecryptor,
  pickBestDecryptor,
  type InventionPlanInput,
} from '../invention';

const wiki = JSON.parse(readFileSync(join(process.cwd(), 'fixtures/blueprint-wiki/wiki-invention.json'), 'utf8')) as {
  id: string;
  licence: string;
  cases: {
    name: string;
    baseProbability: number;
    skills: number[];
    decryptorMultiplier: number;
    expectedProbability: number;
    baseRuns: number;
    expectedOutput: { me: number; te: number; runs: number };
  }[];
};

const accelerant = parseDecryptor(34201, 'Accelerant', [
  { attributeID: 1112, value: 1.2 },
  { attributeID: 1113, value: 2 },
  { attributeID: 1114, value: 10 },
  { attributeID: 1124, value: 1 },
]);

const base: Omit<InventionPlanInput, 'decryptor' | 'decryptorPrice'> = {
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
  datacoreCost: 400_000,
  bpc: { kind: 'copy', fee: 100_000, seconds: 600 },
  sdeSeconds: 96000,
  timeFactor: 1,
};

describe('文档夹具 wiki-invention', () => {
  it('带许可信息', () => {
    expect(wiki.id).toBe('wiki-invention');
    expect(wiki.licence).toMatch(/CC BY-SA/);
  });
  for (const c of wiki.cases) {
    it(`${c.name}`, () => {
      const decryptor = c.decryptorMultiplier === 1 ? undefined : { ...accelerant, probabilityMultiplier: c.decryptorMultiplier };
      expect(
        inventionProbability(c.baseProbability, { encryption: c.skills[0], science1: c.skills[1], science2: c.skills[2] }, decryptor),
      ).toBeCloseTo(c.expectedProbability, 6);
    });
  }
  it('截图 04：加速型 → ME4 / TE14 / 2 流程 / 36.0%', () => {
    const plan = computeInventionPlan({ ...base, decryptor: accelerant, decryptorPrice: 0 });
    expect(plan.probability).toBeCloseTo(0.36, 6);
    expect(plan.me).toBe(4);
    expect(plan.te).toBe(14);
    expect(plan.runs).toBe(2);
    expect(plan.attemptSeconds).toBe(96000 + 600);
  });
  it('Augmentation：ME 不低于 0，流程 +9', () => {
    const plan = computeInventionPlan({
      ...base,
      baseRuns: 10,
      decryptor: parseDecryptor(1, 'Aug', [
        { attributeID: 1112, value: 0.6 },
        { attributeID: 1113, value: -2 },
        { attributeID: 1114, value: 2 },
        { attributeID: 1124, value: 9 },
      ]),
      decryptorPrice: 0,
    });
    expect([plan.me, plan.te, plan.runs]).toEqual([0, 6, 19]);
  });
});

describe('解码器属性', () => {
  it('属性 ID 是 1112 / 1113 / 1114 / 1124', () => {
    expect(DECRYPTOR_ATTRIBUTES).toEqual({ probability: 1112, me: 1113, te: 1114, runs: 1124 });
  });
  it('缺属性时给中性值', () => {
    expect(parseDecryptor(1, undefined, [])).toMatchObject({ probabilityMultiplier: 1, meModifier: 0, teModifier: 0, runsModifier: 0 });
  });
});

describe('成本与期望', () => {
  it('一次尝试 = 任务费 + 数据核心 + 解码器 + T1 拷贝；期望 = 总成本 ÷ 成功率', () => {
    const plan = computeInventionPlan({ ...base, decryptor: accelerant, decryptorPrice: 5_000_000 });
    const job = 1_000_000_000 * 0.02 * (0.1 + 0.0025 + 0.04);
    expect(plan.parts.job).toBeCloseTo(job);
    expect(plan.attemptTotal).toBeCloseTo(job + 400_000 + 5_000_000 + 100_000);
    expect(plan.expectedPerBpc).toBeCloseTo(plan.attemptTotal / 0.36);
    expect(plan.expectedPerRun).toBeCloseTo(plan.expectedPerBpc / 2);
    expect(plan.expectedSeconds).toBeCloseTo(plan.attemptSeconds / 0.36);
  });
  it('不选解码器时不计解码器价格', () => {
    expect(computeInventionPlan({ ...base, decryptorPrice: 5_000_000 }).parts.decryptor).toBe(0);
  });
  it('成功率为 0 时期望为无穷', () => {
    expect(computeInventionPlan({ ...base, baseProbability: 0, decryptorPrice: 0 }).expectedPerBpc).toBe(Infinity);
  });
  it('T1 拷贝来源：自拷 / 购买 / 已有', () => {
    expect(bpcCost({ kind: 'copy', fee: 7, seconds: 1 })).toBe(7);
    expect(bpcCost({ kind: 'buy', price: 9 })).toBe(9);
    expect(bpcCost({ kind: 'free' })).toBe(0);
  });
  it('发明时间系数：Advanced Industry 每级 −3%，乘建筑系数', () => {
    expect(inventionTimeFactor(5, 1)).toBeCloseTo(0.85);
    expect(inventionTimeFactor(0, 0.8)).toBeCloseTo(0.8);
  });
});

describe('解码器对比', () => {
  it('有 / 无解码器两组对比，并标出每流程期望成本最低的一行', () => {
    const rows = compareDecryptors({ ...base, baseRuns: 10 }, [
      { price: 0 },
      { decryptor: accelerant, price: 1_000_000 },
      { decryptor: { ...accelerant, typeID: 2, probabilityMultiplier: 0.6, runsModifier: 9, meModifier: -2, teModifier: 2 }, price: 100_000_000 },
    ]);
    expect(rows).toHaveLength(3);
    expect(rows.filter((row) => row.best)).toHaveLength(1);
    const best = rows.find((row) => row.best)!;
    for (const row of rows) expect(best.plan.expectedPerRun).toBeLessThanOrEqual(row.plan.expectedPerRun);
    expect(rows[0].plan.probability).toBeCloseTo(0.3);
    expect(rows[1].plan.probability).toBeCloseTo(0.36);
  });
});

describe('自动选解码器', () => {
  const options = [
    { price: 0 },
    { decryptor: accelerant, price: 1_000_000 },
    { decryptor: { ...accelerant, typeID: 2, probabilityMultiplier: 1.9, runsModifier: 0, meModifier: 1, teModifier: -1 }, price: 0 },
  ];
  it('取每流程期望成本最低的一行；没有价格的解码器不参与', () => {
    const rows = compareDecryptors({ ...base, baseRuns: 10 }, options);
    // 第三个解码器概率系数最高，但价格 0 = 没查到价格：不能被当成免费而选中
    const best = pickBestDecryptor(rows, (id) => id !== 2)!;
    expect(best.option.decryptor?.typeID).not.toBe(2);
    for (const row of rows.filter((entry) => entry.option.decryptor?.typeID !== 2)) {
      expect(best.plan.expectedPerRun).toBeLessThanOrEqual(row.plan.expectedPerRun);
    }
    // 价格都查到时，三个都参与
    expect(pickBestDecryptor(rows, () => true)).toBeDefined();
  });
  it('没有可选行时返回 undefined；不用解码器本身也是选项', () => {
    expect(pickBestDecryptor([], () => true)).toBeUndefined();
    const rows = compareDecryptors({ ...base, baseRuns: 10 }, [{ price: 0 }, { decryptor: accelerant, price: 5_000_000_000 }]);
    expect(pickBestDecryptor(rows, () => true)?.option.decryptor).toBeUndefined();
  });
});

describe('技能分类与入口', () => {
  it('用英文名分出加密技能', () => {
    const names = new Map([[1, 'Triglavian Encryption Methods'], [2, 'Minmatar Starship Engineering'], [3, 'High Energy Physics']]);
    const result = classifyInventionSkills([2, 1, 3], (id) => names.get(id) ?? '');
    expect(result).toEqual({ encryption: 1, sciences: [2, 3] });
  });
  it('反查能发明某 T2 蓝图的 T1 蓝图', () => {
    const list = [
      { blueprintTypeID: 49714, activities: { invention: { products: [{ typeID: 52255 }] } } },
      { blueprintTypeID: 1, activities: {} },
    ];
    expect(inventionSourcesOf(52255, list)).toEqual([49714]);
    expect(inventionSourcesOf(9, list)).toEqual([]);
  });
  it('入口链接与参数解析', () => {
    expect(isInventionActivity('invention')).toBe(true);
    expect(isInventionActivity('copying')).toBe(false);
    expect(inventionLocation(49714)).toEqual({ name: 'industry', query: { activity: 'invention', blueprint: '49714' } });
    expect(inventionLocation(49714, 52255)).toEqual({ name: 'industry', query: { activity: 'invention', blueprint: '49714', outcome: '52255' } });
    expect(parseInventionQuery({ blueprint: '49714', outcome: '52255' })).toEqual({ blueprintTypeID: 49714, outcome: 52255 });
    expect(parseInventionQuery({ blueprint: 'x' })).toEqual({ blueprintTypeID: undefined, outcome: undefined });
  });
});
