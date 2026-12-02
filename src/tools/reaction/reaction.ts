/**
 * 反应（Reactions）的纯计算：设施 / 改装件 / 技能系数、材料取整、时间、任务费、产出利润、多级反应链。
 * 不依赖 Vue / Pinia / axios，价格和成本指数都由调用方传入，方便计划页以后直接调用，也方便用固定数据测试。
 *
 * 口径出处与核对状态（登记在 ../industry/formulaSources.ts）：
 * - 任务费：EVE University Wiki「Manufacturing」页的总任务费公式；游戏截图夹具 05（Oijanen，Athanor）核对到 0.1% 以内，
 *   反应与制造同一公式，只是成本指数用 ESI 的 `reaction`，没有建筑费用系数。
 * - 反应的建筑 / 改装件属性与制造不是同一套（SDE 2026-12-02 版逐个比对 Athanor、Tatara、反应改装件得出）：
 *   · 反应改装件：时间 2713、材料 2714（制造改装件用 2593 / 2594）；
 *   · 安全等级：反应改装件不能装在高安（disallowInHighSec），低安 2356 = 1.0、零安 2357 = 1.1（制造改装件是 1.9 / 2.1）；
 *   · 建筑：Athanor 没有任何反应加成，Tatara 只有时间 2721 = 0.75；没有建筑材料 / 费用系数；
 *   · 技能：Reactions 每级 −4% 时间（属性 2660）。
 *   这些数值运行时都从 SDE 读取，这里只放读不到时的后备值。
 * - 材料取整：max(流程数, ceil(round(流程数 × 基础数量 × 各系数之积, 2)))，沿用制造夹具 02 / 03（Raitaru 0.99）对到个位数的口径，
 *   各系数先相乘、在最后一步取整（不是每个系数单独取整）。反应没有 ME，所以只有改装件系数。该口径对反应本身没有夹具核对
 *   （夹具 05 的配方没有受到改装件影响），所以标「估算」。
 * - 时间：基础时间 × 流程数 × 技能系数 × 建筑系数 × 改装件系数，最后一步四舍五入到秒；制造夹具里 round 与 ceil 都能对上
 *   （26095.68 → 26096、30700.8 → 30701），无法区分，反应无夹具，标「估算」。
 * - 任务费不取整（夹具容差 0.1% 内，游戏是否取整到 ISK 未核对），界面显示时再取整。
 */
import { securityClassOf, type SecurityClass } from '../blueprints/science';
import { estimatedItemValue, jobCost, type BaseMaterial, type JobCostBreakdown } from '../industry/manufacturing';

export { securityClassOf, type SecurityClass };

export type ReactionKind = 'composite' | 'hybrid' | 'biochemical';
export const REACTION_KINDS: readonly ReactionKind[] = ['composite', 'hybrid', 'biochemical'];

export type ReactionStructure = 'athanor' | 'tatara';
export const REACTION_STRUCTURES: readonly ReactionStructure[] = ['athanor', 'tatara'];

/** 建筑 typeID（SDE 属性 2721 挂在 Tatara 上） */
export const REACTION_STRUCTURE_TYPE_IDS: Record<ReactionStructure, number> = { athanor: 35835, tatara: 35836 };

/** 技能 typeID（按名字在 SDE 查到：Reactions / Mass Reactions / Advanced Mass Reactions / Remote Reactions） */
export const REACTION_SKILL = {
  reactions: 45746,
  massReactions: 45748,
  advancedMassReactions: 45749,
  remoteReactions: 45750,
} as const;

/** SDE 属性 ID */
export const REACTION_ATTRIBUTE = {
  skillTimePerLevel: 2660,
  structureTime: 2721,
  rigTime: 2713,
  rigMaterial: 2714,
  rigLowSec: 2356,
  rigNullSec: 2357,
} as const;

/** 读不到 SDE 时的后备值（2026-12-02 版 SDE） */
export const REACTION_FALLBACK = {
  skillTimePercentPerLevel: -4,
  structureTime: { athanor: 1, tatara: 0.75 } as Record<ReactionStructure, number>,
  lowSec: 1,
  nullSec: 1.1,
};

/** 反应成本指数在 ESI `cost_indices` 里的活动名 */
export const REACTION_COST_ACTIVITY = 'reaction';

/** 反应任务最长 30 天；夹具 05 的「最大流程数 240」= 30 天 ÷ 10800 秒，与之吻合 */
export const MAX_JOB_SECONDS = 30 * 86_400;

/** 反应改装件：typeID 与它能作用的反应类型（加成数值读 SDE） */
export interface ReactionRigDef {
  typeID: number;
  size: 'M' | 'L';
  tier: 1 | 2;
  kinds: readonly ReactionKind[];
  /** 后备加成（%，负数）；SDE 读到的值优先 */
  fallbackTime: number;
  fallbackMaterial: number;
}

const m = (typeID: number, tier: 1 | 2, kind: ReactionKind, which: 'time' | 'material'): ReactionRigDef => ({
  typeID,
  size: 'M',
  tier,
  kinds: [kind],
  fallbackTime: which === 'time' ? (tier === 1 ? -20 : -24) : 0,
  fallbackMaterial: which === 'material' ? (tier === 1 ? -2 : -2.4) : 0,
});
const l = (typeID: number, tier: 1 | 2): ReactionRigDef => ({
  typeID,
  size: 'L',
  tier,
  kinds: REACTION_KINDS,
  fallbackTime: tier === 1 ? -20 : -24,
  fallbackMaterial: tier === 1 ? -2 : -2.4,
});

/**
 * 反应改装件的写死后备（2026-12-02 版 SDE 的 14 个）。运行时以 SDE 为准：清单索引 lists.json 的 reactionRigs
 * 按属性 2713 / 2714 收录改装件，尺寸取 1547、档次取 422、适用的反应类型取效果名（见 scripts/sdeLists.mjs），
 * 经 reactionRigDefsFromRows / mergeReactionRigDefs 与这份后备合并后登记到 setReactionRigDefs。
 */
export const REACTION_RIGS: readonly ReactionRigDef[] = [
  m(46484, 1, 'composite', 'time'),
  m(46485, 2, 'composite', 'time'),
  m(46486, 1, 'composite', 'material'),
  m(46487, 2, 'composite', 'material'),
  m(46488, 1, 'hybrid', 'time'),
  m(46489, 2, 'hybrid', 'time'),
  m(46490, 1, 'hybrid', 'material'),
  m(46491, 2, 'hybrid', 'material'),
  m(46492, 1, 'biochemical', 'time'),
  m(46493, 2, 'biochemical', 'time'),
  m(46494, 1, 'biochemical', 'material'),
  m(46495, 2, 'biochemical', 'material'),
  l(46496, 1),
  l(46497, 2),
];

export const MAX_REACTION_RIGS = 3;

let activeRigDefs: readonly ReactionRigDef[] = REACTION_RIGS;

/** 当前生效的改装件清单：SDE 清单读到前是写死的后备 */
export const getReactionRigDefs = (): readonly ReactionRigDef[] => activeRigDefs;
export const setReactionRigDefs = (defs: readonly ReactionRigDef[]): void => {
  activeRigDefs = defs;
};

/** 清单索引里的类型位掩码：composite 1 / hybrid 2 / biochemical 4（与 scripts/sdeLists.mjs 的 KIND_BIT 一致） */
const KIND_BITS: readonly [ReactionKind, number][] = [
  ['composite', 1],
  ['hybrid', 2],
  ['biochemical', 4],
];

/**
 * 清单索引的改装件行 [typeID, 尺寸 1547, 档次 422, 类型位掩码, 时间加成%, 材料加成%] → 定义。
 * 尺寸只认 M（2）/ L（3）、档次只认 I / II，其余（以后可能出现的 XL 或新档次）本工具还不支持，先跳过。
 */
export function reactionRigDefsFromRows(rows: readonly (readonly number[])[]): ReactionRigDef[] {
  const defs: ReactionRigDef[] = [];
  for (const [typeID, sizeAttr, techLevel, kindMask, time, material] of rows) {
    const size = sizeAttr === 2 ? 'M' : sizeAttr === 3 ? 'L' : undefined;
    const tier = techLevel === 1 ? 1 : techLevel === 2 ? 2 : undefined;
    const kinds = KIND_BITS.filter(([, bit]) => (kindMask & bit) !== 0).map(([kind]) => kind);
    if (!typeID || !size || !tier || kinds.length === 0) continue;
    defs.push({ typeID, size, tier, kinds, fallbackTime: time ?? 0, fallbackMaterial: material ?? 0 });
  }
  return defs.sort((a, b) => a.typeID - b.typeID);
}

/** SDE 读到的改装件在前（按 typeID），SDE 里没有的写死后备接在后面，不丢任何一个 */
export const mergeReactionRigDefs = (
  fromSde: readonly ReactionRigDef[],
  fallback: readonly ReactionRigDef[] = REACTION_RIGS,
): ReactionRigDef[] => {
  const seen = new Set(fromSde.map((def) => def.typeID));
  return [...fromSde, ...fallback.filter((def) => !seen.has(def.typeID))];
};

/** 读到（或后备）的改装件数值 */
export interface ReactionRigBonus {
  typeID: number;
  kinds: readonly ReactionKind[];
  /** 时间加成 %（负数，0 = 无） */
  timePercent: number;
  /** 材料加成 %（负数，0 = 无） */
  materialPercent: number;
  lowSec: number;
  nullSec: number;
}

/** 读不到改装件属性时用定义里的后备加成 */
export const fallbackRigBonus = (def: ReactionRigDef): ReactionRigBonus => ({
  typeID: def.typeID,
  kinds: def.kinds,
  timePercent: def.fallbackTime,
  materialPercent: def.fallbackMaterial,
  lowSec: REACTION_FALLBACK.lowSec,
  nullSec: REACTION_FALLBACK.nullSec,
});

/**
 * 蓝图 groupID → 反应类型（SDE 组名：Composite / Polymer / Biochemical Reaction Formulas）。
 * Polymer（聚合物）对应 Hybrid Polymers，改装件效果名里叫 Hyb。
 * Molecular-Forged（4097）归哪一类 SDE 里没有映射，返回 undefined，界面让用户手选（估算）。
 */
export const reactionKindOfGroup = (groupID: number | undefined): ReactionKind | undefined =>
  (groupID === undefined ? undefined : formulaKinds.get(groupID)) ??
  (groupID === 1888 ? 'composite' : groupID === 1889 ? 'hybrid' : groupID === 1890 ? 'biochemical' : undefined);

/**
 * 以 SDE 为准的配方组 → 反应类型（清单索引 reactionFormulaKinds，按组名前缀判断，新增的同名系列组自动归对）；
 * 上面写死的 1888 / 1889 / 1890 只在索引读不到时作后备。
 */
const formulaKinds = new Map<number, ReactionKind>();
export const setReactionFormulaKinds = (kinds: Record<string, ReactionKind>): void => {
  formulaKinds.clear();
  for (const [groupID, kind] of Object.entries(kinds)) formulaKinds.set(Number(groupID), kind);
};

/** 改装件在该安等下的放大倍数；高安不能装反应改装件，返回 undefined */
export const rigSecurityMultiplier = (rig: ReactionRigBonus, security: SecurityClass): number | undefined =>
  security === 'hi' ? undefined : security === 'low' ? rig.lowSec : rig.nullSec;

export interface RigFactors {
  /** 材料系数（1 = 无加成） */
  material: number;
  /** 时间系数 */
  time: number;
}

/**
 * 当前反应类型能吃到的改装件加成：每个改装件 1 + 加成% × 安全系数 / 100，同类型多个改装件相乘。
 * 同类型叠加是否有惩罚没有核对（估算）。高安返回 1（不能运行，见 reactionBlocked）。
 */
export function rigFactors(
  rigs: readonly ReactionRigBonus[],
  kind: ReactionKind | undefined,
  security: SecurityClass,
): RigFactors {
  let material = 1;
  let time = 1;
  if (!kind) return { material, time };
  for (const rig of rigs) {
    const multiplier = rigSecurityMultiplier(rig, security);
    if (multiplier === undefined || !rig.kinds.includes(kind)) continue;
    material *= 1 + (rig.materialPercent * multiplier) / 100;
    time *= 1 + (rig.timePercent * multiplier) / 100;
  }
  return { material, time };
}

/** 反应只能在安等 ≤ 0.4（低安 / 零安 / 虫洞）的星系运行 */
export const reactionBlocked = (securityStatus: number): boolean => securityClassOf(securityStatus) === 'hi';

const clampLevel = (level: number): number =>
  Math.min(5, Math.max(0, Math.floor(Number.isFinite(level) ? level : 0)));

/** Reactions 技能的时间系数：1 + 每级% × 等级 / 100（每级 −4%） */
export const skillTimeFactor = (level: number, percentPerLevel = REACTION_FALLBACK.skillTimePercentPerLevel): number =>
  1 + (percentPerLevel * clampLevel(level)) / 100;

/** 反应槽位：基础 1 + Mass Reactions + Advanced Mass Reactions（Wiki：最多 11） */
export const reactionSlots = (massReactions: number, advancedMassReactions: number): number =>
  1 + clampLevel(massReactions) + clampLevel(advancedMassReactions);

/** 保留两位小数，避免 78.4000000001 这类浮点误差被 ceil 多算 1 */
const roundTo2 = (value: number): number => Math.round(value * 100) / 100;

/** 单种材料总数：max(流程数, ceil(round(流程数 × 基础数量 × 材料系数, 2))) */
export const reactionMaterialQuantity = (base: number, runs: number, materialFactor: number): number =>
  Math.max(runs, Math.ceil(roundTo2(runs * base * materialFactor)));

export interface ReactionTimeInput {
  baseTimeSeconds: number;
  runs: number;
  reactionsLevel: number;
  /** Reactions 每级加成 %（SDE 2660，通常 −4） */
  skillPercentPerLevel?: number;
  /** 建筑时间系数（SDE 2721：Athanor 1、Tatara 0.75） */
  structureTime: number;
  /** 改装件时间系数 */
  rigTime: number;
}

export const reactionTimeSeconds = (input: ReactionTimeInput): number =>
  Math.max(
    0,
    Math.round(
      input.baseTimeSeconds *
        input.runs *
        skillTimeFactor(input.reactionsLevel, input.skillPercentPerLevel) *
        input.structureTime *
        input.rigTime,
    ),
  );

/** 单个任务最多多少流程：受蓝图 maxProductionLimit 与 30 天最长时间限制 */
export const maxRunsPerJob = (secondsPerRun: number, maxProductionLimit: number | undefined): number => {
  const byTime = secondsPerRun > 0 ? Math.max(1, Math.floor(MAX_JOB_SECONDS / secondsPerRun)) : Number.MAX_SAFE_INTEGER;
  return Math.min(byTime, Math.max(1, Math.floor(maxProductionLimit ?? Number.MAX_SAFE_INTEGER)));
};

/** 把总流程数拆成若干个不超过上限的任务：返回每个任务的流程数 */
export function splitRuns(totalRuns: number, maxRuns: number): number[] {
  const total = Math.max(0, Math.floor(totalRuns));
  const cap = Math.max(1, Math.floor(maxRuns));
  const jobs = Math.ceil(total / cap);
  return Array.from({ length: jobs }, (_, index) => (index === jobs - 1 ? total - cap * (jobs - 1) : cap));
}

// ---- 单级反应 ----

export interface ReactionRecipe {
  blueprintTypeID: number;
  productTypeID: number;
  /** 每流程产量 */
  outputQuantity: number;
  baseTimeSeconds: number;
  /** 每流程基础材料 */
  materials: BaseMaterial[];
  kind: ReactionKind | undefined;
  maxProductionLimit?: number;
}

export interface ReactionParams {
  reactionsLevel: number;
  skillPercentPerLevel?: number;
  structureTime: number;
  rigs: readonly ReactionRigBonus[];
  security: SecurityClass;
  costIndex: number;
  /** 设施税，例如 0.025 */
  facilityTax: number;
  sccSurcharge: number;
  adjustedPrices: Map<number, number>;
}

export interface ReactionResult {
  runs: number;
  /** 每种材料的总数（已取整） */
  materials: BaseMaterial[];
  outputQuantity: number;
  timeSeconds: number;
  eiv: number;
  jobCost: number;
  costBreakdown: JobCostBreakdown;
  factors: RigFactors;
}

export function computeReaction(recipe: ReactionRecipe, runs: number, params: ReactionParams): ReactionResult {
  const factors = rigFactors(params.rigs, recipe.kind, params.security);
  const materials = recipe.materials.map((material) => ({
    typeID: material.typeID,
    quantity: reactionMaterialQuantity(material.quantity, runs, factors.material),
  }));
  const eiv = estimatedItemValue(recipe.materials, runs, params.adjustedPrices);
  const costBreakdown = jobCost(eiv, params.costIndex, 1, params.facilityTax, params.sccSurcharge, 0, false);
  return {
    runs,
    materials,
    outputQuantity: recipe.outputQuantity * runs,
    timeSeconds: reactionTimeSeconds({
      baseTimeSeconds: recipe.baseTimeSeconds,
      runs,
      reactionsLevel: params.reactionsLevel,
      skillPercentPerLevel: params.skillPercentPerLevel,
      structureTime: params.structureTime,
      rigTime: factors.time,
    }),
    eiv,
    jobCost: costBreakdown.total,
    costBreakdown,
    factors,
  };
}

// ---- 利润 ----

export interface ProfitInput {
  /** 产出总价值（产量 × 单价） */
  revenue: number;
  materialCost: number;
  jobFee: number;
  /** 销售税 %（默认与市场分析的套利设置一致：7.5） */
  salesTaxPercent: number;
  /** 经纪费 %（挂卖单时收；3） */
  brokerPercent: number;
  /** 用来算 ISK/小时的耗时（秒） */
  seconds: number;
}

export interface ProfitResult {
  net: number;
  perHour: number;
  margin: number;
}

export function reactionProfit(input: ProfitInput): ProfitResult {
  const keep = 1 - Math.max(0, input.salesTaxPercent) / 100 - Math.max(0, input.brokerPercent) / 100;
  const cost = input.materialCost + input.jobFee;
  const net = input.revenue * keep - cost;
  const hours = input.seconds / 3600;
  return { net, perHour: hours > 0 ? net / hours : 0, margin: cost > 0 ? net / cost : Number.NaN };
}

// ---- 多级反应链 ----

export interface ChainStage {
  recipe: ReactionRecipe;
  /** 离最终产物的层数（最终产物 = 0，其原料的反应 = 1，……） */
  level: number;
  runs: number;
  result: ReactionResult;
  /** 本级产出里被上一级消耗的数量 */
  consumed: number;
  /** 本级产出里没被消耗的数量（最终产物 = 全部） */
  surplus: number;
}

export interface ReactionChain {
  stages: ChainStage[];
  /** 需要外购的原料（不再继续反应的材料）→ 总数 */
  raw: Map<number, number>;
  fee: number;
  eiv: number;
  /** 所有任务的总工作时间（槽位 × 秒） */
  slotSeconds: number;
  /** 槽位足够时的最短墙钟时间：各层最长任务之和 */
  criticalSeconds: number;
}

export interface ChainOptions {
  /** 这些材料即使有反应配方也直接外购（不展开） */
  buy?: ReadonlySet<number>;
  /** 展开深度上限（默认不限，反应链最深约 3 层） */
  maxDepth?: number;
}

/**
 * 从最终产物 `targetProduct` 跑 `targetRuns` 个流程开始，把能用反应得到的材料逐级展开：
 * 每级需要的流程数 = ceil(上一级消耗它的总量 ÷ 每流程产量)，每级的材料数量按各自类型的改装件系数取整。
 * 一个材料被多个上级消耗时先汇总再取整。按“离最终产物的最长路径”分层，保证汇总时所有消耗者都已算完。
 */
export function planReactionChain(
  targetProduct: number,
  targetRuns: number,
  recipes: ReadonlyMap<number, ReactionRecipe>,
  params: ReactionParams,
  options: ChainOptions = {},
): ReactionChain | undefined {
  const root = recipes.get(targetProduct);
  if (!root) return undefined;
  const maxDepth = options.maxDepth ?? Number.MAX_SAFE_INTEGER;
  const expandable = (typeID: number) => recipes.has(typeID) && !options.buy?.has(typeID);

  // 最长路径分层（反应图无环；用栈深度防御异常数据）
  const levelOf = new Map<number, number>([[targetProduct, 0]]);
  const visit = (typeID: number, level: number, trail: Set<number>) => {
    const recipe = recipes.get(typeID);
    if (!recipe || level >= maxDepth) return;
    for (const material of recipe.materials) {
      if (!expandable(material.typeID) || trail.has(material.typeID)) continue;
      if ((levelOf.get(material.typeID) ?? -1) < level + 1) {
        levelOf.set(material.typeID, level + 1);
        visit(material.typeID, level + 1, new Set([...trail, material.typeID]));
      }
    }
  };
  visit(targetProduct, 0, new Set([targetProduct]));

  const order = [...levelOf.entries()].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const demand = new Map<number, number>();
  const stages: ChainStage[] = [];
  const raw = new Map<number, number>();

  for (const [typeID, level] of order) {
    const recipe = recipes.get(typeID)!;
    const needed = demand.get(typeID) ?? 0;
    const runs = typeID === targetProduct ? Math.max(1, Math.floor(targetRuns)) : Math.ceil(needed / recipe.outputQuantity);
    if (runs <= 0) continue;
    const result = computeReaction(recipe, runs, params);
    const consumed = typeID === targetProduct ? 0 : needed;
    stages.push({ recipe, level, runs, result, consumed, surplus: result.outputQuantity - consumed });
    for (const material of result.materials) {
      if (levelOf.has(material.typeID) && material.typeID !== typeID && expandable(material.typeID) && level < maxDepth) {
        demand.set(material.typeID, (demand.get(material.typeID) ?? 0) + material.quantity);
      } else {
        raw.set(material.typeID, (raw.get(material.typeID) ?? 0) + material.quantity);
      }
    }
  }

  const byLevel = new Map<number, number>();
  for (const stage of stages) {
    byLevel.set(stage.level, Math.max(byLevel.get(stage.level) ?? 0, stage.result.timeSeconds));
  }
  return {
    stages,
    raw,
    fee: stages.reduce((sum, stage) => sum + stage.result.jobCost, 0),
    eiv: stages.reduce((sum, stage) => sum + stage.result.eiv, 0),
    slotSeconds: stages.reduce((sum, stage) => sum + stage.result.timeSeconds, 0),
    criticalSeconds: [...byLevel.values()].reduce((sum, seconds) => sum + seconds, 0),
  };
}
