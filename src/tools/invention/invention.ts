/**
 * T2 发明工具的纯计算（不依赖 Vue / Pinia / axios），界面与以后的规划页都可以直接调用。
 *
 * 公式取自 EVE University Wiki「Invention」页（CC BY-SA，2026-12-02 读取，只引用公式与数字）：
 * - 成功率 = 基础概率 × (1 + (科学技能1 + 科学技能2)/30 + 加密技能/40) × (1 + 解码器概率修正/100)；
 *   基础概率直接取 SDE 发明产物的 probability（和 Wiki 的分类表一致：模块 34%、护卫/驱逐 30% …）。
 * - 产出蓝图拷贝：ME = 2、TE = 4、流程数 = SDE 产物数量（多数 10，舰船 / 改装件 1），再加解码器的修正；
 *   输入的 T1 拷贝的 ME / TE / 流程数没有影响；
 * - 数据核心、解码器每次尝试（无论成败）都会消耗；输入的 T1 蓝图拷贝每次尝试消耗 1 个流程（只剩 1 个流程时整张消耗），
 *   所以按“每次尝试一份 1 流程的拷贝”计成本。
 *
 * 公式不是 Wiki 给的部分（发明任务费、耗时）按 `industry/invention.ts` 的方案处理，
 * 核对状态登记在 `industry/formulaSources.ts`，界面显示“估算”。
 */
import { computeInvention, type Decryptor, type InventionInput, type InventionResult } from '../industry/invention';

export { classifyInventionSkills, inventionProbability, type Decryptor, type InventionSkills } from '../industry/invention';

/** SDE 解码器所在的物品组 */
export const DECRYPTOR_GROUP_ID = 1304;

/** SDE dogma 属性 → 解码器修正（1112 概率系数、1113 ME、1114 TE、1124 流程） */
export function parseDecryptor(
  typeID: number,
  name: string | undefined,
  attributes: { attributeID: number; value: number }[],
): Decryptor {
  const value = new Map(attributes.map((entry) => [entry.attributeID, entry.value]));
  return {
    typeID,
    name,
    probabilityMultiplier: value.get(1112) ?? 1,
    meModifier: value.get(1113) ?? 0,
    teModifier: value.get(1114) ?? 0,
    runsModifier: value.get(1124) ?? 0,
  };
}

/** Advanced Industry 每级缩短发明时间（%）：夹具 04 与 01～03 的结论；结构加成对发明的作用未核对 */
export const INVENTION_TIME_PERCENT_PER_LEVEL = 3;

/** 发明任务时间系数：Advanced Industry × 建筑时间系数 */
export const inventionTimeFactor = (advancedIndustry: number, structureTime: number): number =>
  (1 - (Math.min(5, Math.max(0, advancedIndustry)) * INVENTION_TIME_PERCENT_PER_LEVEL) / 100) * structureTime;

/** 输入的 T1 蓝图拷贝怎么来 */
export type BpcSource =
  /** 自己有 BPO，每次先拷一份 1 流程的拷贝（拷贝任务费，时间另算） */
  | { kind: 'copy'; fee: number; seconds: number }
  /** 直接买现成的 T1 BPC */
  | { kind: 'buy'; price: number }
  /** 已经有一批，不计成本 */
  | { kind: 'free' };

export const bpcCost = (source: BpcSource): number =>
  source.kind === 'copy' ? source.fee : source.kind === 'buy' ? Math.max(0, source.price) : 0;

export interface InventionPlanInput extends InventionInput {
  /** 一次尝试消耗的数据核心总价（数量 × 单价） */
  datacoreCost: number;
  /** 解码器单价（没选解码器时 0） */
  decryptorPrice: number;
  bpc: BpcSource;
  /** 数据库里这个 T1 蓝图的发明基础耗时（秒） */
  sdeSeconds: number;
  timeFactor: number;
}

export interface InventionPlan extends InventionResult {
  /** 一次尝试的全部成本 = 任务费 + 数据核心 + 解码器 + T1 拷贝 */
  attemptTotal: number;
  /** 每产出 1 份蓝图拷贝的期望总成本 = 单次尝试 ÷ 成功率 */
  expectedPerBpc: number;
  /** 摊到每个流程的期望成本 */
  expectedPerRun: number;
  /** 一次尝试的耗时（秒）= 发明时间 ×（T1 拷贝需要自己拷时再加拷贝时间） */
  attemptSeconds: number;
  /** 平均每产出 1 份拷贝的耗时 */
  expectedSeconds: number;
  parts: { job: number; datacores: number; decryptor: number; bpc: number };
}

export function computeInventionPlan(input: InventionPlanInput): InventionPlan {
  const base = computeInvention(input);
  const parts = {
    job: base.attemptCost,
    datacores: Math.max(0, input.datacoreCost),
    decryptor: input.decryptor ? Math.max(0, input.decryptorPrice) : 0,
    bpc: bpcCost(input.bpc),
  };
  const attemptTotal = parts.job + parts.datacores + parts.decryptor + parts.bpc;
  const expectedPerBpc = base.probability > 0 ? attemptTotal / base.probability : Number.POSITIVE_INFINITY;
  const inventSeconds = Math.round(input.sdeSeconds * input.timeFactor);
  const attemptSeconds = inventSeconds + (input.bpc.kind === 'copy' ? input.bpc.seconds : 0);
  return {
    ...base,
    attemptTotal,
    expectedPerBpc,
    expectedPerRun: expectedPerBpc / base.runs,
    attemptSeconds,
    expectedSeconds: base.probability > 0 ? attemptSeconds / base.probability : Number.POSITIVE_INFINITY,
    parts,
  };
}

export interface DecryptorOption {
  /** undefined = 不用解码器 */
  decryptor?: Decryptor;
  price: number;
}

export interface DecryptorRow {
  option: DecryptorOption;
  plan: InventionPlan;
  /** 每流程期望成本最低 */
  best: boolean;
}

/** 解码器对比：无解码器 + 每种解码器各算一遍，标出每流程期望成本最低的一行 */
export function compareDecryptors(
  base: Omit<InventionPlanInput, 'decryptor' | 'decryptorPrice'>,
  options: DecryptorOption[],
): DecryptorRow[] {
  const rows = options.map((option) => ({
    option,
    plan: computeInventionPlan({ ...base, decryptor: option.decryptor, decryptorPrice: option.price }),
    best: false,
  }));
  let bestIndex = -1;
  rows.forEach((row, index) => {
    if (Number.isFinite(row.plan.expectedPerRun) && (bestIndex < 0 || row.plan.expectedPerRun < rows[bestIndex].plan.expectedPerRun)) {
      bestIndex = index;
    }
  });
  if (bestIndex >= 0) rows[bestIndex].best = true;
  return rows;
}

/**
 * 自动选解码器：每流程期望成本最低的一行（不用解码器也算一个选项）。
 * 查不到价格的解码器不参与：价格按 0 算会显得“免费”而被误选。
 */
export function pickBestDecryptor(rows: DecryptorRow[], hasPrice: (typeID: number) => boolean): DecryptorRow | undefined {
  let best: DecryptorRow | undefined;
  for (const row of rows) {
    if (row.option.decryptor && !hasPrice(row.option.decryptor.typeID)) continue;
    if (!Number.isFinite(row.plan.expectedPerRun)) continue;
    if (!best || row.plan.expectedPerRun < best.plan.expectedPerRun) best = row;
  }
  return best;
}

/** 一个 T2 蓝图能由哪些 T1 蓝图发明（反查：详情页“用发明做这张图”入口用） */
export interface InventionSourceBlueprint {
  blueprintTypeID: number;
  activities: { invention?: { products?: { typeID: number }[] } };
}

export function inventionSourcesOf(t2Blueprint: number, blueprints: Iterable<InventionSourceBlueprint>): number[] {
  const result: number[] = [];
  for (const blueprint of blueprints) {
    if (blueprint.activities.invention?.products?.some((product) => product.typeID === t2Blueprint)) {
      result.push(blueprint.blueprintTypeID);
    }
  }
  return result;
}
