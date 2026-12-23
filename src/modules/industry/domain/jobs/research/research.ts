/**
 * 蓝图研究（材料效率 ME / 时间效率 TE）的纯计算（不依赖 Vue / Pinia / axios）。
 *
 * 公式只取自 EVE University Wiki「Research」页（CC BY-SA，2026-12-02 读取，只引用公式与数字）：
 * - 每级 ME −1% 材料（最多 10 级），每级 TE −2% 制造时间（最多 10 级 = TE 20）；
 * - 到达第 n 级的累计基础时间 = 表值[n] × 蓝图 rank 秒，表值见 RESEARCH_LEVEL_SECONDS（rank 1）；
 *   从 a 级研究到 b 级的任务 = (累计[b] − 累计[a]) × rank，再乘技能 / 建筑 / 改装件系数；
 * - 任务费 = 流程价值 × 成本指数 × 建筑加成，流程价值 = (累计[b] − 累计[a]) × rank × 0.02105 × Σ(材料数量 × 调整价)。
 *   注意：Wiki 写明“基础时间以秒计”，但直接按秒代入，Armageddon（rank 60）ME 0→10 要付约 3 万亿 ISK，量级明显不对；
 *   这里把时间换成小时（秒 ÷ 3600）再乘 0.02105（同一例子约 8.4 亿 ISK）。这个单位解读只是让量级不离谱的推测，
 *   没有游戏截图核对，所以研究任务费整体登记为“估算”，界面上也标“估算”，等一张研究任务的游戏截图
 *   （见 __tests__/fixtures/blueprint-wiki 的 openQuestions）。
 * SDE 的 research_material / research_time 的 time 正好是 105 × rank（Armageddon 6300 = 105 × 60），
 * 所以 rank = time / 105，不用另外查。
 *
 * 核对状态见 formulaSources.ts：时间表与任务费公式由 Wiki 文档夹具核对，没有游戏截图，改装件 / 建筑 / 任务费税的叠加为估算。
 */
import { materialQuantity, type BaseMaterial } from '../../manufacturing';
import {
  SKILL_TIME_PERCENT,
  rigFactor,
  scienceJobCost,
  skillTimeFactor,
  type ScienceCostInput,
  type SecurityClass,
} from '../../blueprints/science';

export type ResearchKind = 'material' | 'time';

/** 研究到第 n 级（n = 0..10）的累计基础时间（秒，rank 1）。Wiki Research 页表格；第 0 级没有任务 */
export const RESEARCH_LEVEL_SECONDS: readonly number[] = [
  0, 105, 250, 595, 1414, 3360, 8000, 19000, 45255, 107700, 256000,
];

export const MAX_RESEARCH_LEVEL = 10;
/** ME 每级 −1% 材料；TE 每级 −2% 时间 */
export const ME_PERCENT_PER_LEVEL = 1;
export const TE_PERCENT_PER_LEVEL = 2;
/** 研究任务费系数（Wiki：流程价值 = 基础时间 × 0.02105 × Σ材料调整价） */
export const RESEARCH_VALUE_FACTOR = 0.02105;
/** 把基础秒数换成小时再乘系数（见文件头说明，估算） */
export const RESEARCH_VALUE_SECONDS_PER_UNIT = 3600;
/** SDE 里研究活动的 time = 第 1 级耗时 = 105 × rank */
export const SDE_LEVEL_ONE_SECONDS = RESEARCH_LEVEL_SECONDS[1]!;

export const rankFromSdeTime = (sdeSeconds: number): number => sdeSeconds / SDE_LEVEL_ONE_SECONDS;

/** 研究等级（0～10）：材料效率 ME 直接是 0～10，时间效率 TE 是 0～20 的偶数，换算成等级 */
export const levelOfEfficiency = (kind: ResearchKind, efficiency: number): number =>
  clampLevel(kind === 'material' ? efficiency : efficiency / TE_PERCENT_PER_LEVEL);
export const efficiencyOfLevel = (kind: ResearchKind, level: number): number =>
  clampLevel(level) * (kind === 'material' ? ME_PERCENT_PER_LEVEL : TE_PERCENT_PER_LEVEL);

const clampLevel = (level: number): number =>
  Math.min(MAX_RESEARCH_LEVEL, Math.max(0, Math.round(Number.isFinite(level) ? level : 0)));

/** 到第 level 级的累计基础时间（秒，未计技能） */
export const cumulativeBaseSeconds = (rank: number, level: number): number =>
  RESEARCH_LEVEL_SECONDS[clampLevel(level)]! * rank;

export interface ResearchTimeInput {
  kind: ResearchKind;
  /** Metallurgy（ME）或 Research（TE）等级 */
  researchSkill: number;
  advancedIndustry: number;
  /** 建筑时间系数（NPC 为 1） */
  structureTime: number;
  /** 改装件时间加成（%，通常为负数，0 = 没装）与所在安等 */
  rigTimePercent: number;
  security: SecurityClass;
}

/** 技能 × 建筑 × 改装件的总时间系数 */
export const researchTimeFactor = (input: ResearchTimeInput): number =>
  skillTimeFactor(
    input.researchSkill,
    input.kind === 'material' ? SKILL_TIME_PERCENT.metallurgy : SKILL_TIME_PERCENT.research,
  ) *
  skillTimeFactor(input.advancedIndustry, SKILL_TIME_PERCENT.advancedIndustry) *
  input.structureTime *
  rigFactor(input.rigTimePercent, input.security);

export interface ResearchCostParams {
  costIndex: number;
  /** 建筑费用系数 × 改装件费用系数 */
  costBonus: number;
  facilityTax: number;
  sccSurcharge: number;
  alphaTax: number;
  alpha: boolean;
}

export interface ResearchInput {
  /** SDE 的 research_material / research_time 的 time（= 105 × rank） */
  sdeSeconds: number;
  from: number;
  to: number;
  timeFactor: number;
  /** 蓝图产物制造材料（ME0，1 流程）的 Σ(数量 × adjusted_price)，即 EIV */
  eiv: number;
  cost: ResearchCostParams;
}

export interface ResearchLevelRow {
  /** 本行完成后的等级（1～10） */
  level: number;
  /** 完成后的效率：ME 百分比或 TE 百分比 */
  efficiency: number;
  /** 本级任务时间（秒，取整） */
  seconds: number;
  cumulativeSeconds: number;
  fee: number;
  cumulativeFee: number;
}

export interface ResearchResult {
  rows: ResearchLevelRow[];
  totalSeconds: number;
  totalFee: number;
  /** 费用拆分（把整段当作一个任务；费用对级数可加，拆开做总额相同） */
  feeBreakdown: ReturnType<typeof scienceJobCost>;
  /** 未计技能时的总秒数 */
  baseSeconds: number;
}

/** 一个研究任务的费用基数 */
export const researchBaseValue = (rank: number, from: number, to: number, eiv: number): number =>
  (Math.max(0, cumulativeBaseSeconds(rank, to) - cumulativeBaseSeconds(rank, from)) /
    RESEARCH_VALUE_SECONDS_PER_UNIT) *
  RESEARCH_VALUE_FACTOR *
  eiv;

const costOf = (baseValue: number, p: ResearchCostParams) =>
  scienceJobCost({ baseValue, ...p } satisfies ScienceCostInput);

export function computeResearch(kind: ResearchKind, input: ResearchInput): ResearchResult {
  const rank = rankFromSdeTime(input.sdeSeconds);
  const from = clampLevel(input.from);
  const to = Math.max(from, clampLevel(input.to));
  const rows: ResearchLevelRow[] = [];
  let cumulativeSeconds = 0;
  let cumulativeFee = 0;
  for (let level = from + 1; level <= to; level++) {
    const base = cumulativeBaseSeconds(rank, level) - cumulativeBaseSeconds(rank, level - 1);
    const seconds = Math.round(base * input.timeFactor);
    const fee = costOf(researchBaseValue(rank, level - 1, level, input.eiv), input.cost).total;
    cumulativeSeconds += seconds;
    cumulativeFee += fee;
    rows.push({
      level,
      efficiency: efficiencyOfLevel(kind, level),
      seconds,
      cumulativeSeconds,
      fee,
      cumulativeFee,
    });
  }
  const baseSeconds = cumulativeBaseSeconds(rank, to) - cumulativeBaseSeconds(rank, from);
  return {
    rows,
    totalSeconds: Math.round(baseSeconds * input.timeFactor),
    totalFee: cumulativeFee,
    feeBreakdown: costOf(researchBaseValue(rank, from, to, input.eiv), input.cost),
    baseSeconds,
  };
}

/** 单个任务一次研究 from→to 的时间（整段取整一次，和逐级取整相差不到 ±(级数/2) 秒） */
export const researchJobSeconds = (sdeSeconds: number, from: number, to: number, timeFactor: number): number =>
  Math.round(
    (cumulativeBaseSeconds(rankFromSdeTime(sdeSeconds), to) - cumulativeBaseSeconds(rankFromSdeTime(sdeSeconds), from)) *
      timeFactor,
  );

export interface PaybackInput {
  materials: BaseMaterial[];
  /** 每批流程数（取整规则对小批量影响很大） */
  runs: number;
  meFrom: number;
  meTo: number;
  prices: Map<number, number>;
  /** 研究总花费（ISK） */
  researchCost: number;
  /** 建筑材料系数，NPC 为 1 */
  materialBonus?: number;
}

export interface PaybackResult {
  /** 每批节省的材料价值 */
  savedPerBatch: number;
  /** 回本需要的批数；节省为 0 时为 Infinity */
  batches: number;
  /** 回本需要的流程数 = 批数 × 每批流程数 */
  runsToBreakEven: number;
  costBefore: number;
  costAfter: number;
}

/** ME 研究回本：材料用制造公式（含“每流程至少 1 个”的取整）算 ME from 与 ME to 的差价 */
export function researchPayback(input: PaybackInput): PaybackResult {
  const cost = (me: number) =>
    input.materials.reduce(
      (sum, m) =>
        sum +
        materialQuantity(m.quantity, input.runs, me, input.materialBonus ?? 1) * (input.prices.get(m.typeID) ?? Number.NaN),
      0,
    );
  const costBefore = cost(input.meFrom);
  const costAfter = cost(input.meTo);
  const savedPerBatch = costBefore - costAfter;
  const batches = savedPerBatch > 0 ? input.researchCost / savedPerBatch : Number.POSITIVE_INFINITY;
  return { savedPerBatch, batches, runsToBreakEven: batches * input.runs, costBefore, costAfter };
}

/** TE 研究每批节省的制造时间（秒，未计技能与建筑）：基础 × 流程 × (TE_to − TE_from)% */
export const teSavedSeconds = (manufacturingSeconds: number, runs: number, teFrom: number, teTo: number): number =>
  manufacturingSeconds * runs * ((teTo - teFrom) / 100);
