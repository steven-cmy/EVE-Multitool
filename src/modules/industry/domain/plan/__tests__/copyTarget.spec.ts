import { describe, expect, it } from 'vitest';
import type { SdeBlueprint } from '@/core/sde/types';
import { blueprintChoice, blueprintWays } from '../blueprints';
import { blueprintIcons, usesCopy } from '../blueprintIcons';
import { costBreakdown, priceSteps } from '../breakdown';
import { capitalOf } from '../capital';
import { inventionTotalCost } from '../chain';
import { contractTerms } from '../contractFees';
import { choiceLocation, parseChoice } from '../choice';
import { buildPlanFlow, blueprintProduct, inputKey } from '../flow';
import { inventionCandidates, inventionResolvers } from '../optimize';
import { compareNode, summarizePlan } from '../profit';
import { buildRecipeBook } from '../recipes';
import { jobItem, resolvePlan } from '../resolve';
import type { PlanRun } from '../run';
import type { BlueprintPrefs } from '../types';
import { withoutGoalCopies } from '../runSteps';
import { shoppingLines } from '../shopping';
import { T, fakeEnv } from './world';

/** 只发明或只拷贝：图纸拷贝本身是成品 */
const T2 = 5001;
const T1 = 5002;
const T1_ITEM = 299;
const table = [
  {
    blueprintTypeID: T1,
    maxProductionLimit: 30,
    activities: {
      manufacturing: { time: 600, materials: [{ typeID: T.trit, quantity: 400 }], products: [{ typeID: T1_ITEM, quantity: 1 }] },
      copying: { time: 480 },
      invention: { time: 3600, materials: [{ typeID: T.coreA, quantity: 2 }], products: [{ typeID: T2, probability: 0.3, quantity: 10 }], skills: [] },
    },
  },
  { blueprintTypeID: T2, maxProductionLimit: 10, activities: { manufacturing: { time: 600, materials: [{ typeID: T.trit, quantity: 1000 }], products: [{ typeID: T.frigate, quantity: 1 }] } } },
] as unknown as SdeBlueprint[];
const book = buildRecipeBook({ blueprints: table, rigProductOf: () => undefined, groupOf: () => undefined, englishNameOf: () => '' });
const env = fakeEnv();
const prices = new Map([[T.trit, 5], [T.coreA, 1000], [T1, 9_000_000], [T2, 9_000_000]] as [number, number][]);
const rates = { salesTax: 0.04, brokerFee: 0.01 };
const none = { copy: new Map<number, number>(), input: new Map<number, number>(), original: new Map<number, number>() };
const planOf = (typeID: number, quantity: number, prefs?: Omit<BlueprintPrefs, 'way'>) =>
  resolvePlan({ targets: [{ typeID, quantity }], book, env, overrides: {}, blueprint: () => blueprintChoice(book.get(typeID)!, prefs && { way: 'copy', ...prefs }, undefined, none) });

describe('成品是图纸拷贝', () => {
  it('能发明或拷贝的蓝图按自己的编号进配方表，没有来源可选', () => {
    expect(book.get(T2)).toMatchObject({ kind: 'blueprint', outputQuantity: 1, materials: [] });
    expect(book.get(T2)!.invention).toBeDefined();
    expect(book.get(T1)).toMatchObject({ kind: 'blueprint', copySeconds: 480 });
    expect(blueprintWays(book.get(T1)!)).toEqual([]);
    expect(book.get(T.frigate)!.kind).toBe('manufacturing');
  });

  it('T2：做到发明为止，失败的摊进成本，数据核心要买，制造材料不要', () => {
    const plan = planOf(T2, 10);
    const node = plan.nodes.get(T2)!;
    expect(node).toMatchObject({ runs: 10, produced: 10, origin: 'invented', materials: [] });
    expect(node.invention!.bpcCount).toBe(10);
    expect(plan.jobs.map((job) => job.kind).sort()).toEqual(['copying', 'invention']);
    const cost = inventionTotalCost(node.invention!, (id) => prices.get(id)).cost;
    expect(node.invention!.attempts).toBeGreaterThan(10);
    const summary = summarizePlan(plan, prices, new Map([[T2, 100_000]]), rates);
    expect(summary.totalCost).toBeCloseTo(cost, 4);
    expect(summary.gross).toBe(1_000_000);
    expect(costBreakdown(plan, prices).of(T2).parts.science).toBeCloseTo(cost, 4);
    expect(shoppingLines(plan, prices).map((line) => line.typeID)).toEqual([T.coreA]);
  });

  it('同一个编号在市场上卖的是原版，不拿来和拷贝比', () => {
    expect(compareNode(env, book.get(T2)!, 1, prices).buy).toBeUndefined();
  });

  it('T1：默认每张拷满流程，可以改；费用随流程数增加', () => {
    const full = planOf(T1, 4).nodes.get(T1)!;
    expect(full).toMatchObject({ runs: 4, produced: 4, me: 10, te: 20, origin: 'copied' });
    expect(full.copying).toMatchObject({ count: 4, runs: 30 });
    const one = planOf(T1, 4, { runs: 1, me: 3, te: 6 }).nodes.get(T1)!;
    expect(one).toMatchObject({ me: 3, te: 6 });
    expect(full.copying!.cost).toBeCloseTo(one.copying!.cost * 30, 6);
    expect(planOf(T1, 1, { runs: 999 }).nodes.get(T1)!.copying!.runs).toBe(30);
    expect(planOf(T1, 4).jobs).toHaveLength(1);
  });

  it('T2 拷贝当成品时总是发明，选过“买”也不用', () => {
    const prefs = { t2: 'buy' as const, t1: 'copy' as const, decryptor: 'none' as const, t2Price: 1 };
    expect(inventionCandidates(book.get(T2)!, prefs, [], undefined).every((candidate) => candidate.purchase === undefined)).toBe(true);
    const resolvers = inventionResolvers({ book, env, prices, invention: { [T2]: prefs } });
    expect(resolvers.bpcPurchase(T2, 1)).toBeUndefined();
    expect(resolvers.inventionOption(T2, 1)).toMatchObject({ t1: 'copy' });
  });

  it('要卖的拷贝不再当成制造用的图纸，卖掉的不用留', () => {
    const ledger = { sold: new Map([[T2, 1]]) } as unknown as Parameters<typeof withoutGoalCopies>[2];
    const have = new Map([[T2, 5], [T.trit, 9]]);
    const rest = withoutGoalCopies(have, [{ typeID: T2, quantity: 4 }, { typeID: T.trit, quantity: 9 }], ledger, (id) => id === T2);
    expect([...rest]).toEqual([[T2, 2], [T.trit, 9]]);
    expect(have.get(T2)).toBe(5);
  });

  it('拷贝任务写被拷贝的那张图纸', () => {
    const copying = planOf(T2, 1).jobs.find((job) => job.kind === 'copying')!;
    expect(copying.typeID).toBe(T2);
    expect(jobItem(copying)).toBe(T1);
  });

  it('树状图左边画 T1 拷贝和数据核心，不和图纸卡片混在一起', () => {
    const flow = buildPlanFlow(planOf(T2, 2), new Set(), undefined, true);
    const cards = flow.columns.flatMap((column) => column.nodes);
    expect(cards.find((card) => card.typeID === T2)).toMatchObject({ kind: 'copy', root: true });
    expect(cards.filter((card) => card.kind === 'input').map((card) => card.typeID).sort()).toEqual([inputKey(T1), inputKey(T.coreA)].sort());
    expect(cards.some((card) => card.kind === 'blueprint')).toBe(false);
    expect(blueprintProduct(inputKey(T1))).toBeUndefined();
  });

  it('要卖的拷贝做多了算余料，不当成生产用掉的图纸', () => {
    const run = {
      startedAt: 0,
      sites: { materials: 1, engineering: 1, reaction: 1, products: 1 },
      links: [],
      opening: [],
      baseline: { finish: 0, steps: [] },
      revision: 0,
      steps: [
        { id: 'copy', kind: 'job', status: 'todo', takes: [], gives: [{ typeID: T1, quantity: 5, place: 1 }], cost: 100, start: 0, end: 1000, job: { kind: 'copying', typeID: T1, blueprintTypeID: T1, runs: 4 } },
        { id: 'sell', kind: 'sell', status: 'todo', takes: [{ typeID: T1, quantity: 4, place: 1 }], gives: [], income: 500, start: 1000, end: 1000 },
      ],
    } as unknown as PlanRun;
    const result = capitalOf({ run, now: 0, sellDays: 1 })!;
    expect(Math.max(...result.points.map((point) => point.parts.surplus))).toBeCloseTo(20, 6);
  });

  it('从复制页带过来的流程数和等级能读回来', () => {
    const choice = { typeID: T1, quantity: 5, runs: 10, levels: { me: 8, te: 14 } };
    expect(parseChoice((choiceLocation(choice) as { query: Record<string, unknown> }).query)).toMatchObject(choice);
  });
});

describe('图纸拷贝挂合同卖', () => {
  it('费用按合同算，市场单的税率不管；扣完各项等于利润', () => {
    const plan = planOf(T2, 10);
    const contract = contractTerms(5, 5, { days: 28 });
    const summary = summarizePlan(plan, prices, new Map([[T2, 3_000_000]]), rates, { brokerApplies: false, contract });
    expect(summary.brokerFee).toBeCloseTo(211_500, 4);
    expect(summary.salesTax).toBeCloseTo(150_000, 4);
    const ladder = priceSteps(summary, costBreakdown(plan, prices).of().parts);
    expect(ladder.steps.reduce((left, step) => left - step.cost, ladder.gross)).toBeCloseTo(summary.profit, 4);
  });
  it('图标：发明的投入和产出是拷贝，拷贝的产出也是拷贝', () => {
    expect(Object.fromEntries(blueprintIcons(planOf(T2, 10), new Map()))).toEqual({ [T2]: 'bpc', [T1]: 'bpc' });
    expect(blueprintIcons(planOf(T1, 2), new Map()).get(T1)).toBe('bpc');
  });
  it('制造看用的是哪种：没有记录和自己的原版是原版，买来的拷贝是拷贝', () => {
    expect(usesCopy({ origin: 'assumed' })).toBe(false);
    expect(usesCopy({ origin: 'original' })).toBe(false);
    expect(usesCopy({ origin: 'bought' })).toBe(true);
    expect(usesCopy({ origin: 'library', blueprint: { original: false } as never })).toBe(true);
    expect(usesCopy({ origin: 'library', blueprint: { original: true } as never })).toBe(false);
  });
});
