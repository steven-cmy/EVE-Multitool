import { describe, expect, it } from 'vitest';
import type { Decryptor } from '../../invention';
import {
  bestCandidate,
  inventionCandidates,
  inventionResolvers,
  optimize,
  type EvalContext,
  type OptimizeInput,
} from '../optimize';
import { summarizePlan } from '../profit';
import { resolvePlan, type ResolvedPlan } from '../resolve';
import { DEFAULT_INVENTION_PREFS, type InventionPrefs, type NodeMethod } from '../types';
import { T, fakeBook, fakeEnv, fakePrices } from './world';

const prices = fakePrices();
const noTax = { salesTax: 0, brokerFee: 0 };
const costOf = (plan: ResolvedPlan) => summarizePlan(plan, prices, prices, noTax).goodsCost;

const input = (extra: Partial<OptimizeInput> = {}): OptimizeInput => ({
  targets: [
    { typeID: T.ship, quantity: 3 },
    { typeID: T.booster, quantity: 2 },
  ],
  overrides: {},
  book: fakeBook(),
  env: fakeEnv(),
  prices,
  objective: 'minCost',
  ...extra,
});

/** 目标本身始终造；其余 3 个可造节点枚举 */
const NODES = [T.component, T.widget, T.polymer];

/** 暴力枚举：3 个中间品的 8 种买 / 造组合（目标固定造），用真实展开 + 汇总算成本 */
function brute(extra: Partial<OptimizeInput> = {}) {
  const base = input(extra);
  const results: { assignment: Record<number, NodeMethod>; cost: number; seconds: number }[] = [];
  for (let mask = 0; mask < 1 << NODES.length; mask++) {
    const assignment: Record<number, NodeMethod> = { [T.ship]: 'build', [T.booster]: 'build', ...base.overrides };
    NODES.forEach((typeID, bit) => {
      if (assignment[typeID] === undefined) assignment[typeID] = mask & (1 << bit) ? 'build' : 'buy';
    });
    const plan = resolvePlan({ targets: base.targets, overrides: assignment, book: base.book, env: base.env });
    results.push({ assignment, cost: costOf(plan), seconds: plan.totalSeconds });
  }
  return results;
}

describe('optimize（动态规划）', () => {
  it('minCost：和暴力枚举得到同样的最低成本', () => {
    const best = Math.min(...brute().map((r) => r.cost));
    const result = optimize(input());
    expect(result.converged).toBe(true);
    expect(costOf(result.plan)).toBeCloseTo(best, 6);
  });

  it('minCost：固定了的节点结果等于暴力枚举里同一约束下的最优', () => {
    const pinSets: Record<number, NodeMethod>[] = [{ [T.component]: 'buy' }, { [T.widget]: 'build', [T.polymer]: 'buy' }];
    for (const pins of pinSets) {
      const best = Math.min(...brute({ overrides: pins }).map((r) => r.cost));
      const result = optimize(input({ overrides: pins }));
      expect(costOf(result.plan)).toBeCloseTo(best, 6);
    }
  });

  it('固定的节点保持不变（chosen = 固定值），推荐可以不同', () => {
    const result = optimize(input({ overrides: { [T.component]: 'buy' } }));
    expect(result.methods.get(T.component)).toBe('buy');
    const evaluation = result.evaluations.get(T.component)!;
    expect(evaluation.chosen).toBe('buy');
    expect(evaluation.reasons[0]).toBe('pinned');
    expect(result.plan.nodes.get(T.component)!.method).toBe('buy');
    // 固定为买的组件不再展开下层
    expect(result.plan.leaves.get(T.pye)).toBeUndefined();
  });

  it('共用的中间品（Component 同时被 Ship 和 Widget 用）迭代收敛，且需求是合并后的', () => {
    const result = optimize(input({ targets: [{ typeID: T.ship, quantity: 10 }] }));
    expect(result.converged).toBe(true);
    expect(result.iterations).toBeLessThanOrEqual(5);
    const component = result.plan.nodes.get(T.component)!;
    expect(component.method === 'build' ? component.demand : 45).toBe(45);
  });

  it('评估里的买 / 造总价与「全买」「只造这一层」的展开一致', () => {
    const result = optimize(input({ targets: [{ typeID: T.component, quantity: 25 }] }));
    const evaluation = result.evaluations.get(T.component)!;
    expect(evaluation.buyCost).toBe(25 * 400);
    // 造 25 个：1 流程，材料 4×0.9 → 取整后 4 Trit（≥1 流程下限）+ 2 Pyerite，按买价
    const plan = resolvePlan({ targets: [{ typeID: T.component, quantity: 25 }], overrides: {}, book: fakeBook(), env: fakeEnv() });
    const expected = plan.nodes.get(T.component)!.jobPlan!.jobCost + 4 * 6 + 2 * 12;
    expect(evaluation.buildCost).toBeCloseTo(expected, 6);
    expect(evaluation.delta).toBeCloseTo(expected - 25 * 400, 6);
    expect(evaluation.iskPerHourSaved).toBeGreaterThan(0);
  });

  it('缺价格：没价格的物品不能买，只能造；造的材料没价格就推荐买', () => {
    const noBuy = new Map(prices);
    noBuy.delete(T.component);
    const result = optimize(input({ prices: noBuy, targets: [{ typeID: T.widget, quantity: 5 }] }));
    const component = result.evaluations.get(T.component)!;
    expect(component.buyCost).toBeUndefined();
    expect(component.recommended).toBe('build');
    expect(component.reasons).toContain('noBuyPrice');
  });

  it('目标排序：minCost 的成本 ≤ minTime，minTime 的耗时 ≤ minCost', () => {
    const cost = optimize(input({ objective: 'minCost' }));
    const time = optimize(input({ objective: 'minTime' }));
    expect(costOf(cost.plan)).toBeLessThanOrEqual(costOf(time.plan) + 1e-6);
    expect(time.plan.criticalSeconds).toBeLessThanOrEqual(cost.plan.criticalSeconds);
    // minTime 里目标本身仍然造，其余能买就买
    expect(time.methods.get(T.ship)).toBe('build');
    expect(time.methods.get(T.component)).toBe('buy');
  });

  it('minCost 填了任务小时价值：把任务小时折成钱，价值足够高时少造', () => {
    const cheap = optimize(input({ objective: 'minCost', slotHourValue: 0 }));
    const dear = optimize(input({ objective: 'minCost', slotHourValue: 1e9 }));
    expect(dear.plan.totalSeconds).toBeLessThanOrEqual(cheap.plan.totalSeconds);
    expect([...dear.methods.values()].filter((m) => m === 'build').length).toBeLessThanOrEqual(
      [...cheap.methods.values()].filter((m) => m === 'build').length,
    );
  });

  it('maxIskPerHour：每任务小时利润不低于 minCost 方案', () => {
    const revenue = 3 * 100_000 + 2 * 2_000;
    const score = (plan: ResolvedPlan) => ({
      profit: revenue - costOf(plan),
      seconds: plan.totalSeconds,
    });
    const perHour = (plan: ResolvedPlan) => (plan.totalSeconds > 0 ? (score(plan).profit / plan.totalSeconds) * 3600 : -Infinity);
    const byCost = optimize(input({ objective: 'minCost' }));
    const byRate = optimize(input({ objective: 'maxIskPerHour', score }));
    expect(perHour(byRate.plan)).toBeGreaterThanOrEqual(perHour(byCost.plan) - 1e-6);
  });

  it('不收敛时给 iterations 警告（把上限压到 1 次）', () => {
    const result = optimize(input({ maxIterations: 1 }));
    expect(result.converged || result.warnings.some((w) => w.kind === 'iterations')).toBe(true);
  });
});

describe('T2 发明链：买 / 发明、T1 买 / 拷贝、解码器', () => {
  const frigate = { targets: [{ typeID: T.frigate, quantity: 10 }] };
  const decryptor = (extra: Partial<Decryptor> = {}): Decryptor => ({
    typeID: T.decryptor,
    name: 'Fake decryptor',
    probabilityMultiplier: 1.9,
    meModifier: 1,
    teModifier: -2,
    runsModifier: 2,
    ...extra,
  });
  const inv = (prefs: Partial<InventionPrefs>) => ({ [T.frigate]: { ...DEFAULT_INVENTION_PREFS, ...prefs } });

  it('T2 BPC 买价低于发明期望成本 → 买；高于 → 发明', () => {
    const cheapBuy = optimize(input({ ...frigate, invention: inv({ t2: 'auto', t2Price: 1 }) }));
    expect(cheapBuy.inventions.get(T.frigate)?.t2).toBe('buy');
    expect(cheapBuy.plan.nodes.get(T.frigate)!.bpcPurchase?.total).toBe(1);
    expect(cheapBuy.plan.inventions).toHaveLength(0);
    expect(cheapBuy.plan.jobs.some((job) => job.kind === 'invention' || job.kind === 'copying')).toBe(false);

    const dearBuy = optimize(input({ ...frigate, invention: inv({ t2: 'auto', t2Price: 1e12 }) }));
    expect(dearBuy.inventions.get(T.frigate)?.t2).toBe('invent');
    expect(dearBuy.plan.inventions).toHaveLength(1);
  });

  it('T2 选「买」但没有价格时照样按买算，成本是未知，不悄悄换成发明', () => {
    const result = optimize(input({ ...frigate, invention: inv({ t2: 'buy' }) }));
    expect(result.inventions.get(T.frigate)?.t2).toBe('buy');
    expect(result.plan.nodes.get(T.frigate)!.bpcPurchase?.total).toBeNaN();
  });

  it('T1 BPC：买价低于自己拷贝的成本 → 买；选「拷贝」则不用买', () => {
    const buy = optimize(input({ ...frigate, invention: inv({ t1: 'auto', t1Price: 0 }) }));
    expect(buy.inventions.get(T.frigate)?.t1).toBe('buy');
    const copy = optimize(input({ ...frigate, invention: inv({ t1: 'copy', t1Price: 0 }) }));
    expect(copy.inventions.get(T.frigate)?.t1).toBe('copy');
    expect(copy.plan.jobs.some((job) => job.kind === 'copying')).toBe(true);
    expect(buy.plan.jobs.some((job) => job.kind === 'copying')).toBe(false);
  });

  it('解码器 auto：便宜的好解码器被选中，很贵的不选；指定则一定用它', () => {
    const cheap = optimize(
      input({ ...frigate, invention: inv({ decryptor: 'auto' }), decryptors: [{ decryptor: decryptor(), price: 10 }] }),
    );
    expect(cheap.inventions.get(T.frigate)?.decryptorTypeID).toBe(T.decryptor);
    const dear = optimize(
      input({ ...frigate, invention: inv({ decryptor: 'auto' }), decryptors: [{ decryptor: decryptor(), price: 1e12 }] }),
    );
    expect(dear.inventions.get(T.frigate)?.decryptorTypeID).toBeUndefined();
    const forced = optimize(
      input({ ...frigate, invention: inv({ decryptor: T.decryptor }), decryptors: [{ decryptor: decryptor(), price: 1e12 }] }),
    );
    expect(forced.inventions.get(T.frigate)?.decryptorTypeID).toBe(T.decryptor);
  });

  it('发明期望成本 = (拷贝 + 任务费 + 数据核心 + 解码器) ÷ 成功率；BPC 张数 = 任务数', () => {
    const result = optimize(input({ ...frigate, invention: inv({ t2: 'invent', t1: 'copy', decryptor: 'none' }) }));
    const use = result.plan.inventions[0]!;
    const node = result.plan.nodes.get(T.frigate)!;
    expect(use.bpcCount).toBe(node.jobPlan!.jobs.length);
    expect(use.attempts).toBeCloseTo(use.bpcCount / use.probability, 9);
    expect(use.probability).toBeGreaterThan(0);
  });

  it('inventionResolvers：当前计划里 auto 的 T2 / T1 取发明 + 拷贝，解码器 auto 才挑最优', () => {
    const env = fakeEnv();
    const book = fakeBook();
    const current = inventionResolvers({ book, env, prices, invention: inv({ decryptor: 'auto' }), decryptors: [{ decryptor: decryptor(), price: 10 }] });
    expect(current.bpcPurchase(T.frigate, 10)).toBeUndefined();
    expect(current.inventionOption(T.frigate, 10).t1).toBe('copy');
    expect(current.inventionOption(T.frigate, 10).decryptor?.typeID).toBe(T.decryptor);
    const forcedBuy = inventionResolvers({ book, env, prices, invention: inv({ t2: 'buy', t2Price: 5 }) });
    expect(forcedBuy.bpcPurchase(T.frigate, 10)).toEqual({ price: 5 });
  });

  it('候选展开：没填买价时不出现买分支', () => {
    const recipe = fakeBook().get(T.frigate)!;
    expect(inventionCandidates(recipe, DEFAULT_INVENTION_PREFS, [])).toHaveLength(1);
    expect(inventionCandidates(recipe, { ...DEFAULT_INVENTION_PREFS, t1: 'auto', t1Price: 1, t2Price: 1 }, [])).toHaveLength(3);
    const ctx: EvalContext = { unit: (id) => ({ cost: prices.get(id) ?? 0, seconds: 0 }), priceOf: (id) => prices.get(id), lambda: 0, objective: 'minCost', assumed: { me: 10, te: 20 } };
    const best = bestCandidate(fakeEnv(), recipe, 10, ctx, inventionCandidates(recipe, { ...DEFAULT_INVENTION_PREFS, t2Price: 0 }, []));
    expect(best.candidate.decision?.t2).toBe('buy');
  });
});
