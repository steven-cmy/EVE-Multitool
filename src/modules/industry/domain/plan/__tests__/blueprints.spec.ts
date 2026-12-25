import { describe, expect, it } from 'vitest';
import { assignJobs, jobDependencies, type CrewMember } from '../assign';
import { blueprintChoice, blueprintWays, pricedInvention, type BlueprintPrices } from '../blueprints';
import { bomOf } from '../bom';
import { capitalOf } from '../capital';
import { blueprintKey, blueprintProduct, buildPlanFlow } from '../flow';
import { planFreight, planTransport, type FreightSites } from '../freight';
import { optimize } from '../optimize';
import { summarizePlan } from '../profit';
import { resolvePlan, type ResolveInput } from '../resolve';
import { finishStep, ledgerOf, parseRun, stepState, usable, type PlanRun } from '../run';
import { runTotals } from '../runStock';
import { buildSteps, startRun } from '../runSteps';
import { shoppingLines } from '../shopping';
import { parsePlanState } from '../state';
import { DEFAULT_INVENTION_PREFS, type BlueprintPrefs, type Recipe } from '../types';
import { T, fakeBook, fakeEnv, fakePrices } from './world';

const HOME = 1;
const NOW = Date.UTC(2026, 0, 1);
const env = fakeEnv();
const prices = fakePrices();
const noTax = { salesTax: 0, brokerFee: 0 };
const WIDGET_BP = 1101;
/** 部件蓝图：能拷贝，每张最多 10 流程 */
const book = fakeBook();
const widget: Recipe = { ...book.get(T.widget)!, maxProductionLimit: 10, copySeconds: 480 };
book.set(T.widget, widget);
const none: BlueprintPrices = { copy: new Map(), input: new Map(), original: new Map() };
const market: BlueprintPrices = { copy: new Map([[WIDGET_BP, 7], [5001, 9]]), input: new Map([[5002, 4]]), original: new Map([[WIDGET_BP, 5000]]) };

const planWith = (prefs: BlueprintPrefs | undefined, options: { prices?: BlueprintPrices; quantity?: number; bought?: boolean } & Partial<ResolveInput> = {}) => {
  const { prices: reference = market, quantity = 25, bought, ...rest } = options;
  return resolvePlan({
    book,
    env,
    overrides: {},
    autoMethod: (typeID) => (typeID === T.widget ? 'build' : 'buy'),
    targets: [{ typeID: T.widget, quantity }],
    blueprint: (typeID) => (typeID === T.widget ? blueprintChoice(widget, prefs, undefined, reference, bought) : undefined),
    ...rest,
  });
};
const summary = (plan: ReturnType<typeof planWith>) => summarizePlan(plan, prices, prices, noTax);

describe('能选哪几种', () => {
  it('反应的配方不能拷贝；T2 只有发明和买拷贝', () => {
    expect(blueprintWays(widget)).toEqual(['own', 'copy', 'buyCopy', 'buyOriginal']);
    expect(blueprintWays(book.get(T.component)!)).toEqual(['own', 'buyCopy', 'buyOriginal']);
    expect(blueprintWays(book.get(T.polymer)!)).toEqual(['own', 'buyOriginal']);
    expect(blueprintWays(book.get(T.frigate)!)).toEqual(['own', 'invent', 'buyCopy']);
  });

  it('存下来的选择坏了就当没选过', () => {
    const state = parsePlanState({ blueprints: { 101: { way: 'buyCopy', copyPrice: 5, me: 11, runs: 0 }, 102: { way: 'steal' }, x: { way: 'copy' } } });
    expect(state.blueprints).toEqual({ 101: { way: 'buyCopy', copyPrice: 5 } });
  });
});

describe('自己拷贝', () => {
  it('25 流程分给 3 个任务，每个任务一张拷贝，流程数按最大的那个；拷贝排在制造前面，费用和时间都算', () => {
    const plan = planWith({ way: 'copy' });
    const node = plan.nodes.get(T.widget)!;
    expect(node.origin).toBe('copied');
    expect(node.copying).toMatchObject({ count: 3, runs: 9 });
    const copies = plan.jobs.filter((job) => job.kind === 'copying');
    expect(copies.reduce((sum, job) => sum + job.attempts!, 0)).toBe(3);
    const made = plan.jobs.filter((job) => job.kind === 'manufacturing');
    for (const job of made) expect(jobDependencies(plan).get(job.key)).toEqual(copies.map((copy) => copy.key));
    expect(summary(plan).inventionCost).toBeCloseTo(node.copying!.cost, 6);
    expect(summary(plan).profit).toBeCloseTo(summary(planWith(undefined)).profit - node.copying!.cost, 6);
    expect(plan.criticalSeconds).toBeGreaterThan(planWith(undefined).criticalSeconds);
  });

  it('手上已有的拷贝先用', () => {
    const plan = planWith({ way: 'copy' }, { onHand: new Map([[WIDGET_BP, 2]]) });
    expect(plan.nodes.get(T.widget)!.copying!.count).toBe(1);
  });
});

describe('买拷贝', () => {
  it('按参考价乘流程数；手填的优先', () => {
    expect(planWith({ way: 'buyCopy' }).nodes.get(T.widget)!.bpcPurchase).toEqual({ count: 3, runs: 9, unitPrice: 63, total: 189 });
    expect(planWith({ way: 'buyCopy', copyPrice: 100, runs: 5 }).nodes.get(T.widget)!.bpcPurchase).toEqual({ count: 5, runs: 5, unitPrice: 100, total: 500 });
  });

  it('没有价格时成本是未知，不当成 0', () => {
    const plan = planWith({ way: 'buyCopy' }, { prices: none });
    expect(summary(plan).profit).toBeNaN();
    expect(summary(plan).missingMaterials).toContain(WIDGET_BP);
    const line = shoppingLines(plan, prices).find((entry) => entry.typeID === WIDGET_BP)!;
    expect(line).toMatchObject({ quantity: 3, bpc: true });
    expect(line.cost).toBeUndefined();
  });
});

const sites: FreightSites = { materials: HOME, engineering: HOME, reaction: HOME, products: HOME };
const member: CrewMember = { id: 'me', name: 'me', level: () => 5, env, slots: { manufacturing: 10, science: 10, reaction: 10 }, running: [] };
const runOf = (plan: ReturnType<typeof planWith>): PlanRun => {
  const freightInput = { sites, state: { legs: {} }, volumes: new Map<number, number>(), materialPrices: prices, productPrices: prices, contexts: new Map() };
  const freight = planFreight(plan, freightInput);
  const assignment = assignJobs({ plan, book, members: [member], manual: {}, transport: planTransport(plan, freight, sites) });
  const steps = buildSteps({ plan, freight, sites, freightInput, assignment, shopping: shoppingLines(plan, prices), targets: [{ typeID: T.widget, quantity: 25 }], delivered: assignment.makespan, netPrice: () => 900, now: NOW, revision: 0 });
  return startRun(steps, plan, sites, [], NOW);
};

describe('买原版', () => {
  it('不算成本，单独列出；一张原版上的任务一个接一个', () => {
    const plan = planWith({ way: 'buyOriginal', me: 10, te: 20 });
    expect(summary(plan).originals).toBe(5000);
    expect(summary(plan).profit).toBeCloseTo(summary(planWith(undefined)).profit, 6);
    const made = plan.jobs.filter((job) => job.kind === 'manufacturing');
    const needs = jobDependencies(plan);
    expect(made.map((job) => needs.get(job.key))).toEqual([[], [made[0]!.key], [made[1]!.key]]);
    expect(plan.criticalSeconds).toBe(plan.nodes.get(T.widget)!.jobPlan!.totalSeconds);
  });

  it('执行：买到之前不能开工，买来的不当材料，也不进成本', () => {
    let run = runOf(planWith({ way: 'buyOriginal' }));
    const buy = run.steps.find((step) => step.asset)!;
    const job = run.steps.find((step) => step.kind === 'job')!;
    expect(buy.gives).toEqual([{ typeID: WIDGET_BP, quantity: 1, place: HOME }]);
    expect(stepState(run, job).waiting).toContain(buy.id);
    expect(bomOf(run).flatMap((site) => site.lines).find((line) => line.typeID === WIDGET_BP)).toMatchObject({ need: 1, have: 0 });
    expect(parseRun(JSON.parse(JSON.stringify(run)))!.steps.find((step) => step.asset)?.id).toBe(buy.id);

    const before = runTotals(run, NOW);
    run = finishStep(run, buy.id, NOW);
    expect(stepState(run, job).waiting).not.toContain(buy.id);
    expect(usable(ledgerOf(run)).has(WIDGET_BP)).toBe(false);
    expect(runTotals(run, NOW).cost).toBeCloseTo(before.cost, 6);
    expect(runTotals(run, NOW).assets).toBe(5000);
  });

  it('已经买了的不再买', () => {
    const plan = planWith({ way: 'buyOriginal' }, { bought: true });
    expect(summary(plan).originals).toBe(0);
    expect(shoppingLines(plan, prices).some((line) => line.original)).toBe(false);
  });

  it('资金占用里一直压着，成品卖掉也不收回', () => {
    const run = runOf(planWith({ way: 'buyOriginal' }));
    const result = capitalOf({ run, now: NOW, sellDays: 1 })!;
    expect(result.points[result.points.length - 1]!.parts.blueprints).toBe(5000);
    for (const point of result.points) expect(point.total).toBeCloseTo(point.outstanding, 6);
  });
});

describe('T2 的价格', () => {
  const frigate = book.get(T.frigate)!;
  it('没手填的用合同价补上，手填的不动', () => {
    expect(pricedInvention(frigate, DEFAULT_INVENTION_PREFS, market)).toMatchObject({ t2Price: 90, t1Price: 4 });
    expect(pricedInvention(frigate, { ...DEFAULT_INVENTION_PREFS, t2Price: 1, t1Price: 0 }, market)).toMatchObject({ t2Price: 1, t1Price: 0 });
    expect(pricedInvention(frigate, DEFAULT_INVENTION_PREFS, none).t2Price).toBeUndefined();
  });
});

it('推荐按选定的图纸来源比较：拷贝太贵就改成买组件', () => {
  const chosen = (copyPrice: number) =>
    optimize({
      book,
      env,
      prices,
      objective: 'minCost',
      overrides: {},
      targets: [{ typeID: T.ship, quantity: 3 }],
      blueprint: (typeID) => (typeID === T.widget ? blueprintChoice(widget, { way: 'buyCopy', copyPrice }, undefined, none) : undefined),
    }).evaluations.get(T.widget)!.chosen;
  expect(chosen(0)).toBe('build');
  expect(chosen(1e9)).toBe('buy');
});

it('树状图：图纸挂在用它的物品左边，关掉就没有', () => {
  const plan = planWith({ way: 'buyCopy' });
  const key = blueprintKey(T.widget);
  expect(blueprintProduct(key)).toBe(T.widget);
  expect(blueprintProduct(-T.widget)).toBeUndefined();
  const flow = buildPlanFlow(plan, new Set(), undefined, true);
  expect(flow.edges).toContainEqual({ from: key, to: T.widget, quantity: 3 });
  expect(flow.columns[0]!.nodes.some((entry) => entry.typeID === key && entry.kind === 'blueprint')).toBe(true);
  expect(buildPlanFlow(plan, new Set()).edges.some((edge) => edge.from === key)).toBe(false);
});
