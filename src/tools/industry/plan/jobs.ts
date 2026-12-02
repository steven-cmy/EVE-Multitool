/**
 * 任务拆分与逐任务计算。
 * 单个任务受 ① 蓝图（BPC 剩余流程 / SDE maxProductionLimit）与 ② 30 天时长限制，
 * 超出就拆成多个任务；材料取整按任务各做一次（见 manufacturing.ts 顶部的取整规则），
 * 所以合并后的材料数是各任务取整后相加，不是合并流程数后取整一次。
 */
import { maxRunsPerJob as reactionMaxRuns, splitRuns as reactionSplit } from '@/tools/reaction/reaction';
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
  limit: 'blueprint' | 'duration' | 'none';
}

/** 单流程耗时（秒）：用 1000 流程的耗时折算，避免取整到秒带来的误差 */
export const secondsPerRun = (env: PlanEnv, recipe: Recipe, me: number, te: number): number =>
  env.runJob(recipe, 1000, me, te).timeSeconds / 1000;

export function planJobs(env: PlanEnv, recipe: Recipe, runs: number, me: number, te: number, runLimit: number): JobPlan {
  const perRun = secondsPerRun(env, recipe, me, te);
  let perJob: number[];
  let maxRuns: number;
  let limit: JobPlan['limit'];
  if (recipe.kind === 'reaction') {
    maxRuns = reactionMaxRuns(perRun, runLimit);
    perJob = reactionSplit(runs, maxRuns);
    const byDuration = reactionMaxRuns(perRun, undefined);
    limit = perJob.length === 1 ? 'none' : byDuration < Math.max(1, Math.floor(runLimit)) ? 'duration' : 'blueprint';
  } else {
    const split = manufacturingSplit(runs, runLimit, perRun);
    perJob = split.perJob;
    maxRuns = split.maxRunsPerJob;
    limit = split.limit;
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
