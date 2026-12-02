/**
 * 科研任务（发明 / 拷贝）的拆分与计时。
 * 取整规则与制造一致：时间系数先乘完再取整一次，下限为流程数（每流程至少 1 秒）；任务费不取整；
 * 拆成多个任务后每个任务各自取整，所以合计可能与一个大任务差几秒。
 * 发明按尝试次数拆，拷贝按份数拆（计划里每次尝试拷 1 份 1 流程的 T1 拷贝）。
 * 各自的上限：单任务不超过 30 天，并且不超过用户设的「每任务最长小时」。
 */
import { MAX_JOB_SECONDS } from '../manufacturing';

/** 任务的流程数：期望尝试次数（小数）向上取整到 0.01 精度后再进位，与计划页其它地方一致 */
export const scienceRuns = (attempts: number): number => Math.max(1, Math.ceil(Math.round(attempts * 100) / 100));

/** 一个科研任务的耗时：每次尝试的精确秒数 × 次数，取整一次，不少于流程数 */
export const scienceJobSeconds = (attempts: number, perAttemptSeconds: number): number =>
  Math.max(scienceRuns(attempts), Math.round(attempts * perAttemptSeconds));

export interface AttemptSplit {
  /** 每个任务的尝试次数（最后一个可能是小数） */
  perJob: number[];
  /** 单任务最多的尝试次数 */
  maxPerJob: number;
  limit: 'duration' | 'hours' | 'none';
}

/**
 * 把期望尝试次数拆成若干任务。
 * 上限 = min(30 天, 用户小时上限) 能放下的整数次数，至少 1；
 * 前面的任务做满，最后一个任务拿余数（可以是小数，保持总期望不变）。
 */
export function splitAttempts(attempts: number, perAttemptSeconds: number, capSeconds: number): AttemptSplit {
  if (!(attempts > 0) || !Number.isFinite(attempts)) return { perJob: [], maxPerJob: 0, limit: 'none' };
  if (!(perAttemptSeconds > 0)) return { perJob: [attempts], maxPerJob: Math.ceil(attempts), limit: 'none' };
  const byDuration = Math.max(1, Math.floor(MAX_JOB_SECONDS / perAttemptSeconds));
  const byHours = capSeconds > 0 ? Math.max(1, Math.floor(capSeconds / perAttemptSeconds)) : Number.POSITIVE_INFINITY;
  const maxPerJob = Math.min(byDuration, byHours);
  const count = Math.max(1, Math.ceil(attempts / maxPerJob - 1e-9));
  const perJob: number[] = [];
  for (let index = 0; index < count - 1; index += 1) perJob.push(maxPerJob);
  perJob.push(attempts - maxPerJob * (count - 1));
  return {
    perJob,
    maxPerJob,
    limit: count === 1 ? 'none' : byHours < byDuration ? 'hours' : 'duration',
  };
}
