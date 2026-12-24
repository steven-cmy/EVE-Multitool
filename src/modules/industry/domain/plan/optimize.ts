/**
 * 最优推荐：自底向上的动态规划，best(t) = min(买, 造)。
 *  - 每个节点按「合并后的总需求 Q」评估：买 = 单价 × Q；造 = 各材料按下层的有效单价（最优总成本 ÷ 需求）计价
 *    + 任务费 + 发明成本，材料数量取 calcBuild（各工具的取整规则）的结果；
 *  - 用户固定（pin）的节点当作常数，不参与优化，但它的成本照常往上传；
 *  - 需求量与买 / 造互相影响（一个节点改成买，下层需求就变了），所以「展开 → DP → 再展开」迭代到决定不再变化，
 *    最多 MAX_ITERATIONS 次，不收敛给出 iterations 警告；
 *  - 目标产物本身始终推荐「造」（买目标要用户自己固定）；
 *  - 目标：minCost 看总花费，填了 slotHourValue 时每个任务小时也折成钱（目标产出固定时收入不变，所以成本最低就是利润最高）；
 *    maxIskPerHour 用 Dinkelbach 迭代最大化「利润 ÷ 任务总小时」；minTime 能买就买，时间最短；
 *  - T2 产物同时在「买 BPC / 发明」「买 T1 BPC / 拷贝」「解码器」三个维度里选期望成本最低的组合。
 *  - 槽位约束（capacity，仅 maxIskPerHour）：给定各槽位池在计划窗口内的可用槽位秒数，超出时只保留「自造节省 ÷ 增加的任务小时」
 *    最高的节点自造，其余改成买（小贪心背包：每次把密度最低的自造节点改成买，直到不超出或没有可改的）。
 * 全部是纯函数，不触网。
 */
import type { Decryptor } from '../invention';
import type { InventionOption } from './chain';
import { blueprintCost, type BlueprintChoice } from './blueprints';
import { planCosts } from './costs';
import { inventionTotalCost } from './chain';
import type { PlanEnv } from './env';
import type { LibraryEntry, Stock } from './library';
import { SLOT_POOLS, poolOf, poolSeconds, type SlotCounts, type SlotPool } from './slots';
import {
  calcBuild,
  DEFAULT_ASSUMED_BLUEPRINT,
  MAX_PLAN_DEPTH,
  resolvePlan,
  type BpcPurchase,
  type BuildCalc,
  type PlanTarget,
  type ResolvedPlan,
} from './resolve';
import {
  DEFAULT_INVENTION_PREFS,
  type InventionPrefs,
  type NodeMethod,
  type Objective,
  type Recipe,
  type RecipeBook,
  type SelfSource,
  type Warning,
} from './types';

export const MAX_ITERATIONS = 5;
const DINKELBACH_ROUNDS = 8;

export interface PricedDecryptor {
  decryptor: Decryptor;
  /** 单价；没有价格的解码器不参与自动选择 */
  price: number | undefined;
}

export interface OptimizeInput {
  targets: readonly PlanTarget[];
  /** 用户固定的选择（buy / build）；缺省 = 没固定，由优化决定 */
  overrides: Readonly<Record<number, NodeMethod>>;
  book: RecipeBook;
  env: PlanEnv;
  /** 材料直接买的单价（有运费时是到手价） */
  prices: ReadonlyMap<number, number>;
  /** 自己造的组件搬到下一步的运费（每个）；缺省 0 */
  transfer?: (typeID: number) => number;
  objective: Objective;
  /** 一个任务小时值多少 ISK（minCost 的时间成本；maxIskPerHour 的下限），缺省 0 */
  slotHourValue?: number;
  decryptors?: readonly PricedDecryptor[];
  /** 各 T2 产物的发明偏好（缺省 = DEFAULT_INVENTION_PREFS） */
  invention?: Readonly<Record<number, InventionPrefs>>;
  assumed?: { me: number; te: number };
  /** 蓝图库：拥有的蓝图用真实 ME / TE，T2 不再发明 */
  library?: (blueprintTypeID: number) => LibraryEntry | undefined;
  /** 图纸另外拷贝或买的 */
  blueprint?: (productTypeID: number) => BlueprintChoice | undefined;
  /** 库存：抵扣需求（目标除外） */
  stock?: Readonly<Stock>;
  selfSources?: Readonly<Record<number, SelfSource>>;
  planetarySeconds?: number;
  maxDepth?: number;
  /** maxIskPerHour 用：给定一份展开好的计划，返回利润（含收入）与任务总秒数；缺省按「收入 0」只看成本 */
  score?: (plan: ResolvedPlan) => { profit: number; seconds: number };
  maxIterations?: number;
  /** 各槽位池在计划窗口内可用的槽位秒数（槽位数 × 窗口秒数）；缺省 / 缺池 = 不限。maxIskPerHour 超出时按节省密度保留自造 */
  capacity?: Partial<Record<SlotPool, number>>;
}

/** 一个 T2 产物选定的发明方案 */
export interface InventionDecision {
  t2: 'buy' | 'invent';
  t1: 'copy' | 'buy';
  decryptorTypeID?: number;
}

export type EvaluationReason =
  | 'pinned'
  | 'noRecipe'
  | 'noBuyPrice'
  | 'noBuildCost'
  | 'buildCheaper'
  | 'buyCheaper'
  | 'timeValue'
  | 'fastest'
  | 'targetBuilt'
  | 'selfSupplied'
  | 'slotLimit';

export interface NodeEvaluation {
  typeID: number;
  /** 合并需求下直接买的总价；没有价格为 undefined */
  buyCost: number | undefined;
  /** 造的总价（下层按各自最优计价）；有材料缺价格为 undefined */
  buildCost: number | undefined;
  /** 造的总工作秒数（含下层选择造的部分） */
  buildTimeSeconds: number;
  /** 造比买省下的 ISK ÷ 造的任务小时；没有可比数据 / 零耗时为 undefined */
  iskPerHourSaved: number | undefined;
  /** 不考虑固定时优化给出的办法 */
  recommended: 'buy' | 'build';
  /** 实际采用：固定的取固定，否则等于 recommended */
  chosen: 'buy' | 'build';
  /** 造 − 买（负 = 造更省）；有一边缺价格为 undefined */
  delta: number | undefined;
  reasons: EvaluationReason[];
  /** T2：选定的发明方案 */
  invention?: InventionDecision;
}

export interface OptimizeResult {
  /** 每个有配方的可造节点的最终办法（含固定的） */
  methods: Map<number, 'buy' | 'build'>;
  evaluations: Map<number, NodeEvaluation>;
  inventions: Map<number, InventionDecision>;
  iterations: number;
  converged: boolean;
  warnings: Warning[];
  /** 用这份结果展开出的计划（优化目标下的最优计划） */
  plan: ResolvedPlan;
  /** 槽位约束的结果（只在给了 capacity 且目标为 maxIskPerHour 时有） */
  capacity?: CapacityFit;
}

export interface CapacityFit {
  /** 因槽位不够由造改成买的物品 */
  dropped: number[];
  /** 最终各池的任务秒数 / 限额 */
  usage: SlotCounts;
  limit: Partial<Record<SlotPool, number>>;
  /** 还超出的池（可改的节点都改完了仍超出，通常是固定的或目标本身） */
  stillOver: SlotPool[];
}

// ---------------------------------------------------------------------------
// 单个节点「造」的评估（DP 与「当前计划里 auto 的发明选择」共用）
// ---------------------------------------------------------------------------

/** 每个产出的有效成本与耗时 */
export interface Unit {
  cost: number;
  seconds: number;
}

export interface EvalContext {
  /** 材料的单价 / 耗时；undefined = 没有价格也没有配方 */
  unit(typeID: number): Unit | undefined;
  /** 数据核心 / 解码器等的买价 */
  priceOf(typeID: number): number | undefined;
  /** 每任务小时折多少钱 */
  lambda: number;
  objective: Objective;
  assumed: { me: number; te: number };
  library?: (blueprintTypeID: number) => LibraryEntry | undefined;
  blueprint?: (productTypeID: number) => BlueprintChoice | undefined;
  transfer?: (typeID: number) => number;
}

export interface Candidate {
  option?: InventionOption;
  purchase?: BpcPurchase;
  decision?: InventionDecision;
}

export interface BuildEval {
  /** 造出需要的数量要多少钱（整批成本按产量分摊，余料不算）；undefined = 有材料没价格 */
  cost: number | undefined;
  /** 总工作秒数（任务 + 发明 / 拷贝 + 下层选择造的部分） */
  seconds: number;
  /** cost + lambda × 小时；cost 缺失时为 Infinity。成品是图纸拷贝时按每个流程算：各种解码器出来的流程数不一样 */
  weighted: number;
  /** 只算蓝图（发明或买拷贝）的钱：别的材料缺价格、总价比不了时，用它挑发明方案 */
  blueprintCost: number;
  calc: BuildCalc;
  candidate: Candidate;
}

export function evaluateBuild(
  env: PlanEnv,
  recipe: Recipe,
  quantity: number,
  ctx: EvalContext,
  candidate: Candidate,
): BuildEval {
  const calc = calcBuild(env, recipe, quantity, ctx.assumed, candidate.option, candidate.purchase, ctx.library?.(recipe.blueprintTypeID), 0, ctx.blueprint?.(recipe.productTypeID));
  let cost: number | undefined = calc.jobPlan.jobCost;
  let seconds = calc.jobPlan.totalSeconds;
  for (const material of calc.jobPlan.materials) {
    const unit = ctx.unit(material.typeID);
    if (!unit) {
      cost = undefined;
      break;
    }
    cost += material.quantity * unit.cost;
    seconds += material.quantity * unit.seconds;
  }
  const copies = blueprintCost(calc);
  if (cost !== undefined) cost += copies;
  if (calc.copying) seconds += Math.round(calc.copying.count * calc.copying.secondsExact);
  const total = calc.invention && inventionTotalCost(calc.invention, ctx.priceOf);
  const science = !total ? 0 : Number.isFinite(total.cost) && total.missing.length === 0 ? total.cost : Number.POSITIVE_INFINITY;
  if (cost !== undefined && calc.invention && total) {
    if (science === Number.POSITIVE_INFINITY) cost = undefined;
    else {
      cost += total.cost;
      seconds += Math.round(calc.invention.attempts * calc.invention.attemptSeconds);
    }
  }
  if (cost !== undefined) {
    cost = cost * (quantity / (calc.runs * recipe.outputQuantity)) + quantity * (ctx.transfer?.(recipe.productTypeID) ?? 0);
    // 运费算不出来时，和缺价格一样
    if (Number.isNaN(cost)) cost = undefined;
  }
  const each = recipe.kind === 'blueprint' ? (calc.invention?.bpcRuns ?? 1) : 1;
  const weighted = cost === undefined ? Number.POSITIVE_INFINITY : (cost + (ctx.lambda * seconds) / 3600) / each;
  return { cost, seconds, weighted, blueprintCost: Number.isNaN(copies) ? Number.POSITIVE_INFINITY : (science + copies) / each, calc, candidate };
}

/** 比较两个评估：minTime 先比时间再比钱，其余比加权成本；a 严格更好返回 true */
const better = (a: BuildEval, b: BuildEval, objective: Objective): boolean => {
  if (objective === 'minTime') {
    if (a.seconds !== b.seconds) return a.seconds < b.seconds;
    return (a.cost ?? Infinity) < (b.cost ?? Infinity);
  }
  if (a.cost === undefined && b.cost === undefined) return a.blueprintCost < b.blueprintCost;
  return a.weighted < b.weighted;
};

/** 某 T2 产物按偏好展开的候选方案（买 BPC / 发明 × T1 买 / 拷贝 × 解码器） */
export function inventionCandidates(
  recipe: Recipe,
  prefsInput: InventionPrefs | undefined,
  decryptors: readonly PricedDecryptor[],
  owned?: LibraryEntry,
): Candidate[] {
  const copyIsGoal = recipe.kind === 'blueprint';
  const source = recipe.kind === 'manufacturing' || copyIsGoal ? recipe.invention : undefined;
  // 蓝图库里已有这张蓝图：不发明也不买，只有一种办法
  if (!source || (owned && !copyIsGoal)) return [{}];
  const prefs = prefsInput ?? DEFAULT_INVENTION_PREFS;
  const result: Candidate[] = [];

  // 选了买就是买，没有价格时成本算不出来，不会悄悄换成发明
  const t2Invent = copyIsGoal || prefs.t2 !== 'buy';
  const t2Buy = !copyIsGoal && (prefs.t2 === 'buy' || (prefs.t2 === 'auto' && prefs.t2Price !== undefined));
  if (t2Invent) {
    // T3：没有拷贝这一说，手填了价格就按手填的，否则按市场价；没指定古文物时每种都比
    const relics = source.relics ? (source.relics.some((entry) => entry.t1BlueprintTypeID === prefs.relic) ? [prefs.relic] : source.relics.map((entry) => entry.t1BlueprintTypeID)) : [undefined];
    const t1Options: ('copy' | 'buy')[] =
      source.relic ? [prefs.t1 === 'buy' ? 'buy' : 'copy'] : prefs.t1 === 'copy' ? ['copy'] : prefs.t1 === 'buy' ? ['buy'] : prefs.t1Price !== undefined ? ['copy', 'buy'] : ['copy'];
    let decryptorOptions: (Decryptor | undefined)[];
    if (prefs.decryptor === 'none') decryptorOptions = [undefined];
    else if (prefs.decryptor === 'auto') {
      decryptorOptions = [undefined, ...decryptors.filter((entry) => entry.price !== undefined).map((entry) => entry.decryptor)];
    } else {
      const chosen = decryptors.find((entry) => entry.decryptor.typeID === prefs.decryptor)?.decryptor;
      decryptorOptions = [chosen];
    }
    for (const relic of relics) {
      for (const t1 of t1Options) {
        for (const decryptor of decryptorOptions) {
          result.push({
            option: { decryptor, t1, t1Price: t1 === 'buy' ? prefs.t1Price : undefined, ...(relic ? { relic } : {}) },
            decision: { t2: 'invent', t1, decryptorTypeID: decryptor?.typeID },
          });
        }
      }
    }
  }
  if (t2Buy) {
    result.push({ purchase: { price: prefs.t2Price ?? Number.NaN }, decision: { t2: 'buy', t1: 'copy' } });
  }
  return result.length > 0 ? result : [{ option: { t1: 'copy' }, decision: { t2: 'invent', t1: 'copy' } }];
}

/** 在候选里挑最好的一个（上下文里的下层单价决定材料成本） */
export function bestCandidate(
  env: PlanEnv,
  recipe: Recipe,
  quantity: number,
  ctx: EvalContext,
  candidates: readonly Candidate[],
): BuildEval {
  let best: BuildEval | undefined;
  for (const candidate of candidates) {
    const evaluated = evaluateBuild(env, recipe, quantity, ctx, candidate);
    if (!best || better(evaluated, best, ctx.objective)) best = evaluated;
  }
  return best!;
}

/** 材料价格 + 解码器自带的价格（解码器价格优先，保证评估与 UI 显示同一个数） */
const priceWith = (prices: ReadonlyMap<number, number>, decryptors: readonly PricedDecryptor[] = []) => {
  const own = new Map<number, number>();
  for (const entry of decryptors) if (entry.price !== undefined) own.set(entry.decryptor.typeID, entry.price);
  return (typeID: number): number | undefined => own.get(typeID) ?? prices.get(typeID);
};

/**
 * 当前计划里「自动」的发明选择：解码器选自动 / T2 选自动 / T1 选自动时，
 * 按当前需求和「材料直接买」的价格挑期望成本最低的（需求是 resolve 展开到该节点时的合并总需求）。
 */
export function inventionResolvers(input: {
  book: RecipeBook;
  env: PlanEnv;
  prices: ReadonlyMap<number, number>;
  invention?: Readonly<Record<number, InventionPrefs>>;
  decryptors?: readonly PricedDecryptor[];
  assumed?: { me: number; te: number };
  library?: (blueprintTypeID: number) => LibraryEntry | undefined;
  slotHourValue?: number;
  objective?: Objective;
}): {
  inventionOption: (typeID: number, demand: number) => InventionOption;
  bpcPurchase: (typeID: number, demand: number) => BpcPurchase | undefined;
} {
  const priceOf = priceWith(input.prices, input.decryptors);
  const ctx: EvalContext = {
    unit: (typeID) => {
      const price = priceOf(typeID);
      return price === undefined ? undefined : { cost: price, seconds: 0 };
    },
    priceOf,
    lambda: (input.objective ?? 'minCost') === 'minCost' ? (input.slotHourValue ?? 0) : 0,
    objective: input.objective === 'minTime' ? 'minTime' : 'minCost',
    assumed: input.assumed ?? DEFAULT_ASSUMED_BLUEPRINT,
    library: input.library,
  };
  const cache = new Map<string, BuildEval>();
  const pick = (typeID: number, demand: number): BuildEval | undefined => {
    const recipe = input.book.get(typeID);
    if (!recipe?.invention) return undefined;
    const key = `${typeID}:${demand}`;
    let hit = cache.get(key);
    if (!hit) {
      // 「当前计划」里 T2 / T1 的 auto 取 P1 的默认（发明 + 拷贝）；只有解码器 auto 才挑最优
      const prefs = input.invention?.[typeID] ?? DEFAULT_INVENTION_PREFS;
      const current: InventionPrefs = {
        ...prefs,
        t2: prefs.t2 === 'auto' ? 'invent' : prefs.t2,
        t1: prefs.t1 === 'auto' ? 'copy' : prefs.t1,
      };
      hit = bestCandidate(input.env, recipe, demand, ctx, inventionCandidates(recipe, current, input.decryptors ?? [], input.library?.(recipe.blueprintTypeID)));
      cache.set(key, hit);
    }
    return hit;
  };
  return {
    inventionOption: (typeID, demand) => pick(typeID, demand)?.candidate.option ?? { t1: 'copy' },
    bpcPurchase: (typeID, demand) => pick(typeID, demand)?.candidate.purchase,
  };
}

// ---------------------------------------------------------------------------
// 动态规划
// ---------------------------------------------------------------------------

interface SolveOutput {
  methods: Map<number, 'buy' | 'build'>;
  free: Map<number, 'buy' | 'build'>;
  candidates: Map<number, Candidate>;
  evaluations: Map<number, NodeEvaluation>;
  iterations: number;
  converged: boolean;
}

function solve(input: OptimizeInput, lambda: number): SolveOutput {
  const { book, env, prices } = input;
  const assumed = input.assumed ?? DEFAULT_ASSUMED_BLUEPRINT;
  const maxDepth = input.maxDepth ?? MAX_PLAN_DEPTH;
  const maxIterations = input.maxIterations ?? MAX_ITERATIONS;
  const decryptors = input.decryptors ?? [];
  const self = input.selfSources ?? {};
  const targetIds = new Set(input.targets.map((target) => target.typeID));

  const pinnedOf = (typeID: number): 'buy' | 'build' | undefined => {
    const value = input.overrides[typeID];
    return value === 'buy' || value === 'build' ? value : undefined;
  };
  const buildable = (typeID: number) => book.has(typeID) && !self[typeID];

  // ---- 可能被造的子图（没有配方、自产的不再往下；固定为买的也要评估，用来显示「造会怎样」），孩子在前的顺序 ----
  const order: number[] = [];
  const state = new Map<number, 'visiting' | 'done'>();
  const visit = (typeID: number, depth: number): void => {
    if (!buildable(typeID) || depth > maxDepth) return;
    const mark = state.get(typeID);
    if (mark) return; // 'visiting' 是环：这条边不再展开
    state.set(typeID, 'visiting');
    for (const material of book.get(typeID)!.materials) visit(material.typeID, depth + 1);
    state.set(typeID, 'done');
    order.push(typeID);
  };
  for (const target of input.targets) visit(target.typeID, 0);

  // ---- 单位价格 ----
  const buyUnit = (typeID: number): Unit | undefined => {
    const own = self[typeID];
    if (own) return Number.isNaN(own.unitCost) ? undefined : { cost: own.unitCost, seconds: own.perHour > 0 ? 3600 / own.perHour : 0 };
    const price = prices.get(typeID);
    return price === undefined ? undefined : { cost: price, seconds: 0 };
  };

  const pins: Record<number, NodeMethod> = {};
  for (const [key, value] of Object.entries(input.overrides)) {
    if (value === 'buy' || value === 'build') pins[Number(key)] = value;
  }
  const resolveWith = (
    methods: ReadonlyMap<number, 'buy' | 'build'>,
    candidates: ReadonlyMap<number, Candidate>,
    ignorePins = false,
  ) =>
    resolvePlan({
      targets: input.targets,
      overrides: ignorePins ? Object.fromEntries(methods) : { ...pins, ...Object.fromEntries(methods) },
      book,
      env,
      assumed,
      selfSources: input.selfSources,
      planetarySeconds: input.planetarySeconds,
      library: input.library,
      blueprint: input.blueprint,
      stock: input.stock,
      maxDepth,
      inventionOption: (typeID) => candidates.get(typeID)?.option ?? { t1: 'copy' },
      bpcPurchase: (typeID) => candidates.get(typeID)?.purchase,
    });

  // ---- 初始决定：固定的取固定，其余全造（P1 的默认），算出潜在需求 ----
  let methods = new Map<number, 'buy' | 'build'>();
  for (const typeID of order) methods.set(typeID, pinnedOf(typeID) ?? 'build');
  let candidates = new Map<number, Candidate>();
  // 潜在需求：所有节点（含固定为买的）都造时的合并需求，用来评估没有被展开的节点
  const potential = resolveWith(new Map(order.map((typeID) => [typeID, 'build' as const])), candidates, true);
  const potentialDemand = (typeID: number) => {
    const node = potential.nodes.get(typeID);
    return node && node.demand - node.fromStock > 0 ? node.demand - node.fromStock : (node?.demand ?? 1);
  };

  const free = new Map<number, 'buy' | 'build'>();
  const evaluations = new Map<number, NodeEvaluation>();
  let iterations = 0;
  let converged = false;

  for (let iteration = 1; iteration <= maxIterations; iteration++) {
    iterations = iteration;
    const plan = resolveWith(methods, candidates);
    const quantityOf = (typeID: number) => {
      const node = plan.nodes.get(typeID);
      const net = node ? node.demand - node.fromStock : 0;
      return net > 0 ? net : potentialDemand(typeID);
    };

    const units = new Map<number, Unit>();
    const nextMethods = new Map<number, 'buy' | 'build'>();
    const nextCandidates = new Map<number, Candidate>();
    evaluations.clear();
    free.clear();

    const ctx: EvalContext = {
      unit: (typeID) => units.get(typeID) ?? buyUnit(typeID),
      priceOf: priceWith(prices, decryptors),
      lambda,
      objective: input.objective,
      assumed,
      library: input.library,
      blueprint: input.blueprint,
      transfer: (typeID) => (targetIds.has(typeID) ? 0 : (input.transfer?.(typeID) ?? 0)),
    };

    for (const typeID of order) {
      const recipe = book.get(typeID)!;
      const quantity = quantityOf(typeID);
      const buyUnitOfNode = buyUnit(typeID);
      const buyCost = buyUnitOfNode === undefined ? undefined : buyUnitOfNode.cost * quantity;
      const candidateList = inventionCandidates(recipe, input.invention?.[typeID], decryptors, input.library?.(recipe.blueprintTypeID));
      const build = bestCandidate(env, recipe, quantity, ctx, candidateList);
      const buildCost = build.cost;
      const reasons: EvaluationReason[] = [];

      // 不考虑固定时的推荐
      let recommended: 'buy' | 'build';
      if (targetIds.has(typeID)) {
        // 计划页是用来「造」目标的：目标本身始终推荐造（买目标要自己固定），差额仍在评估里
        recommended = 'build';
        reasons.push('targetBuilt');
      } else if (input.objective === 'minTime') {
        if (buyCost !== undefined) {
          recommended = 'buy';
          reasons.push('fastest');
        } else {
          recommended = 'build';
          reasons.push('noBuyPrice');
        }
      } else if (buyCost === undefined && buildCost === undefined) {
        recommended = 'build';
        reasons.push('noBuyPrice', 'noBuildCost');
      } else if (buyCost === undefined) {
        recommended = 'build';
        reasons.push('noBuyPrice');
      } else if (buildCost === undefined) {
        recommended = 'buy';
        reasons.push('noBuildCost');
      } else {
        const buyWeighted = buyCost + (lambda * (buyUnitOfNode!.seconds * quantity)) / 3600;
        recommended = build.weighted < buyWeighted ? 'build' : 'buy';
        reasons.push(recommended === 'build' ? 'buildCheaper' : 'buyCheaper');
        if (lambda > 0 && (buildCost < buyCost) !== (recommended === 'build')) reasons.push('timeValue');
      }
      free.set(typeID, recommended);

      const pinned = pinnedOf(typeID);
      const chosen = pinned ?? recommended;
      if (pinned) reasons.unshift('pinned');
      nextMethods.set(typeID, chosen);
      nextCandidates.set(typeID, build.candidate);

      // 往上传的单位成本：选了造用造的，选了买用买的（缺价格时仍给个 0 避免整串变成未知）
      if (chosen === 'build' && buildCost !== undefined) {
        units.set(typeID, { cost: buildCost / quantity, seconds: build.seconds / quantity });
      } else if (buyUnitOfNode) {
        units.set(typeID, buyUnitOfNode);
      }

      evaluations.set(typeID, {
        typeID,
        buyCost,
        buildCost,
        buildTimeSeconds: build.seconds,
        iskPerHourSaved:
          buyCost !== undefined && buildCost !== undefined && build.seconds > 0
            ? ((buyCost - buildCost) / build.seconds) * 3600
            : undefined,
        recommended,
        chosen,
        delta: buyCost !== undefined && buildCost !== undefined ? buildCost - buyCost : undefined,
        reasons,
        invention: build.candidate.decision,
      });
    }

    const same =
      order.every((typeID) => nextMethods.get(typeID) === methods.get(typeID)) &&
      order.every((typeID) => JSON.stringify(nextCandidates.get(typeID)?.decision) === JSON.stringify(candidates.get(typeID)?.decision));
    methods = nextMethods;
    candidates = nextCandidates;
    if (same) {
      converged = true;
      break;
    }
  }

  return { methods, free, candidates, evaluations, iterations, converged };
}

/** 用一份优化结果展开计划 */
export function resolveOptimal(
  input: OptimizeInput,
  methods: ReadonlyMap<number, 'buy' | 'build'>,
  candidates: ReadonlyMap<number, Candidate>,
): ResolvedPlan {
  const pins: Record<number, NodeMethod> = {};
  for (const [key, value] of Object.entries(input.overrides)) {
    if (value === 'buy' || value === 'build') pins[Number(key)] = value;
  }
  return resolvePlan({
    targets: input.targets,
    overrides: { ...pins, ...Object.fromEntries(methods) },
    book: input.book,
    env: input.env,
    planetarySeconds: input.planetarySeconds,
    assumed: input.assumed,
    selfSources: input.selfSources,
    library: input.library,
    blueprint: input.blueprint,
    stock: input.stock,
    maxDepth: input.maxDepth,
    inventionOption: (typeID) => candidates.get(typeID)?.option ?? { t1: 'copy' },
    bpcPurchase: (typeID) => candidates.get(typeID)?.purchase,
  });
}

export function optimize(input: OptimizeInput): OptimizeResult {
  const pinsOf = (): Map<number, 'buy' | 'build'> => {
    const map = new Map<number, 'buy' | 'build'>();
    for (const [key, value] of Object.entries(input.overrides)) if (value === 'buy' || value === 'build') map.set(Number(key), value);
    return map;
  };
  const baseLambda = input.objective === 'minCost' || input.objective === 'maxIskPerHour' ? Math.max(0, input.slotHourValue ?? 0) : 0;
  let lambda = baseLambda;
  let output = solve(input, lambda);
  let plan = resolveOptimal(input, output.methods, output.candidates);

  if (input.objective === 'maxIskPerHour') {
    // Dinkelbach：λ = 当前方案的 利润 ÷ 任务小时，再按 cost + λ × 小时 重新优化，直到 λ 不变
    const score = input.score ?? ((p: ResolvedPlan) => ({ profit: -estimateCost(p, input.prices), seconds: p.totalSeconds }));
    // 没有任务（全买）的方案没有「每小时」可言，不参与比较；始终保留比值最高的那一个
    let best = { output, plan, ratio: Number.NEGATIVE_INFINITY };
    for (let round = 0; round < DINKELBACH_ROUNDS; round++) {
      const current = score(plan);
      if (!(current.seconds > 0)) break;
      const ratio = (current.profit / current.seconds) * 3600;
      if (ratio > best.ratio) best = { output, plan, ratio };
      else break;
      const next = Math.max(baseLambda, ratio);
      if (Math.abs(next - lambda) <= 1e-9 * Math.max(1, Math.abs(lambda))) break;
      lambda = next;
      output = solve(input, lambda);
      plan = resolveOptimal(input, output.methods, output.candidates);
    }
    if (best.ratio > Number.NEGATIVE_INFINITY) {
      output = best.output;
      plan = best.plan;
    }
  }

  let capacityFit: CapacityFit | undefined;
  if (input.objective === 'maxIskPerHour' && input.capacity) {
    const fit = fitCapacity(input, output, plan, input.capacity);
    output = fit.output;
    plan = fit.plan;
    capacityFit = fit.fit;
  }

  const warnings: Warning[] = [...plan.warnings];
  if (!output.converged) warnings.push({ kind: 'iterations', limit: input.maxIterations ?? MAX_ITERATIONS });

  const inventions = new Map<number, InventionDecision>();
  for (const [typeID, candidate] of output.candidates) {
    if (candidate.decision) inventions.set(typeID, candidate.decision);
  }
  const methods = new Map(output.methods);
  for (const [typeID, method] of pinsOf()) if (!methods.has(typeID)) methods.set(typeID, method);
  return {
    methods,
    evaluations: output.evaluations,
    inventions,
    iterations: output.iterations,
    converged: output.converged,
    warnings,
    plan,
    capacity: capacityFit,
  };
}

/** 没有收入信息时的成本估计（买的叶子 + 任务费 + 发明期望值 − 余料），maxIskPerHour 的默认评分用 */
function estimateCost(plan: ResolvedPlan, prices: ReadonlyMap<number, number>): number {
  let cost = 0;
  for (const [typeID, quantity] of plan.leaves) {
    const self = plan.nodes.get(typeID)?.self;
    cost += quantity * (self ? self.unitCost : (prices.get(typeID) ?? 0));
  }
  for (const node of plan.nodes.values()) {
    cost += node.jobPlan?.jobCost ?? 0;
    const copies = blueprintCost(node);
    if (Number.isFinite(copies)) cost += copies;
    if (node.invention) {
      const total = inventionTotalCost(node.invention, (typeID) => prices.get(typeID));
      if (Number.isFinite(total.cost)) cost += total.cost;
    }
  }
  const { surplusCost } = planCosts(plan, prices);
  return Number.isFinite(surplusCost) ? cost - surplusCost : cost;
}

/**
 * 槽位约束：maxIskPerHour 的最优方案如果某个槽位池的任务秒数超过限额，
 * 就把「自造节省 ÷ 任务小时」最低的（固定的、目标本身、买价未知的不动）一个个改成买，直到不超出。
 */
function fitCapacity(
  input: OptimizeInput,
  output: SolveOutput,
  plan: ResolvedPlan,
  limit: Partial<Record<SlotPool, number>>,
): { output: SolveOutput; plan: ResolvedPlan; fit: CapacityFit } {
  const targets = new Set(input.targets.map((target) => target.typeID));
  const methods = new Map(output.methods);
  const evaluations = new Map(output.evaluations);
  const dropped: number[] = [];
  let current = plan;
  const over = (p: ResolvedPlan) => {
    const usage = poolSeconds(p.jobs);
    return { usage, pools: SLOT_POOLS.filter((pool) => limit[pool] !== undefined && usage[pool] > limit[pool]!) };
  };
  for (let guard = 0; guard < 200; guard++) {
    const state = over(current);
    if (state.pools.length === 0) break;
    let pick: { typeID: number; density: number; saved: number } | undefined;
    for (const node of current.nodes.values()) {
      const evaluation = evaluations.get(node.typeID);
      if (node.method !== 'build' || !node.recipe || !evaluation || targets.has(node.typeID)) continue;
      const pinned = input.overrides[node.typeID];
      if (pinned === 'build' || pinned === 'buy') continue;
      if (node.recipe.kind === 'planetary' || node.recipe.kind === 'blueprint' || !state.pools.includes(poolOf(node.recipe.kind))) continue;
      if (evaluation.buyCost === undefined) continue;
      const saved = evaluation.delta === undefined ? 0 : -evaluation.delta;
      const density = evaluation.iskPerHourSaved ?? saved;
      if (!pick || density < pick.density || (density === pick.density && saved < pick.saved)) {
        pick = { typeID: node.typeID, density, saved };
      }
    }
    if (!pick) break;
    methods.set(pick.typeID, 'buy');
    dropped.push(pick.typeID);
    const evaluation = evaluations.get(pick.typeID)!;
    evaluations.set(pick.typeID, { ...evaluation, chosen: 'buy', reasons: [...evaluation.reasons, 'slotLimit'] });
    current = resolveOptimal(input, methods, output.candidates);
  }
  const final = over(current);
  return {
    output: { ...output, methods, evaluations },
    plan: current,
    fit: { dropped, usage: final.usage, limit, stillOver: final.pools },
  };
}
