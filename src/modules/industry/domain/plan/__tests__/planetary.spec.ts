import { describe, expect, it } from 'vitest';
import type { SdePlanetSchematic } from '@/core/sde/types';
import { buildPiGraph } from '@/shared/planetary/graph';
import { assignJobs, type CrewMember } from '../assign';
import { bomOf } from '../bom';
import { costBreakdown } from '../breakdown';
import { defaultLeg, legKey, planFreight, planTransport, type FreightSites, type LegContext } from '../freight';
import { cheapestPlanetary, planetaryChoice, planetaryColonies, planetaryGroups, planetaryKey, planetaryRecipes, planetaryScope, planetaryTaxes, withTaxes, type PlanetaryRules, type PlanetaryWay } from '../planetary';
import { summarizePlan, tradeRates } from '../profit';
import { resolvePlan } from '../resolve';
import { parseRun, stepState } from '../run';
import { buildSteps, openLinks, startRun } from '../runSteps';
import { shoppingLines } from '../shopping';
import { parsePlanState } from '../state';
import { newSelfSource, parseSupplyRequest, supplyRequestQuery } from '../supply';
import type { Recipe, RecipeBook } from '../types';
import { fakeBook, fakeEnv } from './world';

/** 含水液体、离子溶液 → 水、电解物 → 冷却剂 → 假的 P3 → 用到冷却剂和水的假蓝图 */
const [LIQUID, SOLUTION, WATER, ELECTROLYTES, COOLANT, P3, FUEL] = [2268, 2309, 3645, 2390, 9832, 90, 500];
const row = (id: number, cycleTime: number, inputs: [number, number][], output: [number, number]) =>
  ({
    schematicID: id,
    cycleTime,
    name: { en: String(id) },
    pins: [],
    types: [...inputs.map(([typeID, quantity]) => ({ typeID, quantity, isInput: true })), { typeID: output[0], quantity: output[1], isInput: false }],
  }) as unknown as SdePlanetSchematic;
const graph = buildPiGraph([
  row(1, 1800, [[LIQUID, 3000]], [WATER, 20]),
  row(2, 1800, [[SOLUTION, 3000]], [ELECTROLYTES, 20]),
  row(3, 3600, [[WATER, 40], [ELECTROLYTES, 40]], [COOLANT, 5]),
  row(4, 3600, [[COOLANT, 10]], [P3, 3]),
]);
const fuel: Recipe = {
  kind: 'manufacturing',
  blueprintTypeID: 5500,
  productTypeID: FUEL,
  outputQuantity: 40,
  baseTimeSeconds: 900,
  materials: [{ typeID: COOLANT, quantity: 100 }, { typeID: WATER, quantity: 100 }],
  maxProductionLimit: 1000,
};
const baseBook: RecipeBook = new Map([...fakeBook(), ...planetaryRecipes(graph), [FUEL, fuel]]);
const env = fakeEnv();
const prices = new Map([[LIQUID, 5], [SOLUTION, 5], [WATER, 500], [ELECTROLYTES, 500], [COOLANT, 12_000], [P3, 80_000], [FUEL, 40_000]]);
const rulesWith = (shipped: PlanetaryRules['shipped'] = {}): PlanetaryRules => ({ graph, tax: { ratePercent: 10, viaCommandCenter: false }, shipped });
const DAY = 86_400;

interface Input {
  target?: [number, number];
  way?: PlanetaryWay;
  make?: number[];
  rules?: PlanetaryRules;
}
/** 和页面一样：先算数量，再把海关税放进配方重算 */
const planOf = ({ target = [COOLANT, 100], way = 'mine', make, rules = rulesWith() }: Input = {}) => {
  const run = (book: RecipeBook, overrides: Record<number, 'build'>, mine: number[]) =>
    resolvePlan({
      book,
      env,
      targets: [{ typeID: target[0], quantity: target[1] }],
      overrides,
      // 和页面一样：目标自己造，没选过的都买
      autoMethod: (typeID) => (typeID === target[0] ? 'build' : 'buy'),
      planetarySeconds: 7 * DAY,
      selfSources: Object.fromEntries(mine.map((typeID) => [typeID, { ...newSelfSource('pi'), unitCost: 5 }])),
    });
  const scope = planetaryScope(graph, run(baseBook, {}, []));
  const choice = make ? { make, mine: [] } : planetaryChoice(graph, scope.all, way);
  const overrides = Object.fromEntries(choice.make.map((typeID) => [typeID, 'build' as const]));
  const counted = run(baseBook, overrides, choice.mine);
  return { plan: run(withTaxes(baseBook, planetaryTaxes(counted, rules)), overrides, choice.mine), scope, taxes: planetaryTaxes(counted, rules) };
};
const summaryOf = (input?: Input) => summarizePlan(planOf(input).plan, prices, prices, tradeRates(5, 5));

describe('行星开发的海关税', () => {
  it('从采集做到底：同一颗行星上接着做的不付，只有产物运出来付一次', () => {
    // 100 个 P2 × 7200 × 10%
    expect(summaryOf().customs).toBeCloseTo(72_000);
  });

  it('进口加工：买进来的 P1 再付一次进口税，P1 按市价买', () => {
    const summary = summaryOf({ way: 'import' });
    // 两种 P1 各 800 × 400 × 10% × 0.5
    expect(summary.customs).toBeCloseTo(72_000 + 32_000);
    expect(summary.materialCost).toBeCloseTo(1600 * 500);
    expect(summary.totalCost).toBeCloseTo(1600 * 500 + 104_000);
    expect(summary.jobFees).toBe(0);
  });

  it('换一颗行星接着加工：中间产物付出口和进口各一次', () => {
    expect(summaryOf({ rules: rulesWith({ [WATER]: true }) }).customs).toBeCloseTo(72_000 + 800 * 40 + 800 * 20);
  });

  it('一部分留在行星上、一部分运出去的，只有运出去的付出口税', () => {
    const { plan, taxes } = planOf({ target: [FUEL, 40] });
    const [coolant, water] = [plan.nodes.get(COOLANT)!, plan.nodes.get(WATER)!];
    const outside = plan.nodes.get(FUEL)!.materials.find((entry) => entry.typeID === WATER)!.quantity;
    expect(outside).toBeGreaterThan(0);
    expect(taxes.perRun.get(WATER)! * water.runs).toBeCloseTo((outside / water.demand) * water.runs * 20 * 40);
    expect(taxes.imports.get(WATER)).toEqual({ buy: expect.closeTo(((water.demand - outside) / water.demand) * 20), make: 0 });
    expect(coolant.runs).toBeGreaterThan(0);
  });

  it('成本构成里海关税单独一类，合计对得上', () => {
    const { plan } = planOf({ way: 'import' });
    const summary = summarizePlan(plan, prices, prices, tradeRates(5, 5));
    const coolant = costBreakdown(plan, prices).of(COOLANT);
    expect(coolant.parts.customs).toBeCloseTo(summary.customs);
    expect(coolant.parts.job).toBe(0);
  });
});

describe('选哪一级自己产', () => {
  it('整套做法各选哪些，认得出现在是哪一种', () => {
    const { plan, scope } = planOf({ target: [FUEL, 40], way: 'mine' });
    expect(scope.roots.sort()).toEqual([WATER, COOLANT].sort());
    expect(planetaryChoice(graph, scope.all, 'import')).toEqual({ make: [COOLANT], mine: [] });
    const keyOf = (input: Input) => planetaryKey(graph, planOf({ target: [FUEL, 40], ...input }).plan);
    expect(planetaryKey(graph, plan)).toBe(keyOf({ way: 'mine' }));
    // 用不到 P3、P4，从那两级买进来就是全部买
    expect([keyOf({ way: 'buyP3' }), keyOf({ way: 'buyP2' })]).toEqual([keyOf({ way: 'buy' }), keyOf({ way: 'buy' })]);
    expect(new Set([keyOf({ way: 'buy' }), keyOf({ way: 'import' }), keyOf({ way: 'mine' })]).size).toBe(3);
    // 只有一种 P1 自己产：混着选的
    expect([keyOf({ way: 'buy' }), keyOf({ way: 'import' }), keyOf({ way: 'mine' })]).not.toContain(keyOf({ make: [WATER] }));
  });

  it('从 P2 买进来，只自己产 P3 和 P4', () => {
    const { scope } = planOf({ target: [P3, 30] });
    expect(planetaryChoice(graph, scope.all, 'buyP2')).toEqual({ make: [P3], mine: [] });
    expect(planetaryChoice(graph, scope.all, 'buyP3').make).toEqual([]);
  });

  it('每级挑便宜的：能找到要同时换两个才省的搭配，不替用户加采集', () => {
    const { scope } = planOf({ target: [P3, 30] });
    const costs = new Map([['', 100], [`${P3}`, 120], [`${COOLANT}`, 100], [`${P3},${COOLANT}`, 80]]);
    const costOf = ({ make }: { make: number[] }) => costs.get(make.join()) ?? 200;
    const seeds = (['buy', 'import'] as const).map((way) => planetaryChoice(graph, scope.all, way).make);
    const found = cheapestPlanetary(graph, [P3, COOLANT, WATER, LIQUID], [], seeds, costOf);
    expect(found).toEqual({ make: [P3, COOLANT], mine: [] });
    // 算不出价格的不选
    expect(cheapestPlanetary(graph, [P3], [], [[P3]], ({ make }) => (make.length ? Number.NaN : 5)).make).toEqual([]);
  });

  it('不占工业任务，总时间按填的天数算；互相供料的一起做，不叠加', () => {
    const { plan } = planOf();
    expect(plan.jobs).toEqual([]);
    expect(plan.criticalSeconds).toBe(7 * DAY);
    const both = planOf({ target: [FUEL, 40] }).plan;
    expect(both.jobs).toHaveLength(1);
    expect(both.criticalSeconds).toBeCloseTo(7 * DAY + both.jobs[0]!.seconds);
  });
});

describe('要几颗行星', () => {
  const options = { days: 7, ccLevel: 5, extractPerHourPerEcu: 6000, headsPerEcu: 5 };
  it('采集和加工分开算；进口加工没有采集行星；全部买就不用行星', () => {
    const mine = planetaryColonies(planOf({ target: [P3, 30] }).plan, rulesWith(), options)!;
    expect(mine.extraction!.colonies).toBeGreaterThan(0);
    // P2 默认运到别的行星，P3 单独算加工
    expect(mine.factory!.colonies).toBe(1);
    expect(mine.total).toBe(mine.extraction!.colonies! + 1);
    const factory = planetaryColonies(planOf({ way: 'import' }).plan, rulesWith(), options)!;
    expect(factory.extraction).toBeUndefined();
    expect(factory.total).toBe(1);
    expect(planetaryColonies(planOf({ target: [FUEL, 40], way: 'buy' }).plan, rulesWith(), options)).toBeUndefined();
  });

  it('天数给得多，要的行星不会变多', () => {
    const { plan } = planOf({ target: [COOLANT, 20_000] });
    const count = (days: number) => planetaryColonies(plan, rulesWith(), { ...options, days })!.total!;
    expect(count(30)).toBeLessThan(count(3));
  });
});

describe('执行步骤和地点', () => {
  const [JITA, HOME, PLANET] = [1, 2, 3];
  const sites: FreightSites = { materials: JITA, engineering: HOME, reaction: HOME, products: JITA, planet: PLANET };
  const member: CrewMember = { id: 'me', name: 'me', level: () => 5, env, slots: { manufacturing: 10, science: 10, reaction: 10 }, running: [] };
  const volumes = new Map([...prices.keys()].map((id) => [id, 1]));
  const runOf = (input: Input) => {
    const { plan } = planOf(input);
    const byCourier = { ...defaultLeg(), mode: 'courier' as const };
    const legs = Object.fromEntries([legKey('in', JITA, PLANET), legKey('move', PLANET, HOME)].map((key) => [key, byCourier]));
    const freightInput = { sites, state: { legs }, volumes, materialPrices: prices, productPrices: prices, contexts: new Map<string, LegContext>() };
    const freight = planFreight(plan, freightInput);
    const transport = planTransport(plan, freight, sites);
    const assignment = assignJobs({ plan, book: baseBook, members: [member], transport });
    const steps = buildSteps({ plan, freight, sites, freightInput, assignment, shopping: shoppingLines(plan, prices), targets: plan.targets, delivered: assignment.makespan, netPrice: () => 1, now: 0, revision: 0 });
    return { plan, run: startRun(steps, plan, sites, openLinks(sites, (key) => legs[key]?.mode ?? 'none'), 0) };
  };

  it('进口加工：买、运到行星、生产、运到制造地点、再开任务', () => {
    const { plan, run } = runOf({ target: [FUEL, 40], way: 'import' });
    const step = run.steps.find((entry) => entry.kind === 'planet')!;
    expect(step.gives).toEqual([{ typeID: COOLANT, quantity: plan.nodes.get(COOLANT)!.produced, place: PLANET, cost: plan.nodes.get(COOLANT)!.produced * prices.get(COOLANT)! }]);
    expect(step.takes.map((flow) => [flow.typeID, flow.place])).toEqual([[WATER, PLANET], [ELECTROLYTES, PLANET]]);
    expect(step.end - step.start).toBe(7 * DAY * 1000);
    expect(step.cost).toBeCloseTo(planetaryGroups(plan)[0]!.tax);
    expect(stepState(run, step)).not.toBe('ready');
    const legs = run.steps.filter((entry) => entry.leg).map((entry) => [entry.leg!.from, entry.leg!.to]);
    expect(legs).toEqual(expect.arrayContaining([[JITA, PLANET], [PLANET, HOME]]));
    const job = run.steps.find((entry) => entry.job)!;
    expect(job.start).toBeGreaterThanOrEqual(step.end);
    // 存下来再读，步骤还在
    expect(parseRun(JSON.parse(JSON.stringify(run)))!.steps.map((entry) => entry.id)).toEqual(run.steps.map((entry) => entry.id));
  });

  it('物料清单把加工行星列成一个地点，写明运进去什么', () => {
    const { plan, run } = runOf({ target: [FUEL, 40], way: 'import' });
    const site = bomOf(run).find((entry) => entry.place === PLANET)!;
    expect(site.roles).toEqual(['planet']);
    const water = site.lines.find((line) => line.typeID === WATER)!;
    expect(water.need).toBeCloseTo(plan.nodes.get(COOLANT)!.materials.find((entry) => entry.typeID === WATER)!.quantity);
    expect(water.sources).toEqual([expect.objectContaining({ kind: 'haul', from: JITA })]);
  });
});

describe('存档和链接', () => {
  it('天数默认 7，坏的数退回默认', () => {
    expect(parsePlanState({}).planetaryDays).toBe(7);
    expect(parsePlanState({ planetaryDays: 14 }).planetaryDays).toBe(14);
    expect(parsePlanState({ planetaryDays: -1 }).planetaryDays).toBe(7);
  });

  it('带去行星开发页的各级选择能读回来；一个都没选和没有带不一样', () => {
    const request = { typeID: COOLANT, need: 100, plan: 'p1' };
    expect(parseSupplyRequest(supplyRequestQuery({ ...request, make: [WATER, LIQUID] }))!.make).toEqual([WATER, LIQUID]);
    expect(parseSupplyRequest(supplyRequestQuery({ ...request, make: [] }))!.make).toEqual([]);
    expect(parseSupplyRequest(supplyRequestQuery(request))!.make).toBeUndefined();
  });
});
