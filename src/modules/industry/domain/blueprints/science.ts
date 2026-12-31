/**
 * 图纸类工具（研究、复制、发明、逆向工程）共用的纯计算：技能 / 建筑 / 改装件 / 槽位 / 任务费。
 *
 * 出处：EVE University Wiki（CC BY-SA，只引用公式与数字）：
 * - Research 页：技能每级加成、研究任务费、槽位（Laboratory Operation）；
 * - Upwell structure 页「Engineering complexes」：Raitaru / Azbel / Sotiyo 对制造与科学任务的时间 −15% / −20% / −30%、
 *   任务费 −3% / −4% / −5%。这两个数与 SDE 里建筑属性 2602 / 2601（0.85 / 0.8 / 0.7 与 0.97 / 0.96 / 0.95）一致。
 * 没有游戏内截图核对的部分在 formulaSources.ts 标“估算”。
 */
import { jobCost, type JobCostBreakdown } from '../manufacturing';

export type ScienceStructure = 'npc' | 'raitaru' | 'azbel' | 'sotiyo';
export const SCIENCE_STRUCTURES: readonly ScienceStructure[] = ['npc', 'raitaru', 'azbel', 'sotiyo'];

/** 建筑对科学任务的 费用 / 时间系数（SDE 属性 2601 / 2602；界面会用 SDE 实际读到的值覆盖） */
export const STRUCTURE_SCIENCE_BONUS: Record<ScienceStructure, { cost: number; time: number }> = {
  npc: { cost: 1, time: 1 },
  raitaru: { cost: 0.97, time: 0.85 },
  azbel: { cost: 0.96, time: 0.8 },
  sotiyo: { cost: 0.95, time: 0.7 },
};

/** 建筑 typeID（用来读 SDE 属性） */
export const SCIENCE_STRUCTURE_TYPE_IDS: Record<Exclude<ScienceStructure, 'npc'>, number> = {
  raitaru: 35825,
  azbel: 35826,
  sotiyo: 35827,
};

/** 技能 typeID（SDE 2026-12 核对过名称） */
export const SCIENCE_SKILL = {
  science: 3402,
  research: 3403,
  laboratoryOperation: 3406,
  metallurgy: 3409,
  advancedLaboratoryOperation: 24624,
  advancedIndustry: 3388,
} as const;

/** 每级对任务时间的缩短（%）：Wiki Research 页 */
export const SKILL_TIME_PERCENT = {
  /** Metallurgy：材料研究 */
  metallurgy: 5,
  /** Research：时间研究 */
  research: 5,
  /** Science：拷贝 */
  science: 5,
  /** Advanced Industry：制造与研究时间（SDE 属性 1961 = −3） */
  advancedIndustry: 3,
} as const;

const clampLevel = (level: number): number =>
  Math.min(5, Math.max(0, Math.floor(Number.isFinite(level) ? level : 0)));

/** 技能每级缩短 percent%：1 − level × percent / 100 */
export const skillTimeFactor = (level: number, percentPerLevel: number): number =>
  1 - (clampLevel(level) * percentPerLevel) / 100;

/** 可同时运行的实验室任务数：基础 1 + Laboratory Operation + Advanced Laboratory Operation（Wiki：LO V = 6，两者合计最多 11） */
export const laboratorySlots = (laboratoryOperation: number, advancedLaboratoryOperation: number): number =>
  1 + clampLevel(laboratoryOperation) + clampLevel(advancedLaboratoryOperation);

export type SecurityClass = 'hi' | 'low' | 'null';

/** 星系安等 → 改装件安全等级类别（高安 ≥ 0.45，低安 0.05～0.45，其余零星） */
export const securityClassOf = (securityStatus: number): SecurityClass =>
  securityStatus >= 0.45 ? 'hi' : securityStatus >= 0.05 ? 'low' : 'null';

/** 工程改装件在各安等的放大倍数（SDE 属性 2355 / 2356 / 2357，M-set / L-set 研究类改装件一致） */
export const RIG_SECURITY_MULTIPLIER: Record<SecurityClass, number> = { hi: 1, low: 1.9, null: 2.1 };

/** 改装件系数：1 + 基础加成% × 安全等级倍数 / 100（加成为负数表示缩短 / 减少） */
export const rigFactor = (percent: number, security: SecurityClass): number =>
  1 + (percent * RIG_SECURITY_MULTIPLIER[security]) / 100;

export interface ScienceCostInput {
  /** 任务费基数（研究：rank 1 累计秒差 × 0.02 / 105 × Σ材料调整价；拷贝：EIV × 0.02 × 份数 × 每份流程数；等等） */
  baseValue: number;
  costIndex: number;
  /** 建筑费用系数 × 改装件费用系数 */
  costBonus: number;
  facilityTax: number;
  sccSurcharge: number;
  alphaTax: number;
  alpha: boolean;
  exordiumTax?: number;
}

/** 科学任务费：基数 × (成本指数 × 费用系数 + 设施税 + SCC + Alpha 税 + Exordium 工业税)，与制造任务费同一结构 */
export const scienceJobCost = (input: ScienceCostInput): JobCostBreakdown =>
  jobCost(
    input.baseValue,
    input.costIndex,
    input.costBonus,
    input.facilityTax,
    input.sccSurcharge,
    input.alphaTax,
    input.alpha,
    1,
    input.exordiumTax,
  );
