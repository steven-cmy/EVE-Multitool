import { describe, expect, it } from 'vitest';
import { assignJobs, type CrewMember } from '../assign';
import { defaultLeg, planFreight, planTransport, type FreightSites, type LegContext, type LegSettings } from '../freight';
import { resolvePlan, type PlanTarget } from '../resolve';
import {
  boardOf,
  delayStep,
  finishStep,
  ledgerOf,
  openBefore,
  openIssues,
  parseRun,
  projectTimes,
  recordPart,
  resetStep,
  shortages,
  startStep,
  stepState,
  usable,
  type Flow,
  type PlanRun,
  type RunStep,
} from '../run';
import { runTotals } from '../runStock';
import { acceptMatch, doingJobs, matchJobs } from '../runMatch';
import { buildSteps, diffRuns, openLinks, remainingTargets, replaceOpen, startRun, stockCargo, withArrivals } from '../runSteps';
import type { RawJob } from '../running';
import { shoppingLines } from '../shopping';
import { T, fakeBook, fakeEnv, fakePrices } from './world';

const [JITA, HOME] = [1, 2];
const DAY = 24 * 3600 * 1000;
const NOW = Date.UTC(2026, 0, 1);
const book = fakeBook();
const env = fakeEnv();
const prices = fakePrices();
const volumes = new Map<number, number>([...prices.keys(), T.ship, T.booster, T.polymer, T.gas, T.frigate, T.coreA, T.coreB].map((id) => [id, 2]));
const member: CrewMember = { id: 'me', name: 'me', level: () => 5, env, slots: { manufacturing: 10, science: 10, reaction: 10 }, running: [] };
const local: FreightSites = { materials: HOME, engineering: HOME, reaction: HOME, products: HOME };
const remote: FreightSites = { materials: JITA, engineering: HOME, reaction: HOME, products: JITA };
const courier: LegSettings = { ...defaultLeg(), mode: 'courier', courier: { perM3: 100, collateralPercent: 0, days: 2 } };

interface World {
  targets: PlanTarget[];
  build?: number[];
  sites?: FreightSites;
  legs?: Record<string, LegSettings>;
  stock?: Record<number, number>;
}

/** 和计划页一样：有执行记录就只算剩下的 */
function planSteps(world: World, run?: PlanRun, now = NOW) {
  const sites = world.sites ?? local;
  const legs = world.legs ?? {};
  const ledger = run && ledgerOf(run);
  const onHand = ledger && usable(ledger);
  const plan = resolvePlan({
    book,
    env,
    targets: ledger ? remainingTargets(world.targets, ledger) : world.targets,
    overrides: Object.fromEntries((world.build ?? []).map((typeID) => [typeID, 'build' as const])),
    autoMethod: (typeID) => (world.targets.some((target) => target.typeID === typeID) ? 'build' : 'buy'),
    stock: onHand ? Object.fromEntries(onHand) : world.stock,
    onHand,
  });
  const extra = ledger && stockCargo(plan, sites, ledger, world.targets);
  const freightInput = { sites, state: { legs }, volumes, materialPrices: prices, productPrices: prices, contexts: new Map<string, LegContext>(), extra };
  const freight = planFreight(plan, freightInput);
  const base = planTransport(plan, freight, sites);
  const transport = ledger && extra ? withArrivals(base, plan, freight, sites, ledger, extra, now) : base;
  const assignment = assignJobs({ plan, book, members: [member], transport });
  const steps = buildSteps({
    plan,
    freight,
    sites,
    freightInput,
    assignment,
    shopping: shoppingLines(plan, prices, onHand),
    targets: world.targets,
    delivered: assignment.makespan + Math.max(0, ...transport.outbound.map((step) => step.seconds)),
    netPrice: (typeID) => prices.get(typeID) ?? 1000,
    now,
    sold: ledger?.sold,
    revision: run ? run.revision + 1 : 0,
  });
  return { plan, steps, sites, links: openLinks(sites, (key) => legs[key]?.mode ?? 'none') };
}
const begin = (world: World) => {
  const { plan, steps, sites, links } = planSteps(world);
  return startRun(steps, plan, sites, links, NOW);
};
const replan = (world: World, run: PlanRun, now = NOW) => {
  const { steps, sites, links } = planSteps(world, run, now);
  return replaceOpen(run, steps, sites, links, now);
};
const find = (run: PlanRun, kind: RunStep['kind'], typeID?: number) => {
  // 先找产出它的，没有再找用到它的
  const open = run.steps.filter((entry) => entry.kind === kind && entry.status !== 'done');
  const has = (flows: Flow[]) => typeID === undefined || flows.some((flow) => flow.typeID === typeID);
  const step = open.find((entry) => has(entry.gives)) ?? open.find((entry) => has(entry.takes));
  if (!step) throw new Error(`no ${kind} ${typeID}`);
  return step;
};
/** 从头做到尾 */
const finishAll = (run: PlanRun, now = NOW) => {
  let current = run;
  for (let guard = 0; guard < 200 && current.steps.some((step) => step.status !== 'done'); guard += 1) {
    const { ready, doing } = boardOf(current);
    const next = doing[0] ?? ready[0];
    if (!next) break;
    current = finishStep(current, next.id, now);
  }
  return current;
};

const ship: World = { targets: [{ typeID: T.ship, quantity: 10 }], build: [T.component, T.widget] };
const far: World = { ...ship, sites: remote, legs: { [`in:${JITA}:${HOME}`]: courier, [`out:${HOME}:${JITA}`]: courier } };
const frigate: World = { targets: [{ typeID: T.frigate, quantity: 20 }] };

describe('开始执行', () => {
  it('一开始能做的只有采购，全部做完时手上不剩也不缺', () => {
    const run = begin(ship);
    const board = boardOf(run);
    expect(new Set(board.ready.map((step) => step.kind))).toEqual(new Set(['buy']));
    expect(board.blocked.every(({ state }) => state.missing.length === 0)).toBe(true);
    const done = finishAll(run);
    expect(done.steps.every((step) => step.status === 'done')).toBe(true);
    expect(ledgerOf(done).sold.get(T.ship)).toBe(10);
  });
  it('有运输时：材料买好要先运到，成品运走才能卖', () => {
    let run = begin(far);
    for (const step of boardOf(run).ready) run = finishStep(run, step.id, NOW);
    const { ready } = boardOf(run);
    expect(ready.map((step) => step.kind)).toEqual(['haul']);
    expect(ready[0]!.leg).toMatchObject({ from: JITA, to: HOME, mode: 'courier' });
    expect(finishAll(run).steps.every((step) => step.status === 'done')).toBe(true);
  });
  it('没选运法的两地之间，东西直接能用', () => {
    const run = begin({ ...ship, sites: remote });
    expect(run.steps.some((step) => step.kind === 'haul')).toBe(false);
    expect(finishAll(run).steps.every((step) => step.status === 'done')).toBe(true);
  });
  it('发明的计划也能走完：拷贝、发明、制造依次解锁', () => {
    const run = begin(frigate);
    expect(run.steps.some((step) => step.job?.kind === 'invention')).toBe(true);
    expect(boardOf(run).blocked.every(({ state }) => state.missing.length === 0)).toBe(true);
    expect(finishAll(run).steps.every((step) => step.status === 'done')).toBe(true);
  });
  it('用到的库存记进开始时手上的货', () => {
    const run = begin({ ...ship, stock: { [T.trit]: 500 } });
    expect(run.opening).toEqual([{ typeID: T.trit, quantity: 500, place: 0 }]);
    expect(finishAll(run).steps.every((step) => step.status === 'done')).toBe(true);
  });
});

describe('更新进度', () => {
  it('开始就扣材料，做完才得到东西；重新来过就恢复', () => {
    let run = begin(ship);
    for (const step of boardOf(run).ready) run = finishStep(run, step.id, NOW);
    const job = find(run, 'job', T.component);
    const before = usable(ledgerOf(run));
    run = startStep(run, job.id, NOW);
    expect(ledgerOf(run).held.get(HOME)?.get(T.component) ?? 0).toBe(0);
    expect(ledgerOf(run).coming).toHaveLength(1);
    expect(usable(ledgerOf(resetStep(run, job.id)))).toEqual(before);
  });
  it('分几次买：够数才算完成，全部清零就回到没开始', () => {
    let run = begin(ship);
    const { id, gives } = find(run, 'buy', T.trit);
    const total = gives[0]!.quantity;
    run = recordPart(run, id, NOW, { got: { [T.trit]: 100 }, paid: 500 });
    expect(run.steps.find((step) => step.id === id)).toMatchObject({ status: 'doing', paid: 500 });
    expect(ledgerOf(run).held.get(HOME)!.get(T.trit)).toBe(100);
    expect(recordPart(run, id, NOW, { got: { [T.trit]: total } }).steps.find((step) => step.id === id)!.status).toBe('done');
    expect(recordPart(run, id, NOW, { got: { [T.trit]: 0 } }).steps.find((step) => step.id === id)!.status).toBe('todo');
  });
  it('前面还没做完的步骤按先后列出来', () => {
    const run = begin(far);
    const before = openBefore(run, find(run, 'sell').id);
    expect(before).toHaveLength(run.steps.length - 1);
    let current = run;
    for (const step of before) {
      expect(stepState(current, step).ready).toBe(true);
      current = finishStep(current, step.id, NOW);
    }
  });
  it('延误会把后面的都往后推', () => {
    let run = begin(far);
    for (const step of boardOf(run).ready) run = finishStep(run, step.id, NOW);
    const haul = find(run, 'haul');
    run = startStep(run, haul.id, NOW);
    const planned = runTotals(run, NOW).finish;
    const late = delayStep(run, haul.id, NOW + 5 * DAY);
    expect(runTotals(late, NOW).finish - planned).toBe(3 * DAY);
    expect(projectTimes(late, NOW).get(haul.id)!.end).toBe(NOW + 5 * DAY);
    expect(openIssues(late).map((step) => step.id)).toEqual([haul.id]);
  });
  it('花费：没填按计划，填了按实际；缺价格时合计没有', () => {
    const run = begin(ship);
    const buy = find(run, 'buy', T.trit);
    const { cost } = runTotals(run, NOW);
    expect(runTotals(finishStep(run, buy.id, NOW), NOW).cost).toBeCloseTo(cost, 6);
    expect(runTotals(finishStep(run, buy.id, NOW, { paid: buy.cost! + 1000 }), NOW).spent).toBeCloseTo(buy.cost! + 1000, 6);
    const unknown = { ...run, steps: run.steps.map((step) => (step.id === buy.id ? { ...step, cost: undefined } : step)) };
    expect(runTotals(unknown, NOW).cost).toBeNaN();
  });
});

describe('缺东西', () => {
  it('几步合用一种材料：单看都够、合起来不够时，后开工的那步算缺', () => {
    const job = (id: string, start: number): RunStep => ({
      id,
      kind: 'job',
      status: 'todo',
      takes: [{ typeID: 7, quantity: 1, place: HOME }],
      gives: [{ typeID: 8, quantity: 1, place: HOME }],
      start,
      end: start + DAY,
    });
    const run = { ...begin(ship), steps: [job('b', NOW + DAY), job('a', NOW)], opening: [{ typeID: 7, quantity: 1, place: HOME }] };
    expect(shortages(run)).toEqual(new Map([['b', [{ typeID: 7, quantity: 1, place: HOME }]]]));
    expect(shortages({ ...run, opening: [{ typeID: 7, quantity: 2, place: HOME }] }).size).toBe(0);
  });
});

describe('重排', () => {
  it('什么都没变时，重排前后一样', () => {
    const run = begin(far);
    const diff = diffRuns(run, replan(far, run), NOW);
    expect(diff.buys).toEqual([]);
    expect(diff.jobs).toEqual([]);
    expect(diff.after.finish).toBe(diff.before.finish);
    expect(diff.after.cost).toBeCloseTo(diff.before.cost, 4);
  });
  it('做到一半重排，也不多买不多造', () => {
    let run = begin(far);
    for (const step of boardOf(run).ready) run = finishStep(run, step.id, NOW);
    run = finishStep(run, find(run, 'haul').id, NOW);
    const job = find(run, 'job', T.component);
    run = startStep(run, job.id, NOW);
    const next = replan(far, run);
    expect(next.steps.filter((step) => step.kind === 'buy' && step.status === 'todo')).toEqual([]);
    expect(next.steps.find((step) => step.id === job.id)?.status).toBe('doing');
    expect(finishAll(next).steps.every((step) => step.status === 'done')).toBe(true);
  });
  it('运来的材料丢了：重新买、重新运，做完的不动', () => {
    let run = begin(far);
    for (const step of boardOf(run).ready) run = finishStep(run, step.id, NOW);
    const haul = find(run, 'haul');
    run = finishStep(run, haul.id, NOW, { got: {}, issue: 'lost', earned: 1000 });
    expect(boardOf(run).blocked.some(({ state }) => state.missing.length > 0)).toBe(true);
    const next = replan(far, run);
    const diff = diffRuns(run, next, NOW);
    const lost = new Map(haul.gives.map((flow) => [flow.typeID, flow.quantity]));
    expect(new Map(diff.buys.map((flow) => [flow.typeID, flow.quantity]))).toEqual(lost);
    expect(diff.after.earned).toBe(1000);
    expect(diff.after.cost).toBeGreaterThan(diff.before.cost);
    expect(openIssues(next)).toEqual([]);
    expect(next.steps.find((step) => step.id === haul.id)).toMatchObject({ status: 'done', issue: 'lost' });
    expect(finishAll(next).steps.every((step) => step.status === 'done')).toBe(true);
    expect(next.previous!.steps).toBe(run.steps);
  });
  it('成品运丢了一半：只补造一半', () => {
    let run = begin(far);
    for (const step of openBefore(run, find(run, 'sell').id).slice(0, -1)) run = finishStep(run, step.id, NOW);
    run = finishStep(run, find(run, 'haul', T.ship).id, NOW, { got: { [T.ship]: 5 }, issue: 'lost' });
    const next = replan(far, run);
    const made = next.steps.filter((step) => step.status === 'todo' && step.job?.typeID === T.ship).reduce((sum, step) => sum + step.job!.runs, 0);
    expect(made).toBe(5);
    expect(finishAll(next).steps.every((step) => step.status === 'done')).toBe(true);
  });
  it('买到一部分的采购接着原来那一步', () => {
    let run = begin(ship);
    const { id, gives, cost } = find(run, 'buy', T.trit);
    run = recordPart(run, id, NOW, { got: { [T.trit]: 100 }, paid: 999 });
    const step = replan(ship, run).steps.find((entry) => entry.id === id)!;
    expect(step.gives[0]!.quantity).toBe(gives[0]!.quantity);
    expect(step.cost).toBeCloseTo(cost! * (1 - 100 / gives[0]!.quantity) + 999, 4);
  });
  it('发明没成功：补发明，手上的材料先用', () => {
    let run = begin(frigate);
    const invention = find(run, 'job', T.coreA);
    for (const step of [...openBefore(run, invention.id), find(run, 'buy', T.trit)]) run = finishStep(run, step.id, NOW);
    const bpc = invention.gives[0]!.typeID;
    run = finishStep(run, invention.id, NOW, { got: { [bpc]: 0 } });
    expect(openIssues(run)[0]).toMatchObject({ id: invention.id, issue: 'failed' });
    const next = replan(frigate, run);
    expect(next.steps.some((step) => step.status === 'todo' && step.job?.kind === 'invention')).toBe(true);
    expect(next.steps.some((step) => step.status === 'todo' && step.kind === 'buy' && step.gives[0]!.typeID === T.trit)).toBe(false);
    expect(finishAll(next).steps.every((step) => step.status === 'done')).toBe(true);
  });
});

describe('对上游戏里的任务', () => {
  const rowOf = (step: RunStep, patch: Partial<RawJob> = {}): RawJob => ({
    job_id: 1,
    activity_id: step.job!.kind === 'invention' ? 8 : step.job!.kind === 'copying' ? 5 : 1,
    blueprint_type_id: step.job!.blueprintTypeID,
    product_type_id: step.job!.kind === 'manufacturing' ? step.job!.typeID : undefined,
    runs: step.job!.runs,
    status: 'active',
    start_date: new Date(NOW + 3600_000).toISOString(),
    end_date: new Date(NOW + 2 * DAY).toISOString(),
    cost: 777,
    ...patch,
  });
  const ready = () => {
    let run = begin(ship);
    for (const step of boardOf(run).ready) run = finishStep(run, step.id, NOW);
    return { run, step: find(run, 'job', T.component) };
  };

  it('完全一样的自动记成进行中，交付后记成完成', () => {
    const { run, step } = ready();
    const first = matchJobs(run, [rowOf(step)], NOW + DAY);
    expect(first.updated).toEqual([step.id]);
    expect(first.run.steps.find((entry) => entry.id === step.id)).toMatchObject({ status: 'doing', dueAt: NOW + 2 * DAY, paid: 777, jobIds: [1] });
    expect(matchJobs(first.run, [rowOf(step)], NOW + DAY).updated).toEqual([]);
    const second = matchJobs(first.run, [rowOf(step, { status: 'delivered' })], NOW + 3 * DAY);
    expect(second.run.steps.find((entry) => entry.id === step.id)).toMatchObject({ status: 'done', doneAt: NOW + 2 * DAY, issue: undefined });
  });
  it('流程数不同、更早开的、前面没做完的都要用户确认', () => {
    const { run, step } = ready();
    const other = matchJobs(run, [rowOf(step, { runs: step.job!.runs + 1 })], NOW + DAY);
    expect(other).toMatchObject({ updated: [], suggestions: [{ stepId: step.id, reason: 'runs' }] });
    const early = matchJobs(run, [rowOf(step, { start_date: new Date(NOW - DAY).toISOString() })], NOW + DAY);
    expect(early).toMatchObject({ updated: [], suggestions: [{ reason: 'earlier' }] });
    const fresh = begin(ship);
    const { suggestions } = matchJobs(fresh, [rowOf(find(fresh, 'job', T.component))], NOW + DAY);
    expect(suggestions[0]).toMatchObject({ reason: 'before' });
    const accepted = acceptMatch(fresh, suggestions[0]!, NOW + DAY);
    expect(accepted.steps.filter((entry) => entry.status === 'done').map((entry) => entry.id)).toEqual(suggestions[0]!.before);
  });
  it('发明按实际成功次数记，少了就算有问题', () => {
    let run = begin(frigate);
    const invention = find(run, 'job', T.coreA);
    for (const step of openBefore(run, invention.id)) run = finishStep(run, step.id, NOW);
    const { run: next } = matchJobs(run, [rowOf(invention, { status: 'delivered', successful_runs: 1 })], NOW + 3 * DAY);
    const step = next.steps.find((entry) => entry.id === invention.id)!;
    expect(step.got).toEqual({ [invention.gives[0]!.typeID]: 1 });
    expect(step.issue).toBe('failed');
  });
  it('手动标成进行中的占槽位，对上游戏任务的不重复占', () => {
    const { run, step } = ready();
    expect(doingJobs(startStep(run, step.id, NOW), NOW, () => true)).toHaveLength(1);
    expect(doingJobs(matchJobs(run, [rowOf(step)], NOW + DAY).run, NOW, () => true)).toEqual([]);
  });
});

describe('存档', () => {
  it('存了再读一样；坏掉的字段丢掉，没有步骤就当作没开始', () => {
    let run = begin(far);
    run = recordPart(run, find(run, 'buy', T.trit).id, NOW, { got: { [T.trit]: 5 }, paid: 10 });
    const stored: unknown = JSON.parse(JSON.stringify(run));
    expect(JSON.parse(JSON.stringify(parseRun(stored)))).toEqual(stored);
    expect(parseRun({ ...run, steps: [] })).toBeUndefined();
    expect(parseRun({ ...run, steps: [...run.steps, { id: 'x', kind: 'job' }, run.steps[0]] })!.steps).toHaveLength(run.steps.length);
    expect(parseRun(undefined)).toBeUndefined();
  });
});
