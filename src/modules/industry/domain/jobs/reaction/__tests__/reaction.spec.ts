import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCC_SURCHARGE } from '@/modules/industry/domain/constants';
import {
  MAX_JOB_SECONDS,
  REACTION_FALLBACK,
  REACTION_RIGS,
  computeReaction,
  fallbackRigBonus,
  maxRunsPerJob,
  planReactionChain,
  reactionBlocked,
  reactionKindOfGroup,
  reactionMaterialQuantity,
  reactionProfit,
  reactionSlots,
  reactionTimeSeconds,
  rigFactors,
  skillTimeFactor,
  splitRuns,
  type ReactionParams,
  type ReactionRecipe,
} from '../reaction';

/** 夹具 05：游戏截图 2026-12-02，Steven 提供（C3-FTM Acid，Oijanen 的 Athanor） */
const fixture = JSON.parse(readFileSync(join(process.cwd(), 'src/modules/industry/domain/__tests__/fixtures/industry/05-reaction-c3ftm-oijanen.json'), 'utf8')) as {
  hardChecks: { materials: Record<string, number>; jobCost: { total: number; eivAtFixtureDate: number; costIndexAtFixtureDate: number; tolerancePercent: number } };
  facility: { taxPercent: number };
};

const rig = (typeID: number) => fallbackRigBonus(REACTION_RIGS.find((def) => def.typeID === typeID)!);
const HYB_MAT_I = rig(46490);
const HYB_TIME_I = rig(46488);
const COMP_MAT_I = rig(46486);
const L_I = rig(46496);

const c3ftm: ReactionRecipe = {
  blueprintTypeID: 46165,
  productTypeID: 30311,
  outputQuantity: 100,
  baseTimeSeconds: 10800,
  materials: [
    { typeID: 4247, quantity: 5 },
    { typeID: 40, quantity: 80 },
    { typeID: 30374, quantity: 100 },
    { typeID: 30378, quantity: 100 },
  ],
  kind: reactionKindOfGroup(1889),
  maxProductionLimit: 1000,
};

/** 构造的调整价：只要求加起来等于夹具当天的 EIV 5,814,423（真实 adjusted_price 当天值没有保存） */
const eiv05 = fixture.hardChecks.jobCost.eivAtFixtureDate;
const prices05 = new Map<number, number>([
  [4247, 500],
  [40, 1000],
  [30374, 28_000],
  [30378, (eiv05 - 5 * 500 - 80 * 1000 - 100 * 28_000) / 100],
]);

const base = (over: Partial<ReactionParams> = {}): ReactionParams => ({
  reactionsLevel: 0,
  structureTime: 1,
  rigs: [],
  security: 'low',
  costIndex: 0.0495,
  facilityTax: 0.025,
  sccSurcharge: SCC_SURCHARGE,
  adjustedPrices: prices05,
  ...over,
});

describe('夹具 05：C3-FTM Acid（Oijanen，Athanor，低安 0.4）', () => {
  it('材料数量 = 蓝图基础量（该配方是 Hybrid，截图弹窗的 −2% 属 Composite 改装件）', () => {
    const result = computeReaction(c3ftm, 1, base());
    const shown = fixture.hardChecks.materials;
    expect(Object.fromEntries(result.materials.map((m) => [m.typeID, m.quantity]))).toEqual({
      4247: shown['4247'],
      40: shown['40'],
      30374: shown['30374'],
      30378: shown['30378'],
    });
  });

  it('同一个设施里 Composite 改装件对 Hybrid 配方不生效', () => {
    expect(rigFactors([COMP_MAT_I], 'hybrid', 'low')).toEqual({ material: 1, time: 1 });
    expect(rigFactors([COMP_MAT_I], 'composite', 'low').material).toBeCloseTo(0.98, 10);
  });

  it('任务费在夹具容差内（EIV 与指数固定，不请求 ESI）', () => {
    const check = fixture.hardChecks.jobCost;
    const result = computeReaction(c3ftm, 1, base({ costIndex: check.costIndexAtFixtureDate, facilityTax: fixture.facility.taxPercent / 100 }));
    expect(result.eiv).toBeCloseTo(eiv05, 6);
    expect(Math.abs(result.jobCost - check.total) / check.total).toBeLessThan(check.tolerancePercent / 100);
  });

  it('ESI 当天的反应指数 0.0496 也在容差内', () => {
    const check = fixture.hardChecks.jobCost;
    const result = computeReaction(c3ftm, 1, base({ costIndex: 0.0496 }));
    expect(Math.abs(result.jobCost - check.total) / check.total).toBeLessThan(check.tolerancePercent / 100);
  });

  it('无技能无加成时 1 流程耗时 = 基础 10800 秒，最大流程数 240（= 30 天）', () => {
    const result = computeReaction(c3ftm, 1, base());
    expect(result.timeSeconds).toBe(10800);
    expect(maxRunsPerJob(10800, 1000)).toBe(240);
    expect(MAX_JOB_SECONDS).toBe(240 * 10800);
  });
});

describe('材料取整（先乘系数，最后 ceil，且每流程至少 1 个）', () => {
  it('手算：低安 Hybrid 材料 I，1 流程 → 5/79/98/98；10 流程 → 49/784/980/980', () => {
    const factor = rigFactors([HYB_MAT_I], 'hybrid', 'low').material;
    expect(factor).toBeCloseTo(0.98, 10);
    const one = computeReaction(c3ftm, 1, base({ rigs: [HYB_MAT_I] })).materials.map((m) => m.quantity);
    expect(one).toEqual([5, 79, 98, 98]);
    const ten = computeReaction(c3ftm, 10, base({ rigs: [HYB_MAT_I] })).materials.map((m) => m.quantity);
    expect(ten).toEqual([49, 784, 980, 980]);
  });

  it('零安的安全系数是 1.1：加成 −2.2%，1 流程 → 5/79/98/98', () => {
    const factor = rigFactors([HYB_MAT_I], 'hybrid', 'null').material;
    expect(factor).toBeCloseTo(0.978, 10);
    expect(computeReaction(c3ftm, 1, base({ rigs: [HYB_MAT_I], security: 'null' })).materials.map((m) => m.quantity)).toEqual([5, 79, 98, 98]);
  });

  it('浮点误差：28511.999999 先保留两位再取整，不会多出 1', () => {
    expect(reactionMaterialQuantity(1, 28512, 1)).toBe(28512);
    expect(reactionMaterialQuantity(3, 7, 0.9 + 0.08 + 0.02)).toBe(21);
  });

  it('每流程至少 1 个：1 个/流程、100 流程、−2% 仍需要 100', () => {
    expect(reactionMaterialQuantity(1, 100, 0.98)).toBe(100);
  });

  it('取整在整个任务上做，不是每流程单独做（10 流程比 10 个单流程省）', () => {
    const single = reactionMaterialQuantity(80, 1, 0.98);
    expect(reactionMaterialQuantity(80, 10, 0.98)).toBeLessThan(single * 10);
  });

  it('同类型多个改装件系数相乘；L-Set 覆盖三种类型', () => {
    const both = rigFactors([HYB_MAT_I, L_I], 'hybrid', 'low').material;
    expect(both).toBeCloseTo(0.98 * 0.98, 10);
    for (const kind of ['composite', 'hybrid', 'biochemical'] as const) {
      expect(rigFactors([L_I], kind, 'low').time).toBeCloseTo(0.8, 10);
    }
  });

  it('未知反应类型不吃改装件加成；高安不能运行', () => {
    expect(rigFactors([L_I], undefined, 'low')).toEqual({ material: 1, time: 1 });
    expect(reactionKindOfGroup(4097)).toBe('biochemical');
    expect(reactionKindOfGroup(9999)).toBeUndefined();
    expect(reactionBlocked(0.5)).toBe(true);
    expect(reactionBlocked(0.4)).toBe(false);
    expect(reactionBlocked(-0.3)).toBe(false);
  });
});

describe('时间、槽位、拆分', () => {
  it('手算：Reactions V × Tatara 0.75 × 时间改装件 T1（低安 −20%）= 10800 × 0.8 × 0.75 × 0.8 = 5184', () => {
    const result = computeReaction(c3ftm, 1, base({ reactionsLevel: 5, structureTime: REACTION_FALLBACK.structureTime.tatara, rigs: [HYB_TIME_I] }));
    expect(result.timeSeconds).toBe(5184);
    expect(skillTimeFactor(5)).toBeCloseTo(0.8, 10);
  });

  it('时间四舍五入到秒', () => {
    expect(reactionTimeSeconds({ baseTimeSeconds: 10801, runs: 1, reactionsLevel: 5, structureTime: 1, rigTime: 1 })).toBe(8641);
  });

  it('槽位 = 1 + Mass + Advanced Mass，最多 11', () => {
    expect(reactionSlots(0, 0)).toBe(1);
    expect(reactionSlots(5, 5)).toBe(11);
  });

  it('单任务最大流程数与拆分', () => {
    expect(maxRunsPerJob(5184, 1000)).toBe(500);
    expect(maxRunsPerJob(5184, 300)).toBe(300);
    expect(splitRuns(1000, 240)).toEqual([240, 240, 240, 240, 40]);
    expect(splitRuns(0, 240)).toEqual([]);
  });
});

describe('利润', () => {
  it('净利 = 收入 ×（1 − 销售税 − 经纪费）− 材料 − 任务费；ISK/小时按耗时', () => {
    const profit = reactionProfit({ revenue: 1_000_000, materialCost: 600_000, jobFee: 50_000, salesTaxPercent: 7.5, brokerPercent: 3, seconds: 7200 });
    expect(profit.net).toBeCloseTo(895_000 - 650_000, 6);
    expect(profit.perHour).toBeCloseTo(245_000 / 2, 6);
    expect(profit.margin).toBeCloseTo(245_000 / 650_000, 10);
  });
});

describe('多级反应链', () => {
  const recipe = (productTypeID: number, outputQuantity: number, materials: [number, number][], kind: ReactionRecipe['kind'] = 'composite'): ReactionRecipe => ({
    blueprintTypeID: productTypeID + 1000,
    productTypeID,
    outputQuantity,
    baseTimeSeconds: 3600,
    materials: materials.map(([typeID, quantity]) => ({ typeID, quantity })),
    kind,
  });
  // 钻石：T（10000/流程）= X + Y；X（200/流程）= Z + R1；Y（200/流程）= Z + R2；Z（200/流程）= R3 + R4；全部用 100 / 种
  const recipes = new Map<number, ReactionRecipe>([
    [1, recipe(1, 10_000, [[2, 100], [3, 100]])],
    [2, recipe(2, 200, [[4, 100], [11, 100]])],
    [3, recipe(3, 200, [[4, 100], [12, 100]])],
    [4, recipe(4, 200, [[13, 100], [14, 100]])],
  ]);
  const plain = base({ adjustedPrices: new Map([[11, 1], [12, 1], [13, 1], [14, 1], [2, 1], [3, 1], [4, 1]]) });

  it('钻石结构：共用的中间产物先汇总再算流程数', () => {
    const chain = planReactionChain(1, 3, recipes, plain)!;
    const run = (id: number) => chain.stages.find((s) => s.recipe.productTypeID === id)!;
    expect(chain.stages.map((s) => [s.recipe.productTypeID, s.level, s.runs])).toEqual([
      [1, 0, 3],
      [2, 1, 2], // 需要 300 → ceil(300/200)=2
      [3, 1, 2],
      [4, 2, 2], // X 与 Y 各 2 流程 × 100 = 400 → ceil(400/200) = 2
    ]);
    expect(run(4).consumed).toBe(400);
    expect(run(4).surplus).toBe(0);
    expect(run(2).surplus).toBe(100);
    expect(Object.fromEntries(chain.raw)).toEqual({ 11: 200, 12: 200, 13: 200, 14: 200 });
    expect(chain.stages[0]!.surplus).toBe(30_000);
  });

  it('改装件系数逐级取整：B 3 流程 × 100 × 0.98 = 294 → A 2 流程，A 的原料 2 × 100 × 0.98 = 196', () => {
    const chain = planReactionChain(1, 3, new Map([[1, recipes.get(1)!], [2, recipes.get(2)!], [3, recipes.get(3)!], [4, recipes.get(4)!]]), { ...plain, rigs: [COMP_MAT_I] })!;
    const stage1 = chain.stages[0]!;
    expect(stage1.result.materials.map((m) => m.quantity)).toEqual([294, 294]);
    expect(chain.stages.find((s) => s.recipe.productTypeID === 2)!.runs).toBe(2);
    expect(chain.stages.find((s) => s.recipe.productTypeID === 2)!.result.materials.map((m) => m.quantity)).toEqual([196, 196]);
  });

  it('buy 集合里的材料不再展开，算外购', () => {
    const chain = planReactionChain(1, 1, recipes, plain, { buy: new Set([2, 3]) })!;
    expect(chain.stages.length).toBe(1);
    expect(Object.fromEntries(chain.raw)).toEqual({ 2: 100, 3: 100 });
  });

  it('没有配方的产物返回 undefined；总任务费 = 各级之和，最短墙钟 = 各层最长任务之和', () => {
    expect(planReactionChain(999, 1, recipes, plain)).toBeUndefined();
    const chain = planReactionChain(1, 3, recipes, plain)!;
    expect(chain.fee).toBeCloseTo(chain.stages.reduce((sum, s) => sum + s.result.jobCost, 0), 10);
    expect(chain.slotSeconds).toBe(3600 * 3 + 3600 * 2 * 3);
    expect(chain.criticalSeconds).toBe(3600 * 3 + 3600 * 2 + 3600 * 2);
  });
});
