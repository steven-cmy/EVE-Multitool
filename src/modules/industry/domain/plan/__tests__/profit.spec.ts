import { describe, expect, it } from 'vitest';
import type { MarketStats } from '@/core/capabilities/prices/stats';
import { inventionTotalCost } from '../chain';
import { priceValues, resolvePrices } from '../../prices';
import { planUniverse } from '../pricing';
import { planCosts } from '../costs';
import { compareNode, summarizePlan, tradeRates } from '../profit';
import { resolvePlan } from '../resolve';
import { shoppingLines } from '../shopping';
import { T, fakeBook, fakeEnv, fakePrices } from './world';

describe('tradeRates', () => {
  it('Accounting 每级 −11% 销售税，Broker Relations 每级 −0.3 个百分点，档案手填优先', () => {
    const v = tradeRates(5, 5);
    expect(v.salesTax).toBeCloseTo(0.075 * 0.45, 10);
    expect(v.brokerFee).toBeCloseTo(0.015, 10);
    const zero = tradeRates(0, 0);
    expect(zero.salesTax).toBeCloseTo(0.075, 10);
    expect(zero.brokerFee).toBeCloseTo(0.03, 10);
    expect(tradeRates(5, 5, { salesTax: 0.02, brokerFee: 0 })).toEqual({ salesTax: 0.02, brokerFee: 0 });
  });
});

describe('summarizePlan', () => {
  const plan = resolvePlan({ book: fakeBook(), env: fakeEnv(), overrides: {}, targets: [{ typeID: T.ship, quantity: 10 }] });
  const prices = fakePrices();

  it('有一种成品没有售价：成本照算，整份计划不给利润，也不当成 0 收入', () => {
    const two = resolvePlan({ book: fakeBook(), env: fakeEnv(), overrides: {}, targets: [{ typeID: T.ship, quantity: 10 }, { typeID: T.component, quantity: 3 }] });
    const sale = new Map(prices);
    sale.delete(T.ship);
    const summary = summarizePlan(two, prices, sale, tradeRates(5, 5));
    expect(summary.missingProducts).toEqual([T.ship]);
    expect(summary.goodsCost).toBe(summarizePlan(two, prices, prices, tradeRates(5, 5)).goodsCost);
    expect(summary.goodsCost).toBeGreaterThan(0);
    expect(summary.profit).toBeNaN();
    expect([summary.margin, summary.perTaskHour, summary.perCriticalHour]).toEqual([undefined, undefined, undefined]);
  });

  it('黄金样例：全造 Ship ×10 的材料、任务费、收入与利润', () => {
    const summary = summarizePlan(plan, prices, prices, tradeRates(5, 5));
    // 叶子：Trit 941 × 6 + Pyerite 4 × 12
    expect(summary.materialCost).toBe(941 * 6 + 4 * 12);
    // Component 2 流程：EIV = (4×5 + 2×10) × 2 = 80，任务费 = 80 × (0.02 + 0.0025 + 0.04) = 5
    const component = plan.nodes.get(T.component)!;
    expect(component.jobPlan!.jobCost).toBeCloseTo(5, 10);
    expect(summary.jobFees).toBeCloseTo([...plan.nodes.values()].reduce((s, n) => s + (n.jobPlan?.jobCost ?? 0), 0), 10);
    expect(summary.gross).toBe(1_000_000);
    expect(summary.fees).toBeCloseTo(1_000_000 * (0.075 * 0.45 + 0.015), 6);
    expect(summary.goodsCost).toBeCloseTo(summary.totalCost - summary.surplusCost, 6);
    expect(summary.profit).toBeCloseTo(summary.netRevenue - summary.goodsCost, 6);
    expect(summary.totalCost).toBeCloseTo(summary.materialCost + summary.jobFees + summary.inventionCost, 6);
    expect(summary.inventionCost).toBe(0);
    expect(summary.margin).toBeCloseTo(summary.profit / summary.goodsCost, 10);
    expect(summary.perTaskHour).toBeCloseTo((summary.profit / plan.totalSeconds) * 3600, 6);
    expect(summary.perCriticalHour).toBeCloseTo((summary.profit / plan.criticalSeconds) * 3600, 6);
    // 一共 5 个任务：Ship 1 + Widget 1 + Component 1 …… 关键路径比总工作时间短
    expect(plan.criticalSeconds).toBeLessThanOrEqual(plan.totalSeconds);
    // Component 需要 45，两流程造 50：多的 5 个按单位造价列成余料
    expect(summary.surplus.map(({ typeID, quantity }) => ({ typeID, quantity }))).toEqual([{ typeID: T.component, quantity: 5 }]);
  });

  it('直接卖给买单不收经纪费', () => {
    const rates = tradeRates(0, 0);
    const maker = summarizePlan(plan, prices, prices, rates, { brokerApplies: true });
    const taker = summarizePlan(plan, prices, prices, rates, { brokerApplies: false });
    expect(maker.fees - taker.fees).toBeCloseTo(1_000_000 * 0.03, 6);
  });

  it('缺价格：列出缺的物品，成本、收入和利润都是未知，不按 0 算', () => {
    const partial = new Map(prices);
    partial.delete(T.pye);
    const summary = summarizePlan(plan, partial, new Map(), tradeRates(5, 5));
    expect(summary.missingMaterials).toEqual([T.pye]);
    expect(summary.missingProducts).toEqual([T.ship]);
    expect(summary.gross).toBeNaN();
    expect(summary.materialCost).toBeNaN();
    expect(summary.profit).toBeNaN();
    expect(summary.margin).toBeUndefined();
  });

  it('材料与产品价格各自独立（不同市场）', () => {
    const cheap = new Map([...prices].map(([id, price]) => [id, price / 2] as const));
    const dear = new Map([...prices].map(([id, price]) => [id, price * 2] as const));
    const a = summarizePlan(plan, cheap, dear, tradeRates(5, 5));
    expect(a.gross).toBe(2_000_000);
    expect(a.materialCost).toBe((941 * 6 + 4 * 12) / 2);
  });

  it('剩余产出不计入收入但会列出', () => {
    const p = resolvePlan({ book: fakeBook(), env: fakeEnv(), overrides: {}, targets: [{ typeID: T.component, quantity: 10 }] });
    const summary = summarizePlan(p, prices, prices, tradeRates(0, 0));
    expect(summary.surplus).toEqual([{ typeID: T.component, quantity: 15, cost: expect.closeTo((summary.totalCost * 15) / 25, 6) }]);
    expect(summary.goodsCost).toBeCloseTo((summary.totalCost * 10) / 25, 6);
    expect(summary.gross).toBe(10 * 400);
  });

  it('T2：发明成本 = 尝试次数 × (任务费 + 拷贝费 + 数据核心)，期望值', () => {
    const p = resolvePlan({ book: fakeBook(), env: fakeEnv(), overrides: {}, targets: [{ typeID: T.frigate, quantity: 10 }] });
    const use = p.inventions[0]!;
    const cost = inventionTotalCost(use, (id) => prices.get(id));
    expect(use.bpcCount).toBe(1);
    const perAttempt = use.jobFee + use.copyFee + 2 * 20_000 + 30_000;
    expect(cost.cost).toBeCloseTo(use.attempts * perAttempt, 6);
    const summary = summarizePlan(p, prices, prices, tradeRates(5, 5));
    expect(summary.inventionCost).toBeCloseTo(cost.cost, 6);
    // 发明材料（数据核心）按期望尝试数向上取整进入采购清单
    const lines = shoppingLines(p, prices);
    expect(lines.find((line) => line.typeID === T.coreA)).toMatchObject({
      quantity: Math.ceil(2 * use.attempts),
      expected: true,
    });
  });
});

describe('shopping', () => {
  it('采购清单：名称 x 数量，每行一个，按金额降序；自产的不列', () => {
    const plan = resolvePlan({
      book: fakeBook(),
      env: fakeEnv(),
      overrides: {},
      targets: [{ typeID: T.component, quantity: 25 }],
      selfSources: { [T.pye]: { unitCost: 0, perHour: 0 } },
    });
    const lines = shoppingLines(plan, fakePrices());
    expect(lines.map((l) => l.typeID)).toEqual([T.trit]);
  });
});

describe('pricing', () => {
  const stat = (buyBest: number, sellBest: number): MarketStats => {
    const side = (best: number) => ({ best, weightedAverage: best, median: best, percentile: best * 1.1, volume: 1, orderCount: 1 });
    return { typeId: 1, buy: side(buyBest), sell: side(sellBest), fetchedAt: 0 };
  };

  it('按买 / 卖单、最优 / 5% 取价；手改价优先；没有挂单的不在表里', () => {
    const stats = new Map<number, MarketStats>([
      [1, stat(10, 20)],
      [2, stat(0, 0)],
    ]);
    const priced = (...args: Parameters<typeof resolvePrices>) => priceValues(resolvePrices(...args));
    expect(priced([1, 2, 3], stats, { side: 'sell', method: 'best' }).get(1)).toBe(20);
    expect(priced([1], stats, { side: 'buy', method: 'best' }).get(1)).toBe(10);
    expect(priced([1], stats, { side: 'sell', method: 'fivePercent' }).get(1)).toBeCloseTo(22, 10);
    const table = priced([1, 2, 3], stats, { side: 'sell', method: 'best' }, { 3: 7 });
    expect([...table.keys()].sort()).toEqual([1, 3]);
    expect(table.get(3)).toBe(7);
  });

  it('宇宙 = 目标 + 全部各级材料 + 数据核心，买 / 造切换不会引入新物品', () => {
    const ids = planUniverse([T.ship, T.frigate], fakeBook());
    expect(new Set(ids)).toEqual(
      new Set([T.ship, T.component, T.widget, T.trit, T.pye, T.frigate, T.mex, T.coreA, T.coreB]),
    );
  });
});

describe('planCosts（自造造价）', () => {
  const prices = fakePrices();
  const plan = resolvePlan({ book: fakeBook(), env: fakeEnv(), overrides: {}, targets: [{ typeID: T.ship, quantity: 10 }] });

  it('自己造的组件用整批成本 ÷ 产量当单价，再带进上一级', () => {
    const { units } = planCosts(plan, prices);
    const component = plan.nodes.get(T.component)!;
    const batch = component.materials.reduce((sum, m) => sum + m.quantity * prices.get(m.typeID)!, component.jobPlan!.jobCost);
    expect(units.get(T.component)).toBeCloseTo(batch / component.produced, 10);
    const ship = plan.nodes.get(T.ship)!;
    const shipBatch = ship.materials.reduce((sum, m) => sum + m.quantity * units.get(m.typeID)!, ship.jobPlan!.jobCost);
    expect(units.get(T.ship)).toBeCloseTo(shipBatch / ship.produced, 10);
  });

  it('成品成本 + 余料 = 总花费，有库存抵扣时也成立', () => {
    for (const stock of [undefined, { [T.component]: 10, [T.trit]: 100 }]) {
      const p = resolvePlan({ book: fakeBook(), env: fakeEnv(), overrides: {}, targets: [{ typeID: T.ship, quantity: 10 }], stock });
      const summary = summarizePlan(p, prices, new Map([[T.ship, 0]]), tradeRates(5, 5));
      const spent = new Map(planCosts(p, prices).surplus.map((entry) => [entry.typeID, entry.cost]));
      expect([...spent.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(summary.surplusCost, 10);
      expect(summary.goodsCost + summary.surplusCost).toBeCloseTo(summary.totalCost, 6);
      expect(summary.goodsCost).toBeGreaterThan(0);
    }
  });

  it('材料没有价格时造价未知', () => {
    const partial = new Map(prices);
    partial.delete(T.pye);
    expect(planCosts(plan, partial).units.get(T.component)).toBeNaN();
  });
});

describe('compareNode（买 / 造对比，不做推荐）', () => {
  it('材料选了自己造时按它的造价算；多造的余料不算在内', () => {
    const recipe = fakeBook().get(T.component)!;
    const base = compareNode(fakeEnv(), recipe, 25, fakePrices());
    const half = compareNode(fakeEnv(), recipe, 25, fakePrices(), { unitOf: (id) => fakePrices().get(id)! / 2 });
    expect(half.materials).toBe(24);
    expect(compareNode(fakeEnv(), recipe, 10, fakePrices()).build).toBeCloseTo((base.build! * 10) / 25, 10);
  });

  it('造的材料按直接买计价', () => {
    const prices = fakePrices();
    const recipe = fakeBook().get(T.component)!;
    const result = compareNode(fakeEnv(), recipe, 25, prices);
    // 1 流程：Trit max(1, ceil(4×0.9 = 3.6)) = 4 × 6 + Pyerite max(1, ceil(1.8)) = 2 × 12 = 48；任务费 = (20 + 20) × 0.0625 = 2.5
    expect(result.materials).toBe(48);
    expect(result.jobFee).toBeCloseTo(2.5, 10);
    expect(result.build).toBeCloseTo(50.5, 10);
    expect(result.buy).toBe(25 * 400);
    expect(compareNode(fakeEnv(), recipe, 25, new Map()).buy).toBeUndefined();
    expect(compareNode(fakeEnv(), recipe, 25, new Map()).build).toBeUndefined();
  });
});
