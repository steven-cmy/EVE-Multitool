/**
 * 任务拆分与逐任务计算。
 * 单个任务受 ① 蓝图（BPC 剩余流程 / SDE maxProductionLimit）与 ② 30 天时长限制，
 * 超出就拆成多个任务；材料取整按任务各做一次（见 manufacturing.ts 顶部的取整规则），
 * 所以合并后的材料数是各任务取整后相加，不是合并流程数后取整一次。
 */
import { maxRunsPerJob as reactionMaxRuns, splitRuns as reactionSplit } from '@/modules/industry/domain/jobs/reaction/reaction';
import { splitRuns as manufacturingSplit, type BaseMaterial } from '../manufacturing';
import type { JobCalc, PlanEnv } from './env';
import type { Recipe } from './types';

export interface RecipeJob extends JobCalc {
  runs: number;
}

export interface JobPlan {
  jobs: RecipeJob[];
  /** 各任务材料取整后相加 */
  materials: BaseMaterial[];
  jobCost: number;
  /** 各任务耗时之和（槽位 × 秒） */
  totalSeconds: number;
  /** 最长的一个任务（槽位足够时的墙钟时间） */
  longestSeconds: number;
  maxRunsPerJob: number;
  limit: 'blueprint' | 'duration' | 'hours' | 'none';
}

/** 单流程耗时（秒）：用 1000 流程的耗时折算，避免取整到秒带来的误差 */
export const secondsPerRun = (env: PlanEnv, recipe: Recipe, me: number, te: number): number =>
  env.runJob(recipe, 1000, me, te).timeSeconds / 1000;

export function planJobs(env: PlanEnv, recipe: Recipe, runs: number, me: number, te: number, runLimit: number): JobPlan {
  if (recipe.kind === 'planetary') {
    // 行星上生产不开工业任务，不占槽位
    const job = env.runJob(recipe, runs, me, te);
    return { jobs: [{ ...job, runs }], materials: job.materials, jobCost: job.jobCost, totalSeconds: 0, longestSeconds: 0, maxRunsPerJob: runs, limit: 'none' };
  }
  const perRun = secondsPerRun(env, recipe, me, te);
  // 用户设的「每任务最长小时」：比蓝图 / 30 天上限更紧时按它拆
  const capSeconds = env.maxJobSeconds ?? 0;
  const capRuns = capSeconds > 0 && perRun > 0 ? Math.max(1, Math.floor(capSeconds / perRun)) : Number.POSITIVE_INFINITY;
  let perJob: number[];
  let maxRuns: number;
  let limit: JobPlan['limit'];
  if (recipe.kind === 'reaction') {
    maxRuns = reactionMaxRuns(perRun, runLimit);
    const byDuration = reactionMaxRuns(perRun, undefined);
    const natural = maxRuns;
    maxRuns = Math.min(maxRuns, capRuns);
    perJob = reactionSplit(runs, maxRuns);
    limit =
      perJob.length === 1
        ? 'none'
        : maxRuns < natural
          ? 'hours'
          : byDuration < Math.max(1, Math.floor(runLimit))
            ? 'duration'
            : 'blueprint';
  } else {
    const natural = manufacturingSplit(runs, runLimit, perRun);
    const split = capRuns < natural.maxRunsPerJob ? manufacturingSplit(runs, capRuns, perRun) : natural;
    perJob = split.perJob;
    maxRuns = split.maxRunsPerJob;
    limit = split.jobs > 1 && capRuns < natural.maxRunsPerJob ? 'hours' : split.limit;
  }

  const cache = new Map<number, JobCalc>();
  const jobs: RecipeJob[] = perJob.map((jobRuns) => {
    let calc = cache.get(jobRuns);
    if (!calc) {
      calc = env.runJob(recipe, jobRuns, me, te);
      cache.set(jobRuns, calc);
    }
    return { ...calc, runs: jobRuns };
  });

  const quantities = new Map<number, number>();
  for (const job of jobs) {
    for (const material of job.materials) {
      quantities.set(material.typeID, (quantities.get(material.typeID) ?? 0) + material.quantity);
    }
  }
  return {
    jobs,
    materials: recipe.materials.map((material) => ({
      typeID: material.typeID,
      quantity: quantities.get(material.typeID) ?? 0,
    })),
    jobCost: jobs.reduce((sum, job) => sum + job.jobCost, 0),
    totalSeconds: jobs.reduce((sum, job) => sum + job.timeSeconds, 0),
    longestSeconds: Math.max(0, ...jobs.map((job) => job.timeSeconds)),
    maxRunsPerJob: maxRuns,
    limit,
  };
}
