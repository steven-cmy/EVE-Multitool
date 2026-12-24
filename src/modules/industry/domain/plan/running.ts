/**
 * 在跑任务（ESI industry/jobs 的只读展示，纯函数）：
 *  - 占用对应角色的槽位（active / paused / ready 都占：完工后要交付才释放槽位）；
 *  - 计划里同一产物已经有任务在跑时给出提示，避免重复开工；可选把在制品产出按库存计。
 * ESI 活动号：1 制造，3 / 4 时间 / 材料研究，5 拷贝，7 逆向工程，8 发明，9 / 11 反应。
 * 9 与 11 都按反应处理（ESI 文档与 SDE 的编号不完全一致，估算）。
 */
import { poolOf, type SlotPool } from './slots';
import type { PlanJob, ResolvedPlan } from './resolve';
import type { RecipeBook } from './types';

/** ESI 任务行里这里用到的字段（EsiJobRow 结构兼容） */
export interface RawJob {
  job_id: number;
  activity_id: number;
  blueprint_type_id: number;
  product_type_id?: number;
  runs: number;
  status: string;
  start_date: string;
  end_date: string;
  /** 交付的时间 */
  completed_date?: string;
  /** 发明成功了几次 */
  successful_runs?: number;
  /** 开工时付的任务费 */
  cost?: number;
}

export const ACTIVITY_POOL: Record<number, SlotPool> = {
  1: 'manufacturing',
  3: 'science',
  4: 'science',
  5: 'science',
  7: 'science',
  8: 'science',
  9: 'reaction',
  11: 'reaction',
};

/** 占着槽位的状态 */
const OCCUPYING = new Set(['active', 'paused', 'ready']);

export interface RunningJob {
  jobId: number;
  /** 所属 ESI 角色 */
  characterId: number;
  pool: SlotPool;
  activityId: number;
  blueprintTypeID: number;
  productTypeID?: number;
  runs: number;
  status: string;
  endDate: string;
  /** 距离完工还剩多少秒（ready = 0，但仍占槽位直到交付） */
  remainingSeconds: number;
}

export function parseRunning(rows: readonly RawJob[], characterId: number, now = Date.now()): RunningJob[] {
  const result: RunningJob[] = [];
  for (const row of rows) {
    const pool = ACTIVITY_POOL[row.activity_id];
    if (!pool || !OCCUPYING.has(row.status)) continue;
    const end = Date.parse(row.end_date);
    result.push({
      jobId: row.job_id,
      characterId,
      pool,
      activityId: row.activity_id,
      blueprintTypeID: row.blueprint_type_id,
      productTypeID: row.product_type_id,
      runs: Math.max(1, Math.round(row.runs) || 1),
      status: row.status,
      endDate: row.end_date,
      remainingSeconds: row.status === 'ready' || !Number.isFinite(end) ? 0 : Math.max(0, Math.round((end - now) / 1000)),
    });
  }
  return result.sort((a, b) => a.remainingSeconds - b.remainingSeconds || a.jobId - b.jobId);
}

/** 各槽位池被占用的个数 */
export function occupied(running: readonly RunningJob[]): Record<SlotPool, number> {
  const count: Record<SlotPool, number> = { manufacturing: 0, science: 0, reaction: 0 };
  for (const job of running) count[job.pool]++;
  return count;
}

/** 在跑的制造 / 反应任务将产出多少（按配方每流程产量）：产物 typeID → 数量 */
export function inProgressOutputs(running: readonly RunningJob[], book: RecipeBook): Map<number, number> {
  const output = new Map<number, number>();
  for (const job of running) {
    if (job.pool === 'science' || job.productTypeID === undefined) continue;
    const recipe = book.get(job.productTypeID);
    if (!recipe || recipe.blueprintTypeID !== job.blueprintTypeID) continue;
    output.set(job.productTypeID, (output.get(job.productTypeID) ?? 0) + job.runs * recipe.outputQuantity);
  }
  return output;
}

export interface DuplicateJob {
  typeID: number;
  kind: PlanJob['kind'];
  /** 已在跑的流程数 / 尝试数 */
  runningRuns: number;
  /** 计划里同一产物的流程数 */
  plannedRuns: number;
}

/** 计划里的任务和已在跑的任务撞上了（同产物同活动）：提示不要重复开工 */
export function findDuplicates(plan: ResolvedPlan, running: readonly RunningJob[]): DuplicateJob[] {
  const planned = new Map<string, DuplicateJob>();
  for (const job of plan.jobs) {
    const key = `${job.kind}:${job.typeID}`;
    const entry = planned.get(key);
    if (entry) entry.plannedRuns += job.runs;
    else planned.set(key, { typeID: job.typeID, kind: job.kind, runningRuns: 0, plannedRuns: job.runs });
  }
  for (const job of running) {
    for (const entry of planned.values()) {
      const jobPlan = plan.jobs.find((candidate) => candidate.kind === entry.kind && candidate.typeID === entry.typeID);
      if (!jobPlan || poolOf(entry.kind) !== job.pool) continue;
      const matches =
        entry.kind === 'manufacturing' || entry.kind === 'reaction'
          ? job.productTypeID === entry.typeID && job.blueprintTypeID === jobPlan.blueprintTypeID
          : job.blueprintTypeID === jobPlan.blueprintTypeID &&
            job.activityId === (entry.kind === 'invention' ? 8 : 5);
      if (matches) entry.runningRuns += job.runs;
    }
  }
  return [...planned.values()].filter((entry) => entry.runningRuns > 0);
}
