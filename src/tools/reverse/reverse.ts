/**
 * T3 逆向工程的纯计算（不依赖 Vue / Pinia / axios）。
 *
 * 数据：遗物是 SDE 里带 invention 活动的类型（见 entry.ts）：材料 = 数据核心，产物 = T3 蓝图拷贝，
 * probability / quantity 随遗物状态变化。Wiki「Tech 3 Production」（CC BY-SA，2026-12-02 读取，只引用数字）确认：
 * 完整 / 残缺 / 破损遗物基础成功率 26% / 21% / 14%、产出 20 / 10 / 3 流程、基础耗时 1 小时、
 * 遗物与数据核心、解码器每次尝试都消耗。
 *
 * 以下没有任何来源给出，全部按“估算”处理（见 formulaSources.ts）：
 * - 成功率里技能项的公式（沿用 T2 发明的 (科学1 + 科学2)/30 + 加密/40，Wiki 只说 T3 与 T2“基本相同”）；
 * - 解码器是否同样影响 T3（概率 / 流程 / ME / TE，沿用 T2 的加法规则）；
 * - 输出 T3 蓝图的 ME / TE（沿用 T2 的 ME 2 / TE 4，Wiki 没给）；
 * - 任务费与成本指数（ESI 的 reverse_engineering 指数缺失时退回 invention 指数）；
 * - 产物是在列表中随机抽取：按“各产物等概率”估算指定某一种 T3 蓝图的期望成本。
 */
import {
  computeInventionPlan,
  type InventionPlan,
  type InventionPlanInput,
} from '../invention/invention';

export type RelicCondition = 'intact' | 'malfunctioning' | 'wrecked';

/** 从英文名认遗物状态（SDE 里没有单独的字段；“Small Intact Hull Section”这类名字里状态不在开头） */
export function relicCondition(englishName: string): RelicCondition | undefined {
  if (/\bintact\b/i.test(englishName)) return 'intact';
  if (/\bmalfunctioning\b/i.test(englishName)) return 'malfunctioning';
  if (/\bwrecked\b/i.test(englishName)) return 'wrecked';
  return undefined;
}

/** Wiki 与 SDE 一致的状态表：基础成功率与产出流程数 */
export const RELIC_TABLE: Record<RelicCondition, { probability: number; runs: number }> = {
  intact: { probability: 0.26, runs: 20 },
  malfunctioning: { probability: 0.21, runs: 10 },
  wrecked: { probability: 0.14, runs: 3 },
};

export interface ReverseInput extends Omit<InventionPlanInput, 'bpc'> {
  /** 一个遗物的价格（每次尝试消耗 1 个；用户可手填，市场价常常不可靠） */
  relicPrice: number;
  /** 可能的产物数量（T3 蓝图种类数） */
  outcomeCount: number;
}

export interface ReversePlan extends InventionPlan {
  /** 想要指定的某一种 T3 蓝图时的期望成本（各产物等概率的估算 = 每份期望成本 × 种类数） */
  expectedPerSpecific: number;
}

export function computeReverse(input: ReverseInput): ReversePlan {
  const plan = computeInventionPlan({ ...input, bpc: { kind: 'buy', price: input.relicPrice } });
  return { ...plan, expectedPerSpecific: plan.expectedPerBpc * Math.max(1, input.outcomeCount) };
}
