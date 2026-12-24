import { describe, expect, it } from 'vitest';
import { assignJobs, type CrewMember } from '../assign';
import { costBreakdown, partsTotal } from '../breakdown';
import { defaultLeg, planFreight, planTransport, type FreightSites, type LegContext, type LegSettings } from '../freight';
import { summarizePlan } from '../profit';
import { resolvePlan, type PlanTarget } from '../resolve';
import { boardOf, finishStep, parseRun, startStep, type PlanRun } from '../run';
import { leftoversOf, runTotals, unusedPile } from '../runStock';
import { buildSteps, openLinks, pileLedger, startRun, stockCargo, withArrivals } from '../runSteps';
import { enoughFactor, surplusLasts, type ScaleRow } from '../scale';
import { shoppingLines } from '../shopping';
import { parsePlanState } from '../state';
import { deposit, parsePile, pileTotal, pileUse, setPileItem, stockWithPile, withdraw, withPileFreight, type PileItem } from '../stockpile';
import { T, fakeBook, fakeEnv, fakePrices } from './world';

const [HOME, DEPOT] = [2, 3];
const NOW = Date.UTC(2026, 0, 1);
const book = fakeBook();
const env = fakeEnv();
const prices = fakePrices();
const volumes = new Map<number, number>([...prices.keys()].map((id) => [id, 2]));
const member: CrewMember = { id: 'me', name: 'me', level: () => 5, env, slots: { manufacturing: 10, science: 10, reaction: 10 }, running: [] };
const courier: LegSettings = { ...defaultLeg(), mode: 'courier', courier: { perM3: 100, collateralPercent: 0, days: 2 } };
const rates = { salesTax: 0, brokerFee: 0 };

/** 和计划页一样把囤货算进一份计划 */
function planWith(targets: PlanTarget[], items: PileItem[], options: { place?: number; legs?: Record<string, LegSettings>; build?: number[]; stock?: Record<number, number> } = {}) {
  const place = options.place ?? HOME;
  const legs = options.legs ?? {};
  const sites: FreightSites = { materials: HOME, engineering: HOME, reaction: HOME, products: HOME, stockpile: place };
  const have = new Map(items.filter((item) => item.place === place).map((item) => [item.typeID, item.quantity]));
  const plan = resolvePlan({
    book,
    env,
    targets,
    overrides: Object.fromEntries((options.build ?? []).map((typeID) => [typeID, 'build' as const])),
    autoMethod: (typeID) => (targets.some((target) => target.typeID === typeID) ? 'build' : 'buy'),
    stock: stockWithPile(options.stock, {}, have),
    onHand: have.size ? have : undefined,
  });
  const used = pileUse(plan, place, items, prices);
  const ledger = used && pileLedger(plan, used);
  const extra = ledger && stockCargo(plan, sites, ledger, []);
  const freightInput = { sites, state: { legs }, volumes, materialPrices: prices, productPrices: prices, contexts: new Map<string, LegContext>(), extra };
  const freight = planFreight(plan, freightInput);
  const pile = withPileFreight(used, freight.stock);
  const summary = summarizePlan(plan, prices, prices, rates, { brokerApplies: false, freight, pile });
  const base = planTransport(plan, freight, sites);
  const transport = ledger && extra ? withArrivals(base, plan, freight, sites, ledger, extra, NOW) : base;
  const assignment = assignJobs({ plan, book, members: [member], transport });
  const start = (): PlanRun =>
    startRun(
      buildSteps({
        plan,
        freight,
        sites,
        freightInput,
        assignment,
        shopping: shoppingLines(plan, prices),
        targets,
        delivered: assignment.makespan,
        netPrice: (typeID) => prices.get(typeID),
        now: NOW,
        revision: 0,
      }),
      plan,
      sites,
      openLinks(sites, (key) => legs[key]?.mode ?? 'none'),
      NOW,
      pile,
    );
  return { plan, pile, freight, summary, assignment, start };
}
const finishAll = (run: PlanRun) => {
  let current = run;
  for (let guard = 0; guard < 200; guard += 1) {
    const { ready, doing } = boardOf(current);
    const next = doing[0] ?? ready[0];
    if (!next) break;
    current = finishStep(current, next.id, NOW);
  }
  return current;
};
const ship: PlanTarget[] = [{ typeID: T.ship, quantity: 10 }];
const components = (quantity: number, cost?: number, place = HOME): PileItem => ({ place, typeID: T.component, quantity, cost });

describe('囤货记录', () => {
  it('同一地点的同一种物品合成一条，成本按平均算', () => {
    const pile = deposit([components(10, 1000)], [components(30, 1000), components(5, 50, DEPOT)]);
    expect(pile).toEqual([components(40, 2000), components(5, 50, DEPOT)]);
    expect(withdraw(pile, [components(10)])).toEqual([components(30, 1500), components(5, 50, DEPOT)]);
    expect(withdraw(pile, [components(100)])).toEqual([components(5, 50, DEPOT)]);
  });
  it('有一边不知道成本，合起来也不知道，不按 0 算', () => {
    expect(deposit([components(10, 1000)], [components(10)])[0]!.cost).toBeUndefined();
  });
  it('可以直接改和删；坏掉的存档只丢掉坏的那条', () => {
    expect(setPileItem([components(10, 1000)], components(3, 90))).toEqual([components(3, 90)]);
    expect(setPileItem([components(10, 1000)], components(0))).toEqual([]);
    expect(parsePile([components(10, 1000), { place: HOME, typeID: 'x', quantity: 1 }, null, components(0)])).toEqual([components(10, 1000)]);
  });
  it('角色资产里已经有的不重复算', () => {
    const pile = new Map([[T.component, 40]]);
    expect(stockWithPile({ [T.component]: 100 }, { [T.component]: 100 }, pile)).toEqual({ [T.component]: 100 });
    expect(stockWithPile({ [T.component]: 30 }, { [T.component]: 30 }, pile)).toEqual({ [T.component]: 40 });
    expect(stockWithPile(undefined, {}, pile)).toEqual({ [T.component]: 40 });
    expect(stockWithPile(undefined, {}, new Map())).toBeUndefined();
  });
  it('以前保存的计划默认先用囤货', () => {
    expect(parsePlanState({ targets: [] }).stock).toMatchObject({ usePile: true, pilePlace: undefined });
    expect(parsePlanState({ stock: { usePile: false, pilePlace: DEPOT } }).stock).toMatchObject({ usePile: false, pilePlace: DEPOT });
  });
});

describe('计划用囤货', () => {
  const item = components(20, 2000);
  it('先用囤货，成本按入库的算', () => {
    const without = planWith(ship, []);
    const { plan, pile, summary } = planWith(ship, [item]);
    expect(plan.nodes.get(T.component)!.fromStock).toBe(20);
    expect([...pileTotal(pile!)]).toEqual([[T.component, 20]]);
    // 20 个组件原来要花 400 一个去买，现在按 100 一个算
    expect(summary.stockCost).toBe(2000);
    expect(summary.profit - without.summary.profit).toBeCloseTo(20 * 300, 6);
  });
  it('没填成本的按现在的材料价估', () => {
    expect(planWith(ship, [components(20)]).summary.stockCost).toBe(20 * 400);
  });
  it('别的地点的不算', () => {
    expect(planWith(ship, [components(20, 2000, DEPOT)]).pile).toBeUndefined();
  });
  it('囤货不在生产地点：要运，运费算进成本，没到不能开工', () => {
    const legs = { [`move:${DEPOT}:${HOME}`]: courier };
    const { freight, summary, plan, pile, assignment } = planWith(ship, [components(20, 2000, DEPOT)], { place: DEPOT, legs });
    expect(freight.legs.map((leg) => leg.key)).toEqual([`move:${DEPOT}:${HOME}`]);
    expect(summary.freightIn).toBeCloseTo(20 * 2 * 100, 6);
    expect(partsTotal(costBreakdown(plan, prices, freight, pile).of().parts)).toBeCloseTo(summary.goodsCost, 4);
    expect(assignment.makespan).toBeGreaterThan(2 * 24 * 3600);
  });
  it.each([
    ['买的组件', ship, [item], {}],
    ['自己造的组件抵掉一部分', ship, [item, { place: HOME, typeID: T.trit, quantity: 50, cost: 100 }], { build: [T.component, T.widget] }],
    ['发明材料', [{ typeID: T.frigate, quantity: 20 }], [{ place: HOME, typeID: T.coreA, quantity: 5, cost: 5000 }], {}],
  ] as [string, PlanTarget[], PileItem[], { build?: number[] }][])('成本构成各类加起来等于成品成本：%s', (_, targets, items, options) => {
    const { plan, freight, pile, summary } = planWith(targets, items, options);
    expect(pile).toBeDefined();
    expect(partsTotal(costBreakdown(plan, prices, freight, pile).of().parts)).toBeCloseTo(summary.goodsCost, 4);
  });
});

describe('执行和入库', () => {
  const options = { build: [T.component, T.widget] };
  it('开始执行后的利润和规划时一样，用掉的囤货按入库成本算', () => {
    const { start, summary } = planWith(ship, [components(20, 2000)], options);
    const run = start();
    expect(run.opening).toEqual([{ typeID: T.component, quantity: 20, place: HOME, cost: 2000, pile: true }]);
    expect(runTotals(run, NOW).profit).toBeCloseTo(summary.profit, 4);
    expect(run.baseline.cost).toBeCloseTo(summary.goodsCost, 4);
  });
  it('做完剩下的，数量和成本与规划时的余料一致', () => {
    const { start, summary } = planWith(ship, [], options);
    expect(summary.surplus.length).toBeGreaterThan(0);
    const left = leftoversOf(finishAll(start()));
    expect(left.map((entry) => [entry.typeID, entry.quantity])).toEqual(summary.surplus.map((entry) => [entry.typeID, entry.quantity]));
    left.forEach((entry, index) => expect(entry.cost).toBeCloseTo(summary.surplus[index]!.cost, 4));
  });
  it('没开工就不做了，拿走的囤货全部放回；用掉的不放回', () => {
    const run = planWith(ship, [components(20, 2000)], options).start();
    expect(unusedPile(run)).toEqual([components(20, 2000)]);
    expect(unusedPile(finishAll(run))).toEqual([]);
  });
  it('缺价格时剩下的东西成本不知道，不当成 0', () => {
    const run = planWith(ship, [], options).start();
    const broken = { ...run, steps: run.steps.map((step) => (step.kind === 'buy' ? { ...step, cost: undefined } : step)) };
    expect(leftoversOf(finishAll(broken)).every((entry) => entry.cost === undefined)).toBe(true);
  });
  it('存档读回来不变', () => {
    const run = planWith(ship, [components(20, 2000, DEPOT)], { place: DEPOT, legs: { [`move:${DEPOT}:${HOME}`]: courier } }).start();
    const started = { ...startStep(run, run.steps[0]!.id, NOW), stored: { at: NOW, place: DEPOT } };
    expect(parseRun(JSON.parse(JSON.stringify(started)))).toEqual(parseRun(JSON.parse(JSON.stringify(parseRun(JSON.parse(JSON.stringify(started)))))));
    expect(parseRun(JSON.parse(JSON.stringify(started)))).toMatchObject({ stored: { place: DEPOT }, sites: { stockpile: DEPOT }, opening: [{ pile: true, cost: 2000 }] });
  });
});

describe('一次多做几份', () => {
  const row = (factor: number, unit: number): ScaleRow => ({ factor, unit, total: unit * factor, surplusCost: 0, lasts: 0 });
  it('标出能省的已经省到九成的那一档', () => {
    expect(enoughFactor([row(1, 100), row(2, 95), row(5, 90.5), row(10, 90)])).toBe(5);
  });
  it('省不到 0.5% 或缺价格时不给建议', () => {
    expect(enoughFactor([row(1, 100), row(10, 99.8)])).toBeUndefined();
    expect(enoughFactor([row(1, Number.NaN), row(10, Number.NaN)])).toBeUndefined();
  });
  it('余料够再做几份', () => {
    const { plan } = planWith([{ typeID: T.booster, quantity: 10 }], [], { build: [T.polymer] });
    // 反应一次出 100 个，只用 10 个
    expect(surplusLasts(plan).get(T.polymer)).toBeCloseTo(9, 6);
  });
});
