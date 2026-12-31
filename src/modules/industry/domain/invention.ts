import { jobCost, type JobCostBreakdown } from './manufacturing';

/**
 * T2 发明（纯函数）。
 *
 * 公式（方案 I4，来源为第三方工具说明；标准测试数据待游戏内核对）：
 *   P = 基础概率 × (1 + 加密技能等级/40 + (科学技能1 + 科学技能2)/30) × 解码器概率系数，最高 100%。
 * 出图：ME = 2 + 解码器 ME 修正，TE = 4 + 解码器 TE 修正，流程数 = 产物数量 + 解码器流程修正。
 * 发明任务费：EIV×0.02 × (成本指数×建筑费用系数 + 设施税 + SCC + Alpha 税 + Exordium 工业税)，EIV 是要发明出的 T2 / T3 产物的。
 *
 * 各公式的核对状态（已核对 / 估算）登记在 formulaSources.ts，成功率公式目前是估算。
 */

export interface InventionSkills {
  encryption: number;
  science1: number;
  science2: number;
}

export interface Decryptor {
  typeID: number;
  name?: string;
  /** 属性 1112 */
  probabilityMultiplier: number;
  /** 属性 1113 */
  meModifier: number;
  /** 属性 1114 */
  teModifier: number;
  /** 属性 1124 */
  runsModifier: number;
}

export interface InventionInput {
  baseProbability: number;
  baseRuns: number;
  skills: InventionSkills;
  decryptor?: Decryptor;
  /** 要发明出的产物（T2 / T3）的材料 EIV（ME0 材料 × 调整价），不是 T1 或古文物的 */
  eiv: number;
  costIndex: number;
  costBonus: number;
  facilityTax: number;
  sccSurcharge: number;
  alphaTax: number;
  alpha: boolean;
  exordiumTax?: number;
}

export interface InventionResult {
  probability: number;
  runs: number;
  me: number;
  te: number;
  attemptCost: number;
  expectedCostPerBpc: number;
  costBreakdown: JobCostBreakdown;
}

const clampProbability = (value: number): number =>
  Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));

export function inventionProbability(
  baseProbability: number,
  skills: InventionSkills,
  decryptor?: Decryptor,
): number {
  const skillFactor =
    1 +
    Math.min(5, Math.max(0, skills.encryption)) / 40 +
    (Math.min(5, Math.max(0, skills.science1)) + Math.min(5, Math.max(0, skills.science2))) / 30;
  const decryptorFactor = decryptor?.probabilityMultiplier ?? 1;
  return clampProbability(baseProbability * skillFactor * decryptorFactor);
}

export function computeInvention(input: InventionInput): InventionResult {
  const probability = inventionProbability(input.baseProbability, input.skills, input.decryptor);

  const runs = Math.max(1, Math.round(input.baseRuns + (input.decryptor?.runsModifier ?? 0)));
  const me = Math.max(0, Math.min(10, 2 + (input.decryptor?.meModifier ?? 0)));
  const te = Math.max(0, Math.min(20, 4 + (input.decryptor?.teModifier ?? 0)));

  const costBreakdown = jobCost(
    input.eiv * 0.02,
    input.costIndex,
    input.costBonus,
    input.facilityTax,
    input.sccSurcharge,
    input.alphaTax,
    input.alpha,
    1,
    input.exordiumTax,
  );
  const attemptCost = costBreakdown.total;

  return {
    probability,
    runs,
    me,
    te,
    attemptCost,
    expectedCostPerBpc: probability > 0 ? attemptCost / probability : Number.POSITIVE_INFINITY,
    costBreakdown,
  };
}

/**
 * 从蓝图的 invention.skills 里分出加密技能和两个科学技能。
 * 加密技能与科学技能在 SDE 里同属技能组 270、同一市场组 375，没法按组区分，
 * 所以按“英文名”里的 Encryption Methods 判断；调用方必须传 SDE 的英文名（不是当前界面语言的名字），
 * 否则非英文界面会认不出来。
 */
export function classifyInventionSkills(
  skillIDs: number[],
  englishNameOf: (typeID: number) => string,
): { encryption?: number; sciences: number[] } {
  const encryption = skillIDs.find((id) => /encryption/i.test(englishNameOf(id)));
  return {
    encryption,
    sciences: skillIDs.filter((id) => id !== encryption),
  };
}

/** 解码器（组 1304）的 dogma 属性：概率系数 / ME / TE / 流程修正（2026-12 SDE 核对：加速型 1.2 / 2 / 10 / 1） */
export const DECRYPTOR_ATTRIBUTES = {
  probability: 1112,
  me: 1113,
  te: 1114,
  runs: 1124,
} as const;
