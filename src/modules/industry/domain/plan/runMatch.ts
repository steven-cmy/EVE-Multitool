/**
 * 拿游戏里的工业任务（ESI industry/jobs）更新执行进度：
 *  - 蓝图、产物、流程数都一样，开工时间在开始执行之后，前面的步骤也都做完了，才自动对上；
 *  - 拿不准的（流程数不同、更早就开了、前面还有没完成的步骤、任务被取消）只列出来，由用户确认。
 */
import type { RawJob, RunningJob } from './running';
import { finishStep, openBefore, startStep, type PlanRun, type RunStep } from './run';
import { poolOf } from './slots';
import type { JobKind } from './types';

/** 点「开始执行」之前几分钟就开了的任务也算 */
const HEAD_START = 10 * 60 * 1000;
const KIND_OF: Record<number, JobKind> = { 1: 'manufacturing', 5: 'copying', 8: 'invention', 9: 'reaction', 11: 'reaction' };
const ACTIVITY_OF: Record<JobKind, number> = { manufacturing: 1, copying: 5, invention: 8, reaction: 9 };
const LIVE = new Set(['active', 'paused', 'ready']);
const GONE = new Set(['cancelled', 'reverted']);

export type MatchReason = 'runs' | 'earlier' | 'before' | 'cancelled';
export interface MatchSuggestion {
  row: RawJob;
  stepId: string;
  reason: MatchReason;
  /** 要一起标成完成的步骤 */
  before: string[];
}

const time = (value: string | undefined) => {
  const at = value === undefined ? Number.NaN : Date.parse(value);
  return Number.isFinite(at) ? at : undefined;
};

const fits = (step: RunStep, row: RawJob) =>
  step.job !== undefined &&
  KIND_OF[row.activity_id] === step.job.kind &&
  row.blueprint_type_id === step.job.blueprintTypeID &&
  (step.job.kind === 'invention' || step.job.kind === 'copying' || row.product_type_id === undefined || row.product_type_id === step.job.typeID);

/** 游戏里这个任务实际得到多少：发明看成功了几次，其余按流程数的比例 */
function gotFrom(step: RunStep, row: RawJob): Record<number, number> | undefined {
  if (step.job!.kind === 'invention') {
    // 没写成功几次就不猜，按计划算
    if (row.successful_runs === undefined) return undefined;
    return Object.fromEntries(step.gives.map((flow) => [flow.typeID, row.successful_runs!]));
  }
  if (row.runs === step.job!.runs) return undefined;
  return Object.fromEntries(step.gives.map((flow) => [flow.typeID, (flow.quantity * row.runs) / step.job!.runs]));
}

/** 按这条任务更新这一步：在跑的记开工和完工时间，已交付的记完成 */
export function linkJob(run: PlanRun, stepId: string, row: RawJob, now: number): PlanRun {
  const step = run.steps.find((entry) => entry.id === stepId);
  if (!step?.job) return run;
  const end = time(row.end_date) ?? step.end;
  const started = startStep(run, stepId, time(row.start_date) ?? now, { dueAt: end, paid: row.cost ?? step.paid, jobIds: [row.job_id] });
  if (row.status !== 'delivered') return started;
  const got = gotFrom(step, row);
  return finishStep(started, stepId, Math.min(now, time(row.completed_date) ?? end), got ? { got } : {});
}

export interface MatchResult {
  run: PlanRun;
  /** 自动更新了哪些步骤 */
  updated: string[];
  suggestions: MatchSuggestion[];
}

export function matchJobs(run: PlanRun, rows: readonly RawJob[], now: number): MatchResult {
  const ignored = new Set(run.ignoredJobs);
  let next = run;
  const updated: string[] = [];
  const suggestions: MatchSuggestion[] = [];
  const byJob = new Map(rows.map((row) => [row.job_id, row]));

  // ---- 已经对上的：跟着游戏里的状态走 ----
  for (const step of run.steps) {
    const row = step.jobIds && byJob.get(step.jobIds[0]!);
    if (!row || step.status !== 'doing') continue;
    if (GONE.has(row.status)) {
      if (!ignored.has(row.job_id)) suggestions.push({ row, stepId: step.id, reason: 'cancelled', before: [] });
    } else if (row.status === 'delivered' || (time(row.end_date) ?? step.dueAt) !== step.dueAt) {
      next = linkJob(next, step.id, row, now);
      updated.push(step.id);
    }
  }

  // ---- 还没对上的 ----
  const used = new Set(run.steps.flatMap((step) => step.jobIds ?? []));
  const taken = new Set<string>();
  const free = rows
    .filter((row) => !used.has(row.job_id) && !ignored.has(row.job_id) && (LIVE.has(row.status) || row.status === 'delivered'))
    .map((row) => ({ row, start: time(row.start_date) ?? 0 }))
    .sort((a, b) => a.start - b.start || a.row.job_id - b.row.job_id);
  // 流程数一样的先对，剩下的再问
  const later: typeof free = [];
  for (const entry of free) {
    const { row, start } = entry;
    const early = start < run.startedAt - HEAD_START;
    if (early && row.status === 'delivered') continue;
    const open = next.steps
      .filter((step) => !taken.has(step.id) && !step.jobIds && step.status !== 'done' && fits(step, row) && step.job!.runs === row.runs)
      .sort((a, b) => Number(b.status === 'doing') - Number(a.status === 'doing') || a.start - b.start);
    const step = open[0];
    if (!step) {
      if (!early) later.push(entry);
      continue;
    }
    taken.add(step.id);
    const before = step.status === 'doing' ? [] : openBefore(next, step.id).map((other) => other.id);
    if (early || before.length) suggestions.push({ row, stepId: step.id, reason: early ? 'earlier' : 'before', before });
    else {
      next = linkJob(next, step.id, row, now);
      updated.push(step.id);
    }
  }
  for (const { row } of later) {
    const step = next.steps.find((entry) => !taken.has(entry.id) && !entry.jobIds && entry.status !== 'done' && fits(entry, row));
    if (!step) continue;
    taken.add(step.id);
    suggestions.push({ row, stepId: step.id, reason: 'runs', before: step.status === 'doing' ? [] : openBefore(next, step.id).map((other) => other.id) });
  }
  return { run: next, updated, suggestions };
}

/** 用户确认了一条拿不准的：前面的步骤一起标成完成，再对上 */
export function acceptMatch(run: PlanRun, suggestion: MatchSuggestion, now: number): PlanRun {
  const { row, stepId, reason } = suggestion;
  if (reason === 'cancelled') {
    // 取消的任务材料不退
    return finishStep(run, stepId, now, { got: {}, issue: 'failed' });
  }
  const at = Math.min(now, time(row.start_date) ?? now);
  const ready = suggestion.before.reduce((current, id) => finishStep(current, id, at), run);
  return linkJob(ready, stepId, row, now);
}

/** 手动标成进行中、没对上游戏任务的，也占着槽位 */
export function doingJobs(run: PlanRun, now: number, mine: (memberId: string | undefined) => boolean): RunningJob[] {
  return run.steps.flatMap((step, index) => {
    if (step.status !== 'doing' || !step.job || step.jobIds || !mine(step.job.memberId)) return [];
    const end = step.dueAt ?? step.end;
    return [
      {
        jobId: -1 - index,
        characterId: 0,
        pool: poolOf(step.job.kind),
        activityId: ACTIVITY_OF[step.job.kind],
        blueprintTypeID: step.job.blueprintTypeID,
        productTypeID: step.job.typeID,
        runs: step.job.runs,
        status: 'active',
        endDate: new Date(end).toISOString(),
        remainingSeconds: Math.max(0, Math.round((end - now) / 1000)),
      },
    ];
  });
}
