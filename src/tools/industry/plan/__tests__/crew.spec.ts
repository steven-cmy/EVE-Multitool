import { describe, expect, it } from 'vitest';
import { ADVANCED_INDUSTRY_SKILL_TYPE_ID, INDUSTRY_SKILL_TYPE_ID } from '../../constants';
import { assignJobs, quoteJob, skillGap, type CrewMember } from '../assign';
import { projectRounds, surplusOf } from '../carry';
import { planJobs } from '../jobs';
import { optimize } from '../optimize';
import { summarizePlan } from '../profit';
import { resolvePlan } from '../resolve';
import { findDuplicates, inProgressOutputs, occupied, parseRunning, type RawJob } from '../running';
import { SLOT_SKILL_NAMES, missingSlotSkills, poolOf, poolSeconds, slotCounts, type SlotCounts } from '../slots';
import { defaultCrew, parseCrew, parsePlanState } from '../state';
import type { Recipe, RecipeBook } from '../types';
import { T, fakeBook, fakeEnv, fakeParams, fakePrices } from './world';

// 构造的槽位技能与专精技能 id（不是真实 typeID）
const S = { mp: 9101, amp: 9102, lab: 9103, alab: 9104, mr: 9105, amr: 9106 };
const SLOT_IDS = {
  massProduction: S.mp,
  advancedMassProduction: S.amp,
  laboratoryOperation: S.lab,
  advancedLaboratoryOperation: S.alab,
  massReactions: S.mr,
  advancedMassReactions: S.amr,
};
const SHIP_SKILL = 9001;
const REACTION_SKILL = 9002;

/** 带技能要求的世界：Ship 需要 SHIP_SKILL 3 级，Polymer 反应需要 REACTION_SKILL 1 级 */
const book = (): RecipeBook => {
  const base = fakeBook();
  const withSkills = (id: number, requiredSkills: Recipe['requiredSkills']) => base.set(id, { ...base.get(id)!, requiredSkills });
  withSkills(T.ship, [{ typeID: SHIP_SKILL, level: 3 }]);
  withSkills(T.polymer, [{ typeID: REACTION_SKILL, level: 1 }]);
  // 组件蓝图只能做 2 流程 / 任务，方便造出多个任务
  base.set(T.component, { ...base.get(T.component)!, maxProductionLimit: 2 });
  return base;
};

const member = (id: string, levels: Record<number, number>, slotsOverride?: Partial<SlotCounts>, running: CrewMember['running'] = []): CrewMember => {
  const level = (skillID: number | undefined) => (skillID === undefined ? 0 : (levels[skillID] ?? 0));
  return {
    id,
    name: id,
    level: (skillID: number) => level(skillID),
    env: fakeEnv({ level }),
    slots: { ...slotCounts((id) => level(id), SLOT_IDS), ...slotsOverride },
    running,
  };
};

/** A：全 V，3 制造槽；B：没有工业技能、没有 Ship 技能，2 制造槽 */
const A_LEVELS = {
  [INDUSTRY_SKILL_TYPE_ID]: 5,
  [ADVANCED_INDUSTRY_SKILL_TYPE_ID]: 5,
  [SHIP_SKILL]: 5,
  [REACTION_SKILL]: 5,
  [S.mp]: 2,
};
const B_LEVELS = { [S.mp]: 1 };

describe('槽位', () => {
  it('槽位 = 1 + 两个技能等级；没查到 typeID 的技能按 0 级', () => {
    const level = (id: number) => ({ [S.mp]: 5, [S.amp]: 5, [S.lab]: 3, [S.mr]: 2 })[id] ?? 0;
    expect(slotCounts(level, SLOT_IDS)).toEqual({ manufacturing: 11, science: 4, reaction: 3 });
    expect(slotCounts(level, { massProduction: S.mp })).toEqual({ manufacturing: 6, science: 1, reaction: 1 });
    expect(missingSlotSkills({ massProduction: 1 })).toHaveLength(Object.keys(SLOT_SKILL_NAMES).length - 1);
  });
  it('拷贝 / 发明占科研槽位', () => {
    expect([poolOf('manufacturing'), poolOf('copying'), poolOf('invention'), poolOf('reaction')]).toEqual(['manufacturing', 'science', 'science', 'reaction']);
    expect(poolSeconds([{ kind: 'copying', seconds: 5 }, { kind: 'invention', seconds: 7 }, { kind: 'manufacturing', seconds: 1 }])).toEqual({ manufacturing: 1, science: 12, reaction: 0 });
  });
});

describe('多角色：同一任务不同角色结果不同', () => {
  const plan = resolvePlan({ targets: [{ typeID: T.component, quantity: 50 }], overrides: {}, book: book(), env: fakeEnv() });
  it('工业技能不同 → 耗时不同，任务费相同（技能不影响任务费）', () => {
    const a = member('A', A_LEVELS);
    const b = member('B', B_LEVELS);
    const job = plan.jobs[0]!;
    const qa = quoteJob(a, job, plan, book())!;
    const qb = quoteJob(b, job, plan, book())!;
    // 每级 Industry -4%、Advanced Industry -3%：0 级比 5 级慢 1 / (0.8 × 0.85)
    expect(qb.seconds / qa.seconds).toBeCloseTo(1 / (0.8 * 0.85), 2);
    expect(qb.cost).toBeCloseTo(qa.cost, 6);
  });
  it('技能缺口按蓝图要求算', () => {
    expect(skillGap(member('B', B_LEVELS), book().get(T.ship)!.requiredSkills)).toEqual([{ typeID: SHIP_SKILL, level: 3 }]);
    expect(skillGap(member('A', A_LEVELS), book().get(T.ship)!.requiredSkills)).toEqual([]);
  });
});

describe('任务拆分与取整', () => {
  it('流程上限 2 → 10 流程拆成 5 个任务；每任务各自取整，材料合计不少于合并取整', () => {
    const env = fakeEnv();
    const recipe = book().get(T.component)!;
    const split = planJobs(env, recipe, 10, 10, 20, recipe.maxProductionLimit);
    expect(split.jobs).toHaveLength(5);
    const merged = env.runJob(recipe, 10, 10, 20).materials;
    for (const material of split.materials) {
      const whole = merged.find((m) => m.typeID === material.typeID)!.quantity;
      expect(material.quantity).toBeGreaterThanOrEqual(whole);
    }
    // 每个任务至少需要的流程数（保底不低于流程数）
    for (const job of split.jobs) for (const m of job.materials) expect(m.quantity).toBeGreaterThanOrEqual(job.runs);
  });
  it('每任务最长小时：比蓝图上限更紧就按它拆，标 hours', () => {
    const recipe = { ...book().get(T.widget)!, maxProductionLimit: 1000 };
    const free = planJobs(fakeEnv(), recipe, 40, 10, 20, 1000);
    expect(free.jobs).toHaveLength(1);
    const perRun = free.longestSeconds / 40;
    const capped = planJobs({ ...fakeEnv(), maxJobSeconds: perRun * 10.5 }, recipe, 40, 10, 20, 1000);
    expect(capped.limit).toBe('hours');
    expect(capped.jobs).toHaveLength(4);
    expect(capped.jobs.reduce((s, j) => s + j.runs, 0)).toBe(40);
    // 比蓝图上限更松的上限不起作用
    expect(planJobs({ ...fakeEnv(), maxJobSeconds: perRun * 100000 }, recipe, 40, 10, 20, 1000).limit).toBe('none');
  });
});

describe('分配与排程', () => {
  const targets = [{ typeID: T.component, quantity: 250 }]; // 10 流程 → 5 个任务
  const plan = resolvePlan({ targets, overrides: {}, book: book(), env: fakeEnv() });

  it('槽位不足：5 个任务、A 3 槽 + B 2 槽 → 一轮做完；只有 A（3 槽）→ 2 轮', () => {
    const a = member('A', A_LEVELS);
    const b = member('B', B_LEVELS);
    expect(a.slots.manufacturing).toBe(3);
    expect(b.slots.manufacturing).toBe(2);
    const both = assignJobs({ plan, book: book(), members: [a, b] });
    expect(both.jobCount).toBe(5);
    expect(both.rounds).toBe(1);
    expect(both.warnings.filter((w) => w.kind === 'overSlots')).toEqual([]);
    const only = assignJobs({ plan, book: book(), members: [a] });
    expect(only.rounds).toBe(2);
    expect(only.warnings).toContainEqual({ kind: 'overSlots', pool: 'manufacturing', jobs: 5, slots: 3 });
    expect(only.makespan).toBeGreaterThan(both.makespan);
  });

  it('在跑任务占槽位：A 有 2 个在跑 → 只剩 1 个空槽', () => {
    const runs = parseRunning(
      [
        { job_id: 1, activity_id: 1, blueprint_type_id: 1100, product_type_id: T.component, runs: 2, status: 'active', start_date: '2030-01-01T00:00:00Z', end_date: '2030-01-01T02:00:00Z' },
        { job_id: 2, activity_id: 1, blueprint_type_id: 1100, product_type_id: T.component, runs: 2, status: 'ready', start_date: '2030-01-01T00:00:00Z', end_date: '2030-01-01T01:00:00Z' },
      ],
      1,
      Date.parse('2030-01-01T01:00:00Z'),
    );
    expect(runs.map((r) => r.remainingSeconds)).toEqual([0, 3600]);
    const busy = member('A', A_LEVELS, undefined, runs);
    const result = assignJobs({ plan, book: book(), members: [busy] });
    expect(result.warnings).toContainEqual({ kind: 'overSlots', pool: 'manufacturing', jobs: 5, slots: 1 });
    const load = result.loads[0]!.pools.manufacturing;
    expect(load.occupied).toBe(2);
    // 先开的任务从最早空出来的槽位（ready 的）开始
    const starts = [...result.assignments.values()].map((x) => x.start).sort((x, y) => x - y);
    expect(starts[0]).toBe(0);
  });

  it('技能不足的角色不会被分到需要该技能的任务；没人够用时给警告和缺口', () => {
    const shipPlan = resolvePlan({ targets: [{ typeID: T.ship, quantity: 1 }], overrides: { [T.component]: 'buy', [T.widget]: 'buy' }, book: book(), env: fakeEnv() });
    const a = member('A', A_LEVELS);
    const b = member('B', B_LEVELS);
    const ok = assignJobs({ plan: shipPlan, book: book(), members: [b, a] });
    expect(ok.assignments.get('manufacturing:102:0')!.memberId).toBe('A');
    expect(ok.warnings).toEqual([]);
    const none = assignJobs({ plan: shipPlan, book: book(), members: [b] });
    expect(none.warnings).toContainEqual({ kind: 'noEligible', key: 'manufacturing:102:0', typeID: T.ship, missing: [{ typeID: SHIP_SKILL, level: 3 }] });
    expect(none.assignments.get('manufacturing:102:0')!.memberId).toBeUndefined();
  });

  it('手动指定：能做就听用户的；技能不够就忽略并警告', () => {
    const a = member('A', A_LEVELS);
    const b = member('B', B_LEVELS);
    const manual = assignJobs({ plan, book: book(), members: [a, b], manual: { 'manufacturing:100:0': 'B' } });
    expect(manual.assignments.get('manufacturing:100:0')).toMatchObject({ memberId: 'B', manual: true });
    const shipPlan = resolvePlan({ targets: [{ typeID: T.ship, quantity: 1 }], overrides: { [T.component]: 'buy', [T.widget]: 'buy' }, book: book(), env: fakeEnv() });
    const bad = assignJobs({ plan: shipPlan, book: book(), members: [a, b], manual: { 'manufacturing:102:0': 'B' } });
    expect(bad.assignments.get('manufacturing:102:0')).toMatchObject({ memberId: 'A', manual: false });
    expect(bad.warnings).toContainEqual({ kind: 'manualIneligible', key: 'manufacturing:102:0', typeID: T.ship, memberId: 'B', missing: [{ typeID: SHIP_SKILL, level: 3 }] });
  });

  it('先后约束：材料任务先于使用它的任务；完工时间 ≥ 关键路径', () => {
    const chain = resolvePlan({ targets: [{ typeID: T.ship, quantity: 1 }], overrides: {}, book: book(), env: fakeEnv() });
    const result = assignJobs({ plan: chain, book: book(), members: [member('A', A_LEVELS)] });
    const end = (key: string) => result.assignments.get(key)!.end;
    const start = (key: string) => result.assignments.get(key)!.start;
    expect(start('manufacturing:102:0')).toBeGreaterThanOrEqual(end('manufacturing:101:0'));
    expect(start('manufacturing:101:0')).toBeGreaterThanOrEqual(end('manufacturing:100:0'));
    expect(result.makespan).toBeGreaterThanOrEqual(chain.criticalSeconds - 1);
  });

  it('反应走反应槽位池', () => {
    const reactionPlan = resolvePlan({ targets: [{ typeID: T.polymer, quantity: 1000 }], overrides: {}, book: book(), env: fakeEnv() });
    const result = assignJobs({ plan: reactionPlan, book: book(), members: [member('A', A_LEVELS), member('B', B_LEVELS)] });
    expect(result.poolJobs.reaction).toBe(reactionPlan.jobs.length);
    for (const a of result.assignments.values()) {
      expect(a.pool).toBe('reaction');
      expect(a.memberId).toBe('A'); // B 没有 REACTION_SKILL
    }
  });

  it('发明成功率随科学技能变化：技能高的角色期望耗时更短', () => {
    const t2 = resolvePlan({ targets: [{ typeID: T.frigate, quantity: 5 }], overrides: {}, book: book(), env: fakeEnv() });
    const invent = t2.jobs.find((j) => j.kind === 'invention')!;
    const strong = member('A', { ...A_LEVELS, 21790: 5, 3402: 5, 3403: 5 });
    const weak = member('B', { ...B_LEVELS, 21790: 1, 3402: 1, 3403: 1 });
    expect(quoteJob(weak, invent, t2, book())!.seconds).toBeGreaterThan(quoteJob(strong, invent, t2, book())!.seconds);
  });
});

describe('剩余产物与结转', () => {
  const input = (stock?: Record<number, number>) => ({
    targets: [{ typeID: T.ship, quantity: 1 }],
    overrides: { [T.widget]: 'buy' as const },
    book: book(),
    env: fakeEnv(),
    stock,
  });
  it('任务整批产出的多余部分显示出来（目标除外）', () => {
    const plan = resolvePlan(input());
    // Ship 需要 3 Component → 1 流程 × 25 个，多出 22
    expect(surplusOf(plan)).toEqual([{ typeID: T.component, quantity: 22 }]);
  });
  it('结转：第 2 轮用第 1 轮多出来的组件，不再开组件任务；不结转则每轮都开', () => {
    const carry = projectRounds(input(), 3, true);
    const independent = projectRounds(input(), 3, false);
    expect(carry.rounds.map((r) => r.plan.nodes.get(T.component)!.runs)).toEqual([1, 0, 0]);
    expect(independent.rounds.map((r) => r.plan.nodes.get(T.component)!.runs)).toEqual([1, 1, 1]);
    expect(carry.rounds[1]!.carried[T.component]).toBe(3);
    expect(carry.rounds[2]!.leftover[T.component]).toBe(25 - 9);
    expect(carry.totals.jobs).toBeLessThan(independent.totals.jobs);
    expect(carry.totals.leaves.get(T.pye) ?? 0).toBeLessThan(independent.totals.leaves.get(T.pye)!);
  });
  it('库存逐轮被用掉，不会重复抵扣', () => {
    const rounds = projectRounds(input({ [T.component]: 4 }), 2, false);
    // 第 1 轮用 3 个库存，剩 1；第 2 轮只能抵 1 个
    expect(rounds.rounds.map((r) => r.plan.nodes.get(T.component)!.fromStock)).toEqual([3, 1]);
  });
});

describe('库存抵扣进入最优推荐', () => {
  it('有库存时买 / 造比较扣掉库存：库存够用的物品不开任务', () => {
    const prices = fakePrices();
    const base = { targets: [{ typeID: T.ship, quantity: 2 }], overrides: {}, book: book(), env: fakeEnv(), prices, objective: 'minCost' as const };
    const without = optimize(base);
    const withStock = optimize({ ...base, stock: { [T.component]: 100 } });
    expect(without.plan.nodes.get(T.component)!.runs).toBeGreaterThan(0);
    expect(withStock.plan.nodes.get(T.component)!.runs).toBe(0);
    expect(withStock.plan.nodes.get(T.component)!.fromStock).toBeGreaterThan(0);
  });
});

describe('槽位进入最优推荐（maxIskPerHour）', () => {
  // 把成品价压低到 3000：利润薄，最高每小时 ISK 的最优仍然自造组件和 Widget（节省密度：组件 ≈ 7.4 万 / 小时，Widget ≈ 5 千 / 小时）
  const prices = fakePrices();
  prices.set(T.ship, 3000);
  const base = {
    targets: [{ typeID: T.ship, quantity: 6 }],
    overrides: {},
    book: book(),
    env: fakeEnv(),
    prices,
    objective: 'maxIskPerHour' as const,
    score: (p: ReturnType<typeof resolvePlan>) => ({ profit: summarizePlan(p, prices, prices, { salesTax: 0, brokerFee: 0 }).profit, seconds: p.totalSeconds }),
  };
  it('没有限额：不触发', () => {
    expect(optimize(base).capacity).toBeUndefined();
  });
  it('限额不够：把「自造节省 ÷ 任务小时」最低的自造节点改成买，任务秒数下降；固定与目标不动', () => {
    const free = optimize(base);
    const freeUsage = poolSeconds(free.plan.jobs).manufacturing;
    expect([T.component, T.widget].map((id) => free.plan.nodes.get(id)!.method)).toEqual(['build', 'build']);
    const result = optimize({ ...base, capacity: { manufacturing: freeUsage * 0.6 } });
    expect(result.capacity).toBeDefined();
    const usage = poolSeconds(result.plan.jobs).manufacturing;
    expect(usage).toBeLessThan(freeUsage);
    // 密度更低的 Widget 先被改成买，组件保留
    expect(result.capacity!.dropped).toEqual([T.widget]);
    expect(result.plan.nodes.get(T.component)!.method).toBe('build');
    for (const typeID of result.capacity!.dropped) {
      expect(typeID).not.toBe(T.ship);
      expect(result.plan.nodes.get(typeID)!.method).toBe('buy');
      expect(result.evaluations.get(typeID)!.reasons).toContain('slotLimit');
    }
    // 固定为造的节点即使超限也不动
    const pinned = optimize({ ...base, overrides: { [T.component]: 'build', [T.widget]: 'build' }, capacity: { manufacturing: 1 } });
    expect(pinned.plan.nodes.get(T.component)!.method).toBe('build');
    expect(pinned.capacity!.stillOver).toContain('manufacturing');
  });
  it('限额足够：什么都不改', () => {
    const result = optimize({ ...base, capacity: { manufacturing: 1e12, reaction: 1e12, science: 1e12 } });
    expect(result.capacity!.dropped).toEqual([]);
    expect(result.capacity!.stillOver).toEqual([]);
  });
});

describe('在跑任务（ESI）', () => {
  const NOW = Date.parse('2030-06-01T12:00:00Z');
  const rows: RawJob[] = [
    { job_id: 1, activity_id: 1, blueprint_type_id: 1100, product_type_id: T.component, runs: 4, status: 'active', start_date: '2030-06-01T10:00:00Z', end_date: '2030-06-01T14:00:00Z' },
    { job_id: 2, activity_id: 9, blueprint_type_id: 2201, product_type_id: T.polymer, runs: 2, status: 'active', start_date: '2030-06-01T10:00:00Z', end_date: '2030-06-01T13:00:00Z' },
    { job_id: 3, activity_id: 8, blueprint_type_id: 5002, product_type_id: 5001, runs: 3, status: 'active', start_date: '2030-06-01T10:00:00Z', end_date: '2030-06-01T20:00:00Z' },
    { job_id: 4, activity_id: 1, blueprint_type_id: 1100, product_type_id: T.component, runs: 4, status: 'delivered', start_date: '2030-06-01T00:00:00Z', end_date: '2030-06-01T01:00:00Z' },
    { job_id: 5, activity_id: 4, blueprint_type_id: 1100, runs: 1, status: 'cancelled', start_date: '2030-06-01T00:00:00Z', end_date: '2030-06-01T01:00:00Z' },
  ];
  const running = parseRunning(rows, 77, NOW);
  it('只收占槽位的任务，按活动归池，算剩余秒数', () => {
    expect(running.map((r) => [r.jobId, r.pool, r.remainingSeconds])).toEqual([
      [2, 'reaction', 3600],
      [1, 'manufacturing', 7200],
      [3, 'science', 28800],
    ]);
    expect(occupied(running)).toEqual({ manufacturing: 1, science: 1, reaction: 1 });
  });
  it('在制品产出按配方产量折算；同产物同活动提示重复开工', () => {
    expect(inProgressOutputs(running, book()).get(T.component)).toBe(4 * 25);
    expect(inProgressOutputs(running, book()).get(T.polymer)).toBe(2 * 100);
    const plan = resolvePlan({ targets: [{ typeID: T.frigate, quantity: 5 }, { typeID: T.component, quantity: 100 }], overrides: {}, book: book(), env: fakeEnv() });
    const dup = findDuplicates(plan, running);
    expect(dup).toContainEqual({ typeID: T.component, kind: 'manufacturing', runningRuns: 4, plannedRuns: 4 });
    expect(dup.find((d) => d.kind === 'invention')).toMatchObject({ typeID: T.frigate, runningRuns: 3 });
  });
});

describe('存档', () => {
  it('crew 缺省 / 损坏退回默认，轮数夹在范围内', () => {
    expect(parsePlanState({}).crew).toEqual(defaultCrew());
    expect(parseCrew({ memberIds: ['a', 3, 'a', 'b'], manual: { k: 'a', j: 5 }, rounds: 999, maxJobHours: -3, windowHours: 24, countRunning: true, carry: false })).toEqual({
      memberIds: ['a', 'b'],
      manual: { k: 'a' },
      maxJobHours: 0,
      windowHours: 24,
      countRunning: true,
      rounds: 50,
      carry: false,
    });
  });
});

void fakeParams;
