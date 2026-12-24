import { describe, expect, it } from 'vitest';
import { assignJobs, type CrewMember } from '../assign';
import { packUses, parseUses, slotConflicts, slotUses, unpackUses, type SlotUse } from '../conflicts';
import { parseGoals, strictest, targetTimings, type TargetGoals } from '../deadline';
import { planFreight, planTransport, type FreightSites } from '../freight';
import { mergePlans, parseSavedPlan } from '../plans';
import { resolvePlan, type PlanTarget } from '../resolve';
import { buildSteps, openLinks, startRun } from '../runSteps';
import { shoppingLines } from '../shopping';
import { defaultPlanState, parsePlanState, type PlanState } from '../state';
import { T, fakeBook, fakeEnv, fakePrices } from './world';

const NOW = Date.UTC(2026, 0, 1);
const HOUR = 3_600_000;
const book = fakeBook();
const env = fakeEnv();
const prices = fakePrices();
const sites: FreightSites = { materials: 1, engineering: 1, reaction: 1, products: 1 };
const crew = (manufacturing: number, running: CrewMember['running'] = [], level = 5): CrewMember => ({
  id: 'me',
  name: 'me',
  level: () => level,
  env,
  slots: { manufacturing, science: 1, reaction: 1 },
  running,
});

function schedule(targets: PlanTarget[], build: number[], goals: TargetGoals = {}, member = crew(1)) {
  const plan = resolvePlan({
    book,
    env,
    targets,
    overrides: Object.fromEntries(build.map((typeID) => [typeID, 'build' as const])),
    autoMethod: (typeID) => (targets.some((target) => target.typeID === typeID) ? 'build' : 'buy'),
  });
  const freightInput = { sites, state: { legs: {} }, volumes: new Map<number, number>(), materialPrices: prices, productPrices: prices, contexts: new Map() };
  const freight = planFreight(plan, freightInput);
  const assignment = assignJobs({ plan, book, members: [member], transport: planTransport(plan, freight, sites), goals });
  const steps = buildSteps({
    plan,
    freight,
    sites,
    freightInput,
    assignment,
    shopping: shoppingLines(plan, prices),
    targets,
    delivered: assignment.makespan,
    netPrice: () => 1000,
    now: NOW,
    revision: 0,
  });
  const run = startRun(steps, plan, sites, openLinks(sites, () => 'none'), NOW);
  const endOf = (typeID: number) => Math.max(...plan.jobs.filter((job) => job.typeID === typeID).map((job) => assignment.assignments.get(job.key)!.end));
  return { plan, assignment, run, endOf, timing: (typeID: number) => targetTimings(run, targets, goals, NOW).find((entry) => entry.typeID === typeID)! };
}

const pair: PlanTarget[] = [
  { typeID: T.booster, quantity: 50 },
  { typeID: T.widget, quantity: 40 },
];

describe('优先级和要求完工的时间', () => {
  it('一个槽位：优先级高的先做', () => {
    for (const [first, second] of [[T.booster, T.widget], [T.widget, T.booster]] as const) {
      const { endOf } = schedule(pair, [], { [first]: { priority: 'high' } });
      expect(endOf(first)).toBeLessThan(endOf(second));
      expect(schedule(pair, [], { [second]: { priority: 'low' } }).endOf(first)).toBe(endOf(first));
    }
  });
  it('同一级里有时间要求的先做，都有的先做最早必须开工的', () => {
    for (const [first, second] of [[T.booster, T.widget], [T.widget, T.booster]] as const) {
      const only = schedule(pair, [], { [first]: { due: NOW + 1000 * HOUR } });
      expect(only.endOf(first)).toBeLessThan(only.endOf(second));
      const both = schedule(pair, [], { [first]: { due: NOW + 10 * HOUR }, [second]: { due: NOW + 1000 * HOUR } });
      expect(both.endOf(first)).toBeLessThan(both.endOf(second));
    }
  });
  it('组件跟着要它的最紧急的成品走', () => {
    const targets = [{ typeID: T.ship, quantity: 1 }, { typeID: T.widget, quantity: 400 }];
    const { plan, assignment } = schedule(targets, [T.component], { [T.ship]: { priority: 'high' } });
    const component = plan.jobs.find((job) => job.typeID === T.component && job.kind === 'manufacturing');
    const widget = plan.jobs.filter((job) => job.typeID === T.widget).map((job) => assignment.assignments.get(job.key)!.start);
    expect(component).toBeDefined();
    expect(assignment.assignments.get(component!.key)!.start).toBeLessThan(Math.min(...widget));
  });
  it('同一个槽位上的任务不重叠', () => {
    const { assignment } = schedule([...pair, { typeID: T.ship, quantity: 2 }], [], { [T.ship]: { priority: 'high' } }, crew(2));
    const lanes = new Map<string, { start: number; end: number }[]>();
    for (const job of assignment.assignments.values()) {
      if (!job.memberId) continue;
      const key = `${job.pool}:${job.slot}`;
      lanes.set(key, [...(lanes.get(key) ?? []), job]);
    }
    for (const lane of lanes.values()) {
      lane.sort((a, b) => a.start - b.start);
      lane.slice(1).forEach((job, index) => expect(job.start).toBeGreaterThanOrEqual(lane[index]!.end));
    }
  });
});

describe('赶不赶得上', () => {
  it('写明晚多久；等槽位造成的写等槽位，本身做不完的写耗时', () => {
    const free = schedule(pair, [], { [T.widget]: { priority: 'high' } });
    const [first, second] = [free.endOf(T.widget), free.endOf(T.booster)];
    const goals: TargetGoals = { [T.widget]: { priority: 'high', due: NOW + first * 500 }, [T.booster]: { due: NOW + (second - 600) * 1000 } };
    const { timing } = schedule(pair, [], goals);
    expect(timing(T.widget).late).toBeCloseTo(first / 2, 0);
    expect(timing(T.widget).blocker).toMatchObject({ kind: 'work', step: { job: { typeID: T.widget } } });
    expect(timing(T.booster).late).toBeCloseTo(600, 0);
    expect(timing(T.booster).blocker).toMatchObject({ kind: 'slot', pool: 'manufacturing' });
    expect(timing(T.booster).blocker!.seconds).toBeCloseTo(first, 0);
  });
  it('赶得上、没有要求的不算晚', () => {
    const { timing, endOf } = schedule(pair, [], { [T.widget]: { due: NOW + 9000 * HOUR } });
    expect(timing(T.widget)).toMatchObject({ late: 0, done: false });
    expect(timing(T.widget).blocker).toBeUndefined();
    expect(timing(T.booster)).toMatchObject({ late: 0, finish: NOW + Math.round(endOf(T.booster) * 1000) });
  });
  it('没有角色能做：不给完工时间', () => {
    const skilled = fakeBook();
    skilled.set(T.widget, { ...skilled.get(T.widget)!, requiredSkills: [{ typeID: 1, level: 5 }] });
    const plan = resolvePlan({ book: skilled, env, targets: [pair[1]!], overrides: {} });
    const assignment = assignJobs({ plan, book: skilled, members: [crew(1, [], 0)] });
    const freightInput = { sites, state: { legs: {} }, volumes: new Map<number, number>(), materialPrices: prices, productPrices: prices, contexts: new Map() };
    const steps = buildSteps({ plan, freight: planFreight(plan, freightInput), sites, freightInput, assignment, shopping: [], targets: [pair[1]!], delivered: 0, netPrice: () => 1, now: NOW, revision: 0 });
    const [timing] = targetTimings(startRun(steps, plan, sites, [], NOW), [pair[1]!], { [T.widget]: { due: NOW } }, NOW);
    expect(timing).toMatchObject({ blocker: { kind: 'skill' } });
    expect(timing!.finish).toBeUndefined();
  });
});

describe('计划之间的槽位冲突', () => {
  const use = (start: number, end: number): SlotUse => ({ memberId: 'me', pool: 'manufacturing', start: NOW + start * HOUR, end: NOW + end * HOUR });
  const members = [crew(2)];
  it('写明哪几份、什么时候、差几个', () => {
    const found = slotConflicts({ mine: [use(0, 10), use(0, 4)], others: [{ planId: 'a', uses: [use(2, 6)] }, { planId: 'b', uses: [use(3, 12)] }], members, running: [] });
    expect(found).toEqual([{ memberId: 'me', pool: 'manufacturing', start: NOW + 2 * HOUR, end: NOW + 6 * HOUR, short: 2, planIds: ['a', 'b'] }]);
  });
  it('槽位够、或者这份计划没在用槽位时不提示', () => {
    expect(slotConflicts({ mine: [use(0, 4)], others: [{ planId: 'a', uses: [use(0, 9)] }], members, running: [] })).toEqual([]);
    expect(slotConflicts({ mine: [use(0, 1)], others: [{ planId: 'a', uses: [use(2, 9), use(2, 9), use(2, 9)] }], members, running: [] })).toEqual([]);
  });
  it('一份计划自己最多算占满全部槽位', () => {
    expect(slotConflicts({ mine: [use(0, 4), use(0, 4)], others: [{ planId: 'a', uses: [use(0, 9), use(0, 9), use(0, 9), use(0, 9)] }], members, running: [] })).toMatchObject([{ short: 2 }]);
  });
  it('游戏里正在进行的任务也占着', () => {
    expect(slotConflicts({ mine: [use(0, 4)], others: [{ planId: 'a', uses: [use(0, 9)] }], members, running: [use(0, 1)] })).toMatchObject([{ short: 1, end: NOW + HOUR }]);
  });
  it('存下来的占用换个开始时间再用；坏的丢掉', () => {
    const { run } = schedule(pair, []);
    const uses = slotUses(run, NOW);
    expect(uses.length).toBeGreaterThan(1);
    const saved = parseUses(JSON.parse(JSON.stringify(packUses(uses, NOW))))!;
    expect(Math.abs(unpackUses(saved, NOW + HOUR)[1]!.start - uses[1]!.start - HOUR)).toBeLessThanOrEqual(30_000);
    expect(parseUses([['me', 'nope', 0, 1], ['me', 'science', 5, 1], ['me', 'science', 0, 1]])).toEqual([['me', 'science', 0, 1]]);
    expect(parseSavedPlan('x', {}).uses).toBeUndefined();
  });
});

describe('存档与合并', () => {
  const plan = (patch: Partial<PlanState>): PlanState => ({ ...defaultPlanState(), ...patch });
  it('只留现在的成品的要求', () => {
    expect(parseGoals({ 5: { priority: 'high', due: 7 }, 6: { priority: 'x', due: -1 }, 9: { due: 3 } }, [{ typeID: 5, quantity: 1 }, { typeID: 6, quantity: 1 }])).toEqual({ 5: { priority: 'high', due: 7 } });
    expect(parsePlanState({ targets: [{ typeID: 5, quantity: 1 }], goals: { 5: { priority: 'low' } } }).goals).toEqual({ 5: { priority: 'low' } });
    expect(strictest({ priority: 'low', due: 9 }, { due: 5 })).toEqual({ due: 5 });
  });
  it('数量相加，要求取更严的，自制的都自制，角色合在一起', () => {
    const a = plan({ targets: [{ typeID: 5, quantity: 2 }], goals: { 5: { priority: 'low' } }, overrides: { 7: 'build' }, salePrices: { 5: 100 } });
    const b = plan({
      targets: [{ typeID: 5, quantity: 3 }, { typeID: 6, quantity: 1 }],
      goals: { 5: { priority: 'high', due: 8 }, 6: { due: 9 } },
      overrides: { 8: 'build' },
      salePrices: { 5: 200, 6: 300 },
      crew: { ...defaultPlanState().crew, memberIds: ['alt'], manual: { x: 'alt' } },
    });
    const merged = mergePlans(a, [b], 'main');
    expect(merged.targets).toEqual([{ typeID: 5, quantity: 5 }, { typeID: 6, quantity: 1 }]);
    expect(merged.goals).toEqual({ 5: { priority: 'high', due: 8 }, 6: { due: 9 } });
    expect(merged.overrides).toEqual({ 7: 'build', 8: 'build' });
    expect(merged.salePrices).toEqual({ 5: 100, 6: 300 });
    expect(merged.crew).toMatchObject({ memberIds: ['main', 'alt'], manual: {} });
    expect(merged.run).toBeUndefined();
  });
});
