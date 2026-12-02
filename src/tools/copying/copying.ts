/**
 * 蓝图拷贝（BPO → BPC）的纯计算（不依赖 Vue / Pinia / axios）。
 *
 * 公式取自 EVE University Wiki「Research」页（CC BY-SA，2026-12-02 读取，只引用公式与数字）：
 * - 基础拷贝时间 = 产物制造时间 × 80%（SDE 的 copying.time 已经是这个值：Armageddon 14400 = 18000 × 0.8），
 *   总时间 = copying.time × 每份流程数 × 拷贝份数；BPO 的 TE 不影响；
 * - Science 技能每级 −5% 拷贝时间；Advanced Industry 每级 −3%（Wiki 说明它缩短制造与研究时间，是否包含拷贝未证实）；
 * - 任务费 = EIV × 0.02 × 每份流程数 × 拷贝份数 × (成本指数 × 建筑加成 + 设施税 + SCC + Alpha 税)，
 *   EIV 取产物的制造材料（ME0，1 流程）× adjusted_price（见 ../industry/copying.ts）。
 * - 实验室槽位：基础 1 + Laboratory Operation + Advanced Laboratory Operation。
 *
 * 核对状态见 formulaSources.ts：时间基数与任务费形状由夹具 06（Armageddon，Otitoh）核对，
 * 数值差 0.56%（截图没显示成本指数与设施税）、技能系数 0.85 的来源未定，所以整体仍标“估算”。
 */
import { copyingJobCost, copyingBaseTimeSeconds, type CopyingInput } from '../industry/copying';
import type { JobCostBreakdown } from '../industry/manufacturing';
import { SKILL_TIME_PERCENT, rigFactor, skillTimeFactor, type SecurityClass } from '../blueprints/science';

export { copyingJobCost, copyingBaseTimeSeconds, type CopyingInput };

export interface CopyTimeInput {
  science: number;
  advancedIndustry: number;
  /** 建筑时间系数（NPC 为 1） */
  structureTime: number;
  rigTimePercent: number;
  security: SecurityClass;
}

/** 技能 × 建筑 × 改装件的拷贝时间系数 */
export const copyTimeFactor = (input: CopyTimeInput): number =>
  skillTimeFactor(input.science, SKILL_TIME_PERCENT.science) *
  skillTimeFactor(input.advancedIndustry, SKILL_TIME_PERCENT.advancedIndustry) *
  input.structureTime *
  rigFactor(input.rigTimePercent, input.security);

export interface CopyingPlanInput {
  /** SDE copying.time：1 个流程的基础拷贝时间（秒） */
  sdeSeconds: number;
  /** 每份拷贝的流程数（1 ～ maxProductionLimit） */
  runsPerCopy: number;
  /** 拷贝份数（job runs） */
  copies: number;
  /** 把拷贝拆成几个任务同时跑（受实验室槽位限制）；每个任务做若干份 */
  jobs: number;
  timeFactor: number;
  eiv: number;
  costIndex: number;
  costBonus: number;
  facilityTax: number;
  sccSurcharge: number;
  alphaTax: number;
  alpha: boolean;
}

export interface CopyingPlan {
  /** 产出的总流程数 = 每份流程数 × 份数 */
  outputRuns: number;
  /** 未计技能的基础总时间（秒） */
  baseSeconds: number;
  /** 所有任务的总工作时间（秒，取整） */
  totalSeconds: number;
  /** 拆成 jobs 个任务并行时，最长的那个任务的耗时（墙钟时间） */
  wallSeconds: number;
  /** 实际使用的任务数（不超过份数） */
  jobs: number;
  fee: number;
  feeBreakdown: JobCostBreakdown;
  feePerRun: number;
  feePerCopy: number;
}

const toInt = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Math.floor(Number.isFinite(value) ? value : min)));

export function computeCopying(input: CopyingPlanInput): CopyingPlan {
  const runsPerCopy = toInt(input.runsPerCopy, 1, Number.MAX_SAFE_INTEGER);
  const copies = toInt(input.copies, 1, Number.MAX_SAFE_INTEGER);
  const jobs = toInt(input.jobs, 1, copies);
  const baseSeconds = copyingBaseTimeSeconds(input.sdeSeconds, runsPerCopy, copies);
  const totalSeconds = Math.round(baseSeconds * input.timeFactor);
  const perJobCopies = Math.ceil(copies / jobs);
  const wallSeconds = Math.round(copyingBaseTimeSeconds(input.sdeSeconds, runsPerCopy, perJobCopies) * input.timeFactor);
  const feeBreakdown = copyingJobCost({
    eiv: input.eiv,
    runsPerCopy,
    copies,
    costIndex: input.costIndex,
    costBonus: input.costBonus,
    facilityTax: input.facilityTax,
    sccSurcharge: input.sccSurcharge,
    alphaTax: input.alphaTax,
    alpha: input.alpha,
  });
  const outputRuns = runsPerCopy * copies;
  return {
    outputRuns,
    baseSeconds,
    totalSeconds,
    wallSeconds,
    jobs,
    fee: feeBreakdown.total,
    feeBreakdown,
    feePerRun: feeBreakdown.total / outputRuns,
    feePerCopy: feeBreakdown.total / copies,
  };
}

/**
 * 供发明工具调用：拷一份 1 流程的 T1 蓝图拷贝（发明的输入）的费用与时间。
 * 费用只由 EIV 和成本参数决定，和任务数无关。
 */
export function singleRunCopy(
  input: Omit<CopyingPlanInput, 'runsPerCopy' | 'copies' | 'jobs'>,
): { fee: number; seconds: number } {
  const plan = computeCopying({ ...input, runsPerCopy: 1, copies: 1, jobs: 1 });
  return { fee: plan.fee, seconds: plan.totalSeconds };
}

/** 单个蓝图拷贝的最大流程数：SDE 的 maxProductionLimit（缺省 1） */
export const maxRunsPerCopy = (maxProductionLimit: number | undefined): number =>
  Math.max(1, Math.floor(maxProductionLimit ?? 1));

export interface AmortizeInput {
  /** 拷贝费用摊到每个流程上 */
  feePerRun: number;
  /** 每个流程的制造材料成本 */
  materialCostPerRun: number;
  /** 每个流程产出的物品数 × 单价，用来看拷贝费占产物价值的比例；0 = 不比较 */
  productValuePerRun: number;
}

export interface Amortized {
  /** 拷贝费占材料成本的比例 */
  shareOfMaterials: number;
  /** 拷贝费占产物价值的比例（没有产物价格时为 undefined） */
  shareOfProduct: number | undefined;
}

export const amortize = (input: AmortizeInput): Amortized => ({
  shareOfMaterials: input.materialCostPerRun > 0 ? input.feePerRun / input.materialCostPerRun : Number.NaN,
  shareOfProduct: input.productValuePerRun > 0 ? input.feePerRun / input.productValuePerRun : undefined,
});
