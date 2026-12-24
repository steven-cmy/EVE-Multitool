/**
 * 成品的优先级和要求完工的时间：排程先做哪些，赶不赶得上，赶不上时卡在哪一步。
 *
 * 完工指成品造好，不含运出。组件跟着用它的成品走，几种成品合用时按最紧急的那一种。
 */
import type { PlanTarget } from './resolve';
import { indexSteps, isOpen, ledgerOf, partial, projectTimes, stepState, type PlanRun, type RunStep } from './run';
import { poolOf, type SlotPool } from './slots';

export const PRIORITIES = ['high', 'normal', 'low'] as const;
export type Priority = (typeof PRIORITIES)[number];

export interface TargetGoal {
  /** 没有就是普通 */
  priority?: Exclude<Priority, 'normal'>;
  /** 要求完工的时间，毫秒时间戳 */
  due?: number;
}
export type TargetGoals = Record<number, TargetGoal>;

export const priorityOf = (goal: TargetGoal | undefined): Priority => goal?.priority ?? 'normal';

/** 只留现在的成品的，空的不留 */
export function parseGoals(raw: unknown, targets: readonly PlanTarget[]): TargetGoals {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, { priority?: unknown; due?: unknown } | null | undefined>;
  const result: TargetGoals = {};
  for (const { typeID } of targets) {
    const entry = v[typeID];
    const priority = entry?.priority === 'high' || entry?.priority === 'low' ? entry.priority : undefined;
    const due = typeof entry?.due === 'number' && Number.isFinite(entry.due) && entry.due > 0 ? entry.due : undefined;
    if (priority || due) result[typeID] = { ...(priority && { priority }), ...(due && { due }) };
  }
  return result;
}

/** 两份计划都要的成品：取更高的优先级和更早的时间 */
export function strictest(a: TargetGoal | undefined, b: TargetGoal | undefined): TargetGoal {
  const rank = Math.min(PRIORITIES.indexOf(priorityOf(a)), PRIORITIES.indexOf(priorityOf(b)));
  const due = Math.min(a?.due ?? Infinity, b?.due ?? Infinity);
  const priority = PRIORITIES[rank]!;
  return { ...(priority !== 'normal' && { priority }), ...(Number.isFinite(due) && { due }) };
}

/** 先看优先级，再看最晚什么时候必须开工（秒，只比先后）；没有时间要求的排在后面 */
export interface Urgency {
  rank: number;
  latest: number;
}
export const NOT_URGENT: Urgency = { rank: PRIORITIES.length, latest: Infinity };
export const compareUrgency = (a: Urgency, b: Urgency): number => a.rank - b.rank || (a.latest === b.latest ? 0 : a.latest - b.latest);
export const goalUrgency = (goal: TargetGoal | undefined): Urgency => ({
  rank: PRIORITIES.indexOf(priorityOf(goal)),
  latest: goal?.due === undefined ? Infinity : goal.due / 1000,
});

// ---------------------------------------------------------------------------
// 赶不赶得上
// ---------------------------------------------------------------------------

/** slot 等空闲槽位，original 等蓝图原版空出，work 步骤本身的时间，skill 没有角色能做 */
export type BlockKind = 'slot' | 'original' | 'work' | 'skill';
export interface Blocker {
  kind: BlockKind;
  step: RunStep;
  /** 同一种步骤合计多少秒 */
  seconds: number;
  pool?: SlotPool;
}

export interface TargetTiming {
  typeID: number;
  due?: number;
  /** 预计或实际完工；排不出来时没有 */
  finish?: number;
  done: boolean;
  /** 晚多少秒，0 就是赶得上；排不出来时没有 */
  late?: number;
  blocker?: Blocker;
}

/** 一分钟以内不算晚 */
const TOLERANCE = 60;

/** 看不出是谁做的步骤算作同一种：同一个活动、同一种产物 */
const sameKind = (kind: BlockKind, step: RunStep) => `${kind}:${step.job ? `${step.job.kind}:${step.job.typeID}` : step.id}`;

export function targetTimings(run: PlanRun, targets: readonly PlanTarget[], goals: TargetGoals, now: number): TargetTiming[] {
  const times = projectTimes(run, now);
  const byId = new Map(run.steps.map((step) => [step.id, step]));
  const ledger = ledgerOf(run);
  const index = indexSteps(run);
  const waits = new Map<string, RunStep[]>();
  const waitingOf = (step: RunStep): RunStep[] => {
    const known = waits.get(step.id);
    if (known) return known;
    const list = !isOpen(step) || (step.status === 'doing' && !partial(step)) ? [] : stepState(run, step, ledger, index).waiting.map((id) => byId.get(id)!);
    waits.set(step.id, list);
    return list;
  };
  const endOf = (step: RunStep) => times.get(step.id)!.end;
  const startOf = (step: RunStep) => times.get(step.id)!.start;
  /** 最快什么时候能好：分批采购和运输是有意排晚的，不算它们拖了时间 */
  const soonest = (step: RunStep) =>
    step.kind === 'buy' && !step.self ? now : step.leg?.key.startsWith('in:') && step.status === 'todo' ? now + (step.end - step.start) : endOf(step);

  /** 从这一步往前，每一步都要做完才行；有没人能做的就排不出来 */
  const unmanned = (from: readonly RunStep[]): RunStep | undefined => {
    const seen = new Set(from);
    for (const step of seen) {
      if (step.job && !step.job.memberId && step.status === 'todo') return step;
      for (const other of waitingOf(step)) seen.add(other);
    }
    return undefined;
  };
  /** 沿着最晚的一条线往回走，记下每一段花在哪里 */
  const chainOf = (last: RunStep): Blocker[] => {
    const found = new Map<string, Blocker>();
    const add = (kind: BlockKind, step: RunStep, seconds: number) => {
      if (!(seconds > 0)) return;
      const key = sameKind(kind, step);
      const entry = found.get(key) ?? { kind, step, seconds: 0, pool: step.job && poolOf(step.job.kind) };
      entry.seconds += seconds;
      found.set(key, entry);
    };
    const seen = new Set<RunStep>();
    for (let step: RunStep | undefined = last; step && !seen.has(step); ) {
      seen.add(step);
      add('work', step, (endOf(step) - Math.max(now, startOf(step))) / 1000);
      const before: RunStep[] = waitingOf(step);
      const next: RunStep | undefined = before.reduce<RunStep | undefined>((best, other) => (!best || soonest(other) > soonest(best) ? other : best), undefined);
      if (step.job && step.status === 'todo') add(step.job.original ? 'original' : 'slot', step, (startOf(step) - Math.max(now, next ? soonest(next) : now)) / 1000);
      step = next;
    }
    return [...found.values()];
  };
  const longest = (list: readonly Blocker[]) => list.reduce<Blocker | undefined>((best, entry) => (!best || entry.seconds > best.seconds ? entry : best), undefined);

  return targets.map(({ typeID }): TargetTiming => {
    const { due } = goals[typeID] ?? {};
    const making = run.steps.filter((step) => step.job?.typeID === typeID || (step.kind === 'planet' && step.gives.some((flow) => flow.typeID === typeID)));
    const open = making.filter(isOpen);
    const missing = unmanned(open);
    if (missing) return { typeID, due, done: false, blocker: { kind: 'skill', step: missing, seconds: 0, pool: poolOf(missing.job!.kind) } };
    if (!open.length) {
      const finish = making.length ? Math.max(...making.map(endOf)) : now;
      return { typeID, due, done: true, finish, late: lateness(finish, due) };
    }
    const last = open.reduce((a, b) => (endOf(b) > endOf(a) ? b : a));
    const finish = endOf(last);
    const late = lateness(finish, due);
    if (!late) return { typeID, due, done: false, finish, late };
    const chain = chainOf(last);
    const idle = chain.filter((entry) => entry.kind !== 'work');
    // 不用等就能赶上的，写等得最久的那一步；否则写时间最长的那一步
    const enough = idle.reduce((sum, entry) => sum + entry.seconds, 0) >= late;
    return { typeID, due, done: false, finish, late, blocker: longest(enough ? idle : chain) };
  });
}

function lateness(finish: number, due: number | undefined): number {
  const late = due === undefined ? 0 : (finish - due) / 1000;
  return late > TOLERANCE ? late : 0;
}
