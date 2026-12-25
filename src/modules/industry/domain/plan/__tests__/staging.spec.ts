import { describe, expect, it } from 'vitest';
import { assignJobs, type CrewMember } from '../assign';
import { boughtAt, bomOf, buyDates } from '../bom';
import { capitalOf } from '../capital';
import { betterFor, searchCapital, shortfall, type CapitalScore, type Trial } from '../capitalSearch';
import { defaultLeg, planFreight, planTransport, type FreightSites, type LegContext, type LegSettings } from '../freight';
import { resolvePlan } from '../resolve';
import { boardOf, finishStep, projectTimes, stepState, type PlanRun, type RunStep } from '../run';
import { buildSteps, openLinks, startRun } from '../runSteps';
import { shoppingLines } from '../shopping';
import { allot } from '../staging';
import { T, fakeBook, fakeEnv, fakePrices } from './world';

const [JITA, HOME] = [1, 2];
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 0, 1);
const book = fakeBook();
const env = fakeEnv();
const prices = fakePrices();
const volumes = new Map<number, number>([...prices.keys(), T.ship, T.component, T.widget].map((id) => [id, 2]));
// 只有一个槽位，任务一个接一个做，后面的材料可以晚点买
const member: CrewMember = { id: 'me', name: 'me', level: () => 5, env, slots: { manufacturing: 1, science: 1, reaction: 1 }, running: [] };
const local: FreightSites = { materials: HOME, engineering: HOME, reaction: HOME, products: HOME };
const remote: FreightSites = { ...local, materials: JITA };
const courier = (terms: Partial<LegSettings['courier']>): LegSettings => ({ ...defaultLeg(), mode: 'courier', courier: { perM3: 100, collateralPercent: 0, days: 2, ...terms } });

/** 每隔 hours 小时买一次；0 就是一开始全部买齐 */
function begin(hours: number, sites = local, leg?: LegSettings, quantity = 200): PlanRun {
  const legs = leg ? { [`in:${JITA}:${HOME}`]: leg } : {};
  const plan = resolvePlan({ book, env, targets: [{ typeID: T.ship, quantity }], overrides: { [T.component]: 'build', [T.widget]: 'build' }, autoMethod: (typeID) => (typeID === T.ship ? 'build' : 'buy') });
  const freightInput = { sites, state: { legs }, volumes, materialPrices: prices, productPrices: prices, contexts: new Map<string, LegContext>() };
  const freight = planFreight(plan, freightInput);
  const assignment = assignJobs({ plan, book, members: [member], transport: planTransport(plan, freight, sites) });
  const links = openLinks(sites, (key) => legs[key]?.mode ?? 'none');
  const steps = buildSteps({
    plan,
    freight,
    sites,
    freightInput,
    assignment,
    shopping: shoppingLines(plan, prices),
    targets: plan.targets,
    delivered: assignment.makespan,
    netPrice: () => 100_000,
    now: NOW,
    revision: 0,
    buyEvery: hours / 24,
    links,
  });
  return startRun(steps, plan, sites, links, NOW);
}
const of = (run: PlanRun, kind: RunStep['kind']) => run.steps.filter((step) => step.kind === kind);
const amounts = (run: PlanRun, kind: RunStep['kind']) => {
  const total = new Map<number, number>();
  for (const step of of(run, kind)) for (const flow of step.gives) total.set(flow.typeID, (total.get(flow.typeID) ?? 0) + flow.quantity);
  return [...total].sort(([a], [b]) => a - b);
};
const spent = (run: PlanRun) => run.steps.reduce((sum, step) => sum + (step.cost ?? 0), 0);

describe('把一种材料分给几次需要', () => {
  const same = (at: number) => at;
  it('需要的比买的多：别处来的先给最早的，买的给后面的', () => {
    expect(allot([{ at: 5, quantity: 10 }, { at: 0, quantity: 10 }], 12, same)).toEqual([{ at: 0, quantity: 2 }, { at: 5, quantity: 10 }]);
  });
  it('买的比需要的多：多的跟第一批', () => {
    expect(allot([{ at: 0, quantity: 10 }, { at: 5, quantity: 10 }], 25, same)).toEqual([{ at: 0, quantity: 15 }, { at: 5, quantity: 10 }]);
  });
  it('除最后一批外都取整，合起来不多不少', () => {
    expect(allot([{ at: 0, quantity: 1.5 }, { at: 5, quantity: 1.6 }], 4, same)).toEqual([{ at: 0, quantity: 3 }, { at: 5, quantity: 1 }]);
  });
});

describe('分批采购', () => {
  it('总数量和总花费不变，任务不晚开工', () => {
    const [once, staged] = [begin(0), begin(1)];
    expect(of(staged, 'buy').length).toBeGreaterThan(of(once, 'buy').length);
    expect(amounts(staged, 'buy')).toEqual(amounts(once, 'buy'));
    expect(spent(staged)).toBeCloseTo(spent(once), 3);
    const [a, b] = [projectTimes(once, NOW), projectTimes(staged, NOW)];
    for (const step of of(once, 'job')) expect(b.get(step.id)).toEqual(a.get(step.id));
  });
  it('最高占用不会更高，付出的总数一样', () => {
    const [once, staged] = [capitalOf({ run: begin(0), now: NOW })!, capitalOf({ run: begin(1), now: NOW })!];
    expect(staged.peak.total).toBeLessThanOrEqual(once.peak.total + 0.01);
    expect(staged.average).toBeLessThan(once.average);
    expect(staged.paid).toBeCloseTo(once.paid, 3);
    for (const point of staged.points) expect(point.total).toBeCloseTo(point.outstanding, 3);
  });
  it('要运的：减掉路上的时间，跟着每一批各运一次，运费合起来一样', () => {
    const [once, staged] = [begin(0, remote, courier({})), begin(1, remote, courier({}))];
    expect(of(staged, 'haul').length).toBeGreaterThan(1);
    expect(amounts(staged, 'haul')).toEqual(amounts(once, 'haul'));
    expect(spent(staged)).toBeCloseTo(spent(once), 3);
    const times = projectTimes(staged, NOW);
    for (const step of of(staged, 'job')) expect(times.get(step.id)!.start).toBeCloseTo(step.start, -1);
  });
  it('一口价的合同不拆，免得付几次运费', () => {
    expect(of(begin(1, remote, courier({ quote: 5000 })), 'haul')).toHaveLength(1);
  });
  it('先开工的只等前面几批，后面几批没买也能做', () => {
    let run = begin(1);
    const first = of(run, 'job').sort((a, b) => a.start - b.start)[0]!;
    const { waiting } = stepState(run, first);
    expect(waiting.length).toBeGreaterThan(0);
    for (const id of waiting) run = finishStep(run, id, NOW);
    expect(boardOf(run).ready.map((step) => step.id)).toContain(first.id);
    expect(of(run, 'buy').some((step) => step.status === 'todo')).toBe(true);
  });
  it('物料清单写明每次买多少，合起来是总数', () => {
    const site = bomOf(begin(1)).find((entry) => entry.place === HOME)!;
    const dates = buyDates(site);
    expect(dates.length).toBeGreaterThan(1);
    expect(dates[0]!.at).toBe(NOW);
    const total = site.lines.reduce((sum, line) => sum + line.sources.reduce((all, source) => all + (source.kind === 'buy' ? source.quantity : 0), 0), 0);
    expect(dates.flatMap(({ at }) => boughtAt(site, at)).reduce((sum, item) => sum + item.quantity, 0)).toBeCloseTo(total, 6);
  });
  it('间隔比整份计划还长：和一开始全部买齐一样', () => {
    const run = begin(24 * 365);
    expect(of(run, 'buy').every((step) => step.start === NOW && step.end <= NOW + DAY)).toBe(true);
    expect(of(run, 'buy')).toHaveLength(of(begin(0), 'buy').length);
  });
});

describe('按资金挑方案', () => {
  const score = (peak: number, profit = 0, perDay = 0): CapitalScore => ({ peak, profit, perDay, perHour: 0 });
  it('占用低的好，一样时利润高的好；算不出来的最差', () => {
    const goal = { objective: 'minCapital' as const };
    expect(betterFor(goal, score(10), score(20, 100))).toBe(true);
    expect(betterFor(goal, score(10, 5), score(10, 4))).toBe(true);
    expect(betterFor(goal, score(10, 5), score(10, 5))).toBe(false);
    expect(betterFor(goal, undefined, score(10))).toBe(false);
    expect(betterFor(goal, score(10), undefined)).toBe(true);
  });
  it('先看条件：利润不够或超出预算的，不管占用多低、回报多高都排后面', () => {
    expect(betterFor({ objective: 'minCapital', minProfit: 50 }, score(100, 60), score(10, 20))).toBe(true);
    expect(betterFor({ objective: 'maxReturn', budget: 50 }, score(40, 0, 0.1), score(90, 0, 0.9))).toBe(true);
    expect(shortfall(score(1, Number.NaN), { objective: 'minCapital', minProfit: 0 })).toBe(Number.POSITIVE_INFINITY);
  });

  /** 每个组件自己造能省多少占用；3 要等 2 也自己造才展开 */
  const saves = new Map([[1, 5], [2, -1], [3, 10]]);
  const evaluate = (build: ReadonlySet<number>): Trial<undefined> => ({
    score: score(100 - [...build].reduce((sum, id) => sum + (id === 3 && !build.has(2) ? 0 : saves.get(id)!), 0)),
    open: new Set(build.has(2) ? [1, 2, 3] : [1, 2]),
    value: undefined,
  });
  const search = (seeds: number[][], limit?: number) => {
    const steps = searchCapital({ goal: { objective: 'minCapital' }, items: [1, 2, 3], seeds: seeds.map((seed) => new Set(seed)), evaluate, limit });
    let next = steps.next();
    while (!next.done) next = steps.next();
    return next.value!;
  };
  it('一次换一个，直到换哪个都不再变好；从几个起点里最好的开始', () => {
    expect([...search([[]]).build]).toEqual([1]);
    expect([...search([[], [1, 2, 3]]).build].sort()).toEqual([1, 2, 3]);
  });
  it('一样好时留着现在的；试到上限会说明', () => {
    expect([...search([[1], [1]]).build]).toEqual([1]);
    expect(search([[]], 1)).toMatchObject({ tried: 1, stopped: true });
  });
});
