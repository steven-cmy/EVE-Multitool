import { describe, expect, it } from 'vitest';
import type { MarketStats } from '@/core/capabilities/prices/stats';
import { inventionTotalCost } from '../chain';
import { priceValues, resolvePrices } from '../../prices';
import { planUniverse } from '../pricing';
import { compareNode, summarizePlan, tradeRates } from '../profit';
import { resolvePlan } from '../resolve';
import { shoppingLines, shoppingText } from '../shopping';
import { T, fakeBook, fakeEnv, fakePrices } from './world';

const names: Record<number, string> = { [T.trit]: 'Tritanium', [T.pye]: 'Pyerite', [T.mex]: 'Mexallon', [T.gas]: 'Gas' };
const nameOf = (id: number) => names[id] ?? String(id);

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
    expect(summary.profit).toBeCloseTo(summary.netRevenue - summary.totalCost, 6);
    expect(summary.totalCost).toBeCloseTo(summary.materialCost + summary.jobFees + summary.inventionCost, 6);
    expect(summary.inventionCost).toBe(0);
    expect(summary.margin).toBeCloseTo(summary.profit / summary.totalCost, 10);
    expect(summary.perTaskHour).toBeCloseTo((summary.profit / plan.totalSeconds) * 3600, 6);
    expect(summary.perCriticalHour).toBeCloseTo((summary.profit / plan.criticalSeconds) * 3600, 6);
    // 一共 5 个任务：Ship 1 + Widget 1 + Component 1 …… 关键路径比总工作时间短
    expect(plan.criticalSeconds).toBeLessThanOrEqual(plan.totalSeconds);
    expect(summary.surplus).toEqual([]);
  });

  it('直接卖给买单不收经纪费', () => {
    const rates = tradeRates(0, 0);
    const maker = summarizePlan(plan, prices, prices, rates, { brokerApplies: true });
    const taker = summarizePlan(plan, prices, prices, rates, { brokerApplies: false });
    expect(maker.fees - taker.fees).toBeCloseTo(1_000_000 * 0.03, 6);
  });

  it('缺价格：材料缺价不计入成本并列出，产品缺价收入为 0', () => {
    const partial = new Map(prices);
    partial.delete(T.pye);
    const summary = summarizePlan(plan, partial, new Map(), tradeRates(5, 5));
    expect(summary.missingMaterials).toEqual([T.pye]);
    expect(summary.missingProducts).toEqual([T.ship]);
    expect(summary.gross).toBe(0);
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
    expect(summary.surplus).toEqual([{ typeID: T.component, quantity: 15 }]);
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
    expect(shoppingText(lines, nameOf)).toBe(`Tritanium x ${lines[0]!.quantity}`);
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

describe('compareNode（一层买 / 造对比，不做推荐）', () => {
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
