/** 多份计划之间的槽位冲突：每份计划各自能排下，同时执行时同一个角色的槽位不够 */
import { projectTimes, type PlanRun, type RunStep } from './run';
import { poolOf, SLOT_POOLS, type SlotPool } from './slots';

/** 一个任务占着某个角色的一个槽位，毫秒时间戳 */
export interface SlotUse {
  memberId: string;
  pool: SlotPool;
  start: number;
  end: number;
}

/** 计划还要占用的槽位；counted 用来去掉已经算在进行中的任务里的步骤 */
export function slotUses(run: PlanRun, now: number, counted: (step: RunStep) => boolean = () => true): SlotUse[] {
  const times = projectTimes(run, now);
  return run.steps.flatMap((step) => {
    if (!step.job?.memberId || step.status === 'done' || !counted(step)) return [];
    const { start, end } = times.get(step.id)!;
    return end > now ? [{ memberId: step.job.memberId, pool: poolOf(step.job.kind), start: Math.max(now, start), end }] : [];
  });
}

/** 还没开始执行的计划，存下来的槽位占用：从开始执行起多少分钟 */
export type SavedUse = [memberId: string, pool: SlotPool, start: number, end: number];
const MINUTE = 60_000;
export const packUses = (uses: readonly SlotUse[], from: number): SavedUse[] =>
  uses.map((use) => [use.memberId, use.pool, Math.round((use.start - from) / MINUTE), Math.round((use.end - from) / MINUTE)]);
export const unpackUses = (saved: readonly SavedUse[], from: number): SlotUse[] =>
  saved.map(([memberId, pool, start, end]) => ({ memberId, pool, start: from + start * MINUTE, end: from + end * MINUTE }));
export const parseUses = (raw: unknown): SavedUse[] | undefined =>
  Array.isArray(raw)
    ? raw.filter(
        (entry): entry is SavedUse =>
          Array.isArray(entry) && typeof entry[0] === 'string' && SLOT_POOLS.includes(entry[1]) && Number.isFinite(entry[2]) && Number.isFinite(entry[3]) && entry[2] >= 0 && entry[3] >= entry[2],
      )
    : undefined;

export interface SlotConflict {
  memberId: string;
  pool: SlotPool;
  start: number;
  end: number;
  /** 最多的时候差几个槽位 */
  short: number;
  planIds: string[];
}

export interface ConflictInput {
  mine: readonly SlotUse[];
  others: readonly { planId: string; uses: readonly SlotUse[] }[];
  members: readonly { id: string; slots: Readonly<Record<SlotPool, number>> }[];
  /** 游戏里正在进行的任务 */
  running: readonly SlotUse[];
}

/** 间隔不到一小时的合成一段 */
const JOIN = 3_600_000;

/** 只列和这份计划有关的：这份计划在用槽位，加上别的计划就不够 */
export function slotConflicts({ mine, others, members, running }: ConflictInput): SlotConflict[] {
  const result: SlotConflict[] = [];
  for (const member of members) {
    for (const pool of SLOT_POOLS) {
      const here = (uses: readonly SlotUse[]) => uses.filter((use) => use.memberId === member.id && use.pool === pool && use.end > use.start);
      const own = here(mine);
      const rivals = others.flatMap(({ planId, uses }) => here(uses).map((use) => ({ ...use, planId })));
      if (!own.length || !rivals.length) continue;
      const events = [
        ...own.map((use) => ({ use, who: 'mine' })),
        ...here(running).map((use) => ({ use, who: 'running' })),
        ...rivals.map((use) => ({ use, who: use.planId })),
      ].flatMap(({ use, who }) => [
        { at: use.start, who, by: 1 },
        { at: use.end, who, by: -1 },
      ]);
      events.sort((a, b) => a.at - b.at);
      const active = new Map<string, number>();
      // 执行晚了，没开工的都往后推，看上去会叠在一起；一份计划自己最多只能占满全部槽位
      const using = (who: string) => Math.min(member.slots[pool], active.get(who) ?? 0);
      let current: SlotConflict | undefined;
      events.forEach((event, index) => {
        active.set(event.who, (active.get(event.who) ?? 0) + event.by);
        const until = events[index + 1]?.at;
        if (until === undefined || until === event.at) return;
        const fixed = using('mine') + (active.get('running') ?? 0);
        const busy = others.filter(({ planId }) => using(planId) > 0);
        const extra = busy.reduce((sum, { planId }) => sum + using(planId), 0);
        const short = Math.min(extra, fixed + extra - member.slots[pool]);
        if (!using('mine') || short <= 0) return;
        if (!current || event.at - current.end > JOIN) {
          current = { memberId: member.id, pool, start: event.at, end: until, short, planIds: [] };
          result.push(current);
        }
        current.end = until;
        current.short = Math.max(current.short, short);
        for (const { planId } of busy) if (!current.planIds.includes(planId)) current.planIds.push(planId);
      });
    }
  }
  return result.sort((a, b) => a.start - b.start || b.short - a.short);
}
