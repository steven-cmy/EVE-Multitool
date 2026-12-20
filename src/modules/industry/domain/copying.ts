import { jobCost, type JobCostBreakdown } from './manufacturing';

/**
 * 蓝图拷贝任务（纯函数）。
 *
 * 任务费：EIV × 0.02 × 每份流程数 × 拷贝数 × (成本指数×建筑费用系数 + 设施税 + SCC + Alpha 税)，
 * 其中 EIV 是该蓝图产物的 ME0 基础材料（1 个流程）× adjusted_price。
 * 核对状态：形状已用截图 __tests__/fixtures/industry/06 确认（其它组合偏差 87%～99%），
 * 但数值差 0.56%（截图没显示成本指数和设施税），所以在 formulaSources.ts 里仍是“估算”。
 */

export const COPY_COST_FACTOR = 0.02;

export interface CopyingInput {
  /** 产物的材料 EIV（ME0、1 个流程） */
  eiv: number;
  /** 每份拷贝的流程数（runs per copy） */
  runsPerCopy: number;
  /** 拷贝份数（job runs） */
  copies: number;
  costIndex: number;
  costBonus: number;
  facilityTax: number;
  sccSurcharge: number;
  alphaTax: number;
  alpha: boolean;
}

export function copyingJobCost(input: CopyingInput): JobCostBreakdown {
  return jobCost(
    input.eiv * COPY_COST_FACTOR * input.runsPerCopy * input.copies,
    input.costIndex,
    input.costBonus,
    input.facilityTax,
    input.sccSurcharge,
    input.alphaTax,
    input.alpha,
  );
}

/** 拷贝的基础总时间（秒），未计技能/建筑加成：蓝图拷贝时间 × 每份流程数 × 份数 */
export const copyingBaseTimeSeconds = (baseSeconds: number, runsPerCopy: number, copies: number) =>
  baseSeconds * runsPerCopy * copies;
