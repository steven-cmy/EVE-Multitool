/**
 * 甘特图数据（界面用）：把排程结果摆成「角色 × 槽位」的行，算出每个任务的余量和关键路径。
 *
 * 余量 = 这个任务最多能晚多久完工而不影响整份计划；除了材料先后，同一个槽位上后面排着的任务也算进去。
 * 余量为 0 的就是关键任务：它们晚，整份计划就晚。
 */
import { jobDependencies, type AssignResult, type CrewMember } from './assign';
import { WAIT_KEY, type Transport } from './freight';
import type { PlanJob, ResolvedPlan } from './resolve';
import { SLOT_POOLS, type SlotPool } from './slots';

export interface GanttBar {
  job: PlanJob;
  memberId: string;
  start: number;
  end: number;
  /** 材料已经齐了，但没有空槽位，多等的秒数 */
  wait: number;
  slack: number;
  critical: boolean;
}

export interface GanttLane {
  key: string;
  memberId: string;
  pool: SlotPool;
  /** 从 0 开始 */
  slot: number;
  /** 正在跑的任务还要占用多久 */
  busy: number;
  bars: GanttBar[];
}

export interface GanttLink {
  from: string;
  to: string;
  critical: boolean;
}

/** 一段路在时间轴上的位置 */
export interface GanttLeg {
  key: string;
  start: number;
  end: number;
  /** 每一批的出发和到达；组件是造好一批搬一批 */
  parts: { start: number; end: number; critical: boolean }[];
  slack: number;
  critical: boolean;
  /** 直接等这批货的任务；成品运出的没有 */
  waiting: string[];
}

export interface Gantt {
  lanes: GanttLane[];
  bars: Map<string, GanttBar>;
  links: GanttLink[];
  /** 没有角色能做的任务 */
  unassigned: PlanJob[];
  /** 最后一个任务完工 */
  makespan: number;
  legs: GanttLeg[];
  /** 成品运到；没有运输时等于 makespan */
  delivered: number;
}

const EPSILON = 0.5;

export function buildGantt(plan: ResolvedPlan, result: AssignResult, members: readonly Pick<CrewMember, 'id' | 'running'>[], transport?: Transport): Gantt {
  const jobOf = new Map(plan.jobs.map((job) => [job.key, job]));
  const lagStep = (from: string, to: string) => transport?.lag(jobOf.get(from)!, jobOf.get(to)!);
  const lagOf = (from: string, to: string) => lagStep(from, to)?.seconds ?? 0;
  const preds = jobDependencies(plan);
  const bars = new Map<string, GanttBar>();
  const lanes = new Map<string, GanttLane>();
  const unassigned: PlanJob[] = [];

  for (const member of members) {
    for (const pool of SLOT_POOLS) {
      member.running
        .filter((job) => job.pool === pool)
        .forEach((job, slot) => {
          const key = `${member.id}:${pool}:${slot}`;
          if (job.remainingSeconds > 0) lanes.set(key, { key, memberId: member.id, pool, slot, busy: job.remainingSeconds, bars: [] });
        });
    }
  }
  for (const job of plan.jobs) {
    const placed = result.assignments.get(job.key);
    if (!placed?.memberId) {
      unassigned.push(job);
      continue;
    }
    const ready = Math.max(
      0,
      ...(transport?.inbound(job) ?? []).map((step) => step.seconds),
      ...(preds.get(job.key) ?? []).map((key) => (result.assignments.get(key)?.memberId ? result.assignments.get(key)!.end + lagOf(key, job.key) : 0)),
    );
    const bar: GanttBar = {
      job,
      memberId: placed.memberId,
      start: placed.start,
      end: placed.end,
      wait: placed.start - ready > EPSILON ? placed.start - ready : 0,
      slack: 0,
      critical: false,
    };
    bars.set(job.key, bar);
    const key = `${placed.memberId}:${placed.pool}:${placed.slot}`;
    const lane = lanes.get(key) ?? { key, memberId: placed.memberId, pool: placed.pool, slot: placed.slot, busy: 0, bars: [] };
    lane.bars.push(bar);
    lanes.set(key, lane);
  }

  // ---- 余量：从最后完工的往回推 ----
  const nexts = new Map<string, { to: string; lag: number }[]>();
  const follow = (from: string, to: string, lag = 0) => (nexts.get(from) ?? nexts.set(from, []).get(from)!).push({ to, lag });
  const links: GanttLink[] = [];
  for (const [to, list] of preds) {
    if (!bars.has(to)) continue;
    for (const from of list) {
      if (!bars.has(from)) continue;
      follow(from, to, lagOf(from, to));
      links.push({ from, to, critical: false });
    }
  }
  for (const lane of lanes.values()) {
    lane.bars.sort((a, b) => a.start - b.start || a.end - b.end);
    lane.bars.slice(1).forEach((bar, index) => follow(lane.bars[index]!.job.key, bar.job.key));
  }
  const latestStart = new Map<string, number>();
  const latest = (key: string): number => {
    const known = latestStart.get(key);
    if (known !== undefined) return known;
    const bar = bars.get(key)!;
    const end = Math.min(result.makespan, ...(nexts.get(key) ?? []).map((next) => latest(next.to) - next.lag));
    bar.slack = Math.max(0, end - bar.end);
    bar.critical = bar.slack < EPSILON;
    latestStart.set(key, end - (bar.end - bar.start));
    return latestStart.get(key)!;
  };
  for (const key of bars.keys()) latest(key);
  for (const link of links) {
    const [from, to] = [bars.get(link.from)!, bars.get(link.to)!];
    link.critical = from.critical && to.critical && Math.abs(to.start - from.end - lagOf(link.from, link.to)) < EPSILON;
  }

  // ---- 运输 ----
  const legs = new Map<string, GanttLeg>();
  const place = (key: string, start: number, end: number, slack: number, job?: string) => {
    if (key === WAIT_KEY) return;
    const leg = legs.get(key) ?? { key, start, end, parts: [], slack, critical: false, waiting: [] };
    leg.start = Math.min(leg.start, start);
    leg.end = Math.max(leg.end, end);
    leg.slack = Math.min(leg.slack, slack);
    leg.critical = leg.slack < EPSILON;
    const part = leg.parts.find((entry) => Math.abs(entry.start - start) < EPSILON);
    if (part) part.critical ||= slack < EPSILON;
    else leg.parts.push({ start, end, critical: slack < EPSILON });
    if (job && !leg.waiting.includes(job)) leg.waiting.push(job);
    legs.set(key, leg);
  };
  for (const bar of bars.values()) {
    for (const step of transport?.inbound(bar.job) ?? []) place(step.key, step.start ?? 0, step.seconds, Math.max(0, latest(bar.job.key) - step.seconds), bar.job.key);
  }
  for (const link of links) {
    const step = lagStep(link.from, link.to);
    if (!step) continue;
    const { end } = bars.get(link.from)!;
    place(step.key, end, end + step.seconds, Math.max(0, latest(link.to) - end - step.seconds), link.to);
  }
  for (const step of transport?.outbound ?? []) place(step.key, result.makespan, result.makespan + step.seconds, 0);

  const order = new Map(members.map((member, index) => [member.id, index]));
  return {
    lanes: [...lanes.values()].sort(
      (a, b) =>
        (order.get(a.memberId) ?? 0) - (order.get(b.memberId) ?? 0) ||
        SLOT_POOLS.indexOf(b.pool) - SLOT_POOLS.indexOf(a.pool) ||
        a.slot - b.slot,
    ),
    bars,
    links,
    unassigned,
    makespan: result.makespan,
    legs: [...legs.values()],
    delivered: Math.max(result.makespan, ...(transport?.outbound ?? []).map((step) => result.makespan + step.seconds)),
  };
}

const grouped = (links: readonly GanttLink[], here: 'from' | 'to', there: 'from' | 'to') => {
  const result = new Map<string, string[]>();
  for (const link of links) (result.get(link[here]) ?? result.set(link[here], []).get(link[here])!).push(link[there]);
  return result;
};

/** 某些任务的全部前置和后续（含它们自己） */
export function relatedJobs(links: readonly GanttLink[], keys: readonly string[]): Set<string> {
  const result = new Set(keys);
  for (const [here, there] of [['from', 'to'], ['to', 'from']] as const) {
    const next = grouped(links, here, there);
    const seen = new Set(keys);
    // 边走边加，后加的也会走到
    for (const key of seen) for (const other of next.get(key) ?? []) seen.add(other);
    for (const key of seen) result.add(key);
  }
  return result;
}

/** 这些任务停下时，跟着做不了的全部任务（含它们自己） */
export function laterJobs(links: readonly GanttLink[], keys: readonly string[]): Set<string> {
  const next = grouped(links, 'from', 'to');
  const result = new Set(keys);
  for (const key of result) for (const other of next.get(key) ?? []) result.add(other);
  return result;
}

const HOUR = 3600;
const STEPS = [1, 2, 3, 6, 12, 24, 48, 72, 168, 336, 720].map((hours) => hours * HOUR);

/** 时间轴刻度：最多 count 格 */
export function timeTicks(seconds: number, count: number): number[] {
  const step = STEPS.find((value) => seconds / value <= Math.max(1, count)) ?? Math.ceil(seconds / Math.max(1, count) / (720 * HOUR)) * 720 * HOUR;
  const ticks: number[] = [];
  for (let at = 0; at <= seconds; at += step) ticks.push(at);
  return ticks;
}
