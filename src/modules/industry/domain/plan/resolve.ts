/**
 * 把「目标 + 买 / 造选择」展开成完整的计划：
 *  1. 自顶向下按选择决定每个物品买还是造（防成环、深度上限），把配方展开到叶子；
 *  2. 按物品 typeID 合并需求量 Q(t)（同一中间品被多处引用只算一个节点）；
 *  3. 父节点先于子节点的拓扑序逐个「造」的物品：runs = ceil(Q / 每流程产量)，surplus = runs × 产量 − Q，
 *     再调 env.runJob（computeManufacturing / computeReaction，取整规则沿用各工具），材料需求累加到下层。
 *     合并后一次性取整，不是每个节点各自取整；
 *  4. T2 物品带出发明链（chain.ts）。
 * 这里不取价格：价格表与数量计算分离（pricing.ts / profit.ts），改 ME / 流程数不用重新取价。
 */
import type { BaseMaterial } from '../manufacturing';
import { copySource, type BlueprintChoice, type CopyPurchase, type CopyUse } from './blueprints';
import { stockCovers, type LibraryEntry, type LibrarySource, type Stock } from './library';
import { DEFAULT_INVENTION_OPTION, inventionMaterials, planInvention, type InventionOption, type InventionUse } from './chain';
import type { PlanEnv } from './env';
import { planJobs, type JobPlan } from './jobs';
import { onPlanet } from './planetary';
import { scienceJobSeconds, scienceRuns, splitAttempts } from './science';
import type { JobKind, NodeMethod, Recipe, RecipeBook, SelfSource, Warning } from './types';

export interface PlanTarget {
  typeID: number;
  quantity: number;
}

export const DEFAULT_ASSUMED_BLUEPRINT = { me: 10, te: 20 } as const;
export const MAX_PLAN_DEPTH = 12;

/** 直接买现成的 T2 BPC：每张的价格（手填）；流程数、ME、TE 不填时按发明默认产出（ME 2 / TE 4、SDE 基础流程数）假设 */
export interface BpcPurchase {
  price: number;
  runs?: number;
  me?: number;
  te?: number;
}

export interface ResolveInput {
  targets: readonly PlanTarget[];
  /** typeID → 买 / 造；auto 或缺省 = 交给 autoMethod */
  overrides: Readonly<Record<number, NodeMethod>>;
  book: RecipeBook;
  env: PlanEnv;
  /** auto 的取向（P2 的推荐）；缺省时有配方就造 */
  autoMethod?: (typeID: number) => 'buy' | 'build';
  /** T2 的发明选项（解码器、T1 蓝图来源）；缺省 = 无解码器、自己拷贝 */
  inventionOption?: (productTypeID: number, demand: number) => InventionOption;
  /** T2 BPC 直接买（而不是发明）：返回买价则该产物不再产生发明 / 拷贝任务 */
  bpcPurchase?: (productTypeID: number, demand: number) => BpcPurchase | undefined;
  /** 图纸不用已有的，另外拷贝或买 */
  blueprint?: (productTypeID: number) => BlueprintChoice | undefined;
  /** 无蓝图库时的假设：T1 蓝图 ME / TE */
  assumed?: { me: number; te: number };
  /** 蓝图库：蓝图 typeID → 拥有的那张（有则用它的真实 ME / TE / 流程数，T2 不再发明） */
  library?: (blueprintTypeID: number) => LibraryEntry | undefined;
  /** 库存：先抵扣需求再决定造多少 / 买多少（目标本身不抵扣） */
  stock?: Readonly<Stock>;
  /** 标成自产的原料（买 / 造之外） */
  selfSources?: Readonly<Record<number, SelfSource>>;
  /** 执行中的计划：手上和正在做的 T2 拷贝（张）、T1 拷贝（份）、发明材料，typeID → 数量 */
  onHand?: ReadonlyMap<number, number>;
  maxDepth?: number;
  /** 行星上的生产一共要多久，秒 */
  planetarySeconds?: number;
}

export type BlueprintOrigin = 'assumed' | 'invented' | 'bought' | 'library' | 'copied' | 'original';

/** 节点用到的是库里的蓝图（真实 ME / TE） */
export interface BlueprintUse {
  source: LibrarySource;
  original: boolean;
  /** 拥有的流程数（BPO 为 Infinity） */
  ownedRuns: number;
  /** 需要的流程数 */
  neededRuns: number;
}

/** 任务名字里写的物品：拷贝任务写被拷贝的那张图纸，其余写它为哪个物品做 */
export const jobItem = (job: Pick<PlanJob, 'kind' | 'typeID' | 'blueprintTypeID'>): number => (job.kind === 'copying' ? job.blueprintTypeID : job.typeID);

export interface PlanJob {
  key: string;
  kind: JobKind;
  /** 任务产物（发明 / 拷贝任务为对应的 T2 产物） */
  typeID: number;
  blueprintTypeID: number;
  runs: number;
  seconds: number;
  cost: number;
  /** 发明 / 拷贝任务：这个任务分到的期望尝试次数（可为小数） */
  attempts?: number;
}

export interface PlanNode {
  typeID: number;
  /** 合并后的总需求 */
  demand: number;
  /** 实际采取的办法 */
  method: 'buy' | 'build';
  /** 用户的选择（含 auto） */
  requested: NodeMethod;
  recipe?: Recipe;
  runs: number;
  produced: number;
  surplus: number;
  jobPlan?: JobPlan;
  /** 各任务取整后的材料合计 */
  materials: BaseMaterial[];
  me: number;
  te: number;
  origin: BlueprintOrigin;
  /** origin 为 library 时：蓝图来源与流程数 */
  blueprint?: BlueprintUse;
  /** 库存抵扣的数量（0 = 没有） */
  fromStock: number;
  invention?: InventionUse;
  /** 直接买拷贝：张数 = 制造任务数 */
  bpcPurchase?: CopyPurchase;
  /** 自己拷贝 */
  copying?: CopyUse;
  /** 买原版：不算成本，只占用资金；执行中已经买了的是 0 */
  original?: { price: number };
  self?: SelfSource;
  /** 这个节点自己的任务费（不含下层）、总工作时间、关键路径完工时间 */
  jobCost: number;
  seconds: number;
  finishSeconds: number;
  /** 不限槽位时发明（含拷贝）的墙钟时间：先拷贝再发明，各取最长的一个任务 */
  scienceSeconds?: number;
}

export interface ResolvedPlan {
  targets: PlanTarget[];
  nodes: Map<number, PlanNode>;
  /** 要造的物品，父节点在前（拓扑序） */
  order: number[];
  /** 买入（含自产）的叶子 → 总数量 */
  leaves: Map<number, number>;
  jobs: PlanJob[];
  inventions: InventionUse[];
  /** 所有占工业槽位的任务的总工作时间（槽位 × 秒）；行星开发和采矿不算 */
  totalSeconds: number;
  /** 槽位足够时的最短墙钟时间 */
  criticalSeconds: number;
  /** 行星上的生产一共要多久，秒；没有在行星上生产的是 0 */
  planetarySeconds: number;
  warnings: Warning[];
}

export interface BuildCalc {
  runs: number;
  me: number;
  te: number;
  origin: BlueprintOrigin;
  blueprint?: BlueprintUse;
  jobPlan: JobPlan;
  invention?: InventionUse;
  bpcPurchase?: CopyPurchase;
  copying?: CopyUse;
  original?: { price: number };
}

/**
 * 一个物品「造」Q 个的全部计算：流程数、蓝图假设（T1 ME10 / TE20，T2 取发明产出）、拆任务、
 * 各任务取整后的材料、T2 的发明链。resolve 和买造对比共用它。
 */
export function calcBuild(
  env: PlanEnv,
  recipe: Recipe,
  quantity: number,
  assumed: { me: number; te: number } = DEFAULT_ASSUMED_BLUEPRINT,
  inventionOption?: InventionOption,
  purchase?: BpcPurchase,
  owned?: LibraryEntry,
  /** 已经有的蓝图拷贝张数 */
  copies = 0,
  /** 图纸另外拷贝或买；有这一项就不看 owned */
  chosen?: BlueprintChoice,
): BuildCalc {
  const runs = Math.max(1, Math.ceil(quantity / recipe.outputQuantity));
  if (recipe.kind === 'blueprint') {
    // 图纸拷贝本身就是成品：发明或拷贝完就结束，没有制造任务，也没有往下的材料
    const jobPlan: JobPlan = { jobs: [], materials: [], jobCost: 0, totalSeconds: 0, longestSeconds: 0, maxRunsPerJob: runs, limit: 'none' };
    if (recipe.invention) {
      const invention = planInvention(env, recipe.invention, inventionOption ?? DEFAULT_INVENTION_OPTION, runs);
      return { runs, me: invention.me, te: invention.te, origin: 'invented', jobPlan, invention };
    }
    const each = chosen?.runs ?? recipe.maxProductionLimit;
    const single = env.copyOne(copySource(recipe));
    const fee = single.fee * each;
    const { me, te } = chosen ?? assumed;
    return { runs, me, te, origin: 'copied', jobPlan, copying: { count: runs, runs: each, secondsExact: (single.secondsExact ?? single.seconds) * each, fee, cost: runs * fee } };
  }
  const source = recipe.kind === 'manufacturing' ? recipe.invention : undefined;
  const lacking = (jobs: number) => Math.max(0, Math.ceil(jobs - copies - 1e-6));
  if (chosen && !source) {
    const { way, me, te } = chosen;
    const limit = way === 'buyCopy' ? Math.max(1, Math.min(recipe.maxProductionLimit, chosen.runs ?? recipe.maxProductionLimit)) : recipe.maxProductionLimit;
    const jobPlan = planJobs(env, recipe, runs, me, te, limit);
    if (way === 'buyOriginal') return { runs, me, te, origin: 'original', jobPlan, original: { price: chosen.bought ? 0 : (chosen.price ?? chosen.market ?? Number.NaN) } };
    const count = lacking(jobPlan.jobs.length);
    // 一次拷出来的几张流程数一样，按最大的那个任务
    const each = Math.max(...jobPlan.jobs.map((job) => job.runs));
    if (way === 'buyCopy') {
      const copyRuns = chosen.runs === undefined ? each : limit;
      const unitPrice = chosen.price ?? (chosen.market ?? Number.NaN) * copyRuns;
      return { runs, me, te, origin: 'bought', jobPlan, bpcPurchase: { count, runs: copyRuns, unitPrice, total: count > 0 ? count * unitPrice : 0 } };
    }
    const single = env.copyOne(copySource(recipe));
    const fee = single.fee * each;
    return { runs, me, te, origin: 'copied', jobPlan, copying: { count, runs: each, secondsExact: (single.secondsExact ?? single.seconds) * each, fee, cost: count * fee } };
  }
  if (owned && recipe.kind === 'manufacturing') {
    // 库里有这张蓝图：用它的真实 ME / TE；拷贝的单个任务不能超过剩余流程数；不再发明 / 买 BPC
    const limit = owned.original ? recipe.maxProductionLimit : Math.max(1, Math.min(recipe.maxProductionLimit, owned.runs));
    const jobPlan = planJobs(env, recipe, runs, owned.me, owned.te, limit);
    return {
      runs,
      me: owned.me,
      te: owned.te,
      origin: 'library',
      blueprint: { source: owned.source, original: owned.original, ownedRuns: owned.ownedRuns, neededRuns: runs },
      jobPlan,
    };
  }
  if (source && purchase) {
    const me = purchase.me ?? 2;
    const te = purchase.te ?? 4;
    const jobPlan = planJobs(env, recipe, runs, me, te, Math.max(1, purchase.runs ?? source.baseRuns));
    const count = lacking(jobPlan.jobs.length);
    const unitPrice = Math.max(0, purchase.price);
    return { runs, me, te, origin: 'bought', jobPlan, bpcPurchase: { count, runs: purchase.runs ?? source.baseRuns, unitPrice, total: count > 0 ? count * unitPrice : 0 } };
  }
  const option = source ? (inventionOption ?? DEFAULT_INVENTION_OPTION) : undefined;
  const base = source && option ? planInvention(env, source, option, 1) : undefined;
  const me = recipe.kind === 'manufacturing' ? (base?.me ?? assumed.me) : 0;
  const te = recipe.kind === 'manufacturing' ? (base?.te ?? assumed.te) : 0;
  const runLimit = base ? base.bpcRuns : recipe.maxProductionLimit;
  const jobPlan = planJobs(env, recipe, runs, me, te, runLimit);
  // 每个制造任务用一张 T2 BPC：张数 = 任务数
  const invention = source && option ? planInvention(env, source, option, Math.max(0, jobPlan.jobs.length - copies)) : undefined;
  return { runs, me, te, origin: base ? 'invented' : 'assumed', jobPlan, invention };
}

export function resolvePlan(input: ResolveInput): ResolvedPlan {
  const { book, env, overrides } = input;
  const targetIds = new Set(input.targets.map((target) => target.typeID));
  const stockOf = (typeID: number, demand: number) => (targetIds.has(typeID) ? 0 : stockCovers(input.stock, typeID, demand));
  const assumed = input.assumed ?? DEFAULT_ASSUMED_BLUEPRINT;
  const maxDepth = input.maxDepth ?? MAX_PLAN_DEPTH;
  const warnings: Warning[] = [];
  const warned = new Set<string>();
  const warn = (warning: Warning) => {
    const key = `${warning.kind}:${'typeID' in warning ? warning.typeID : ''}`;
    if (!warned.has(key)) {
      warned.add(key);
      warnings.push(warning);
    }
  };

  const targets: PlanTarget[] = [];
  for (const target of input.targets) {
    if (!(target.quantity > 0) || !Number.isFinite(target.quantity)) continue;
    const existing = targets.find((entry) => entry.typeID === target.typeID);
    if (existing) existing.quantity += target.quantity;
    else targets.push({ typeID: target.typeID, quantity: Math.ceil(target.quantity) });
  }

  const requestedOf = (typeID: number): NodeMethod => overrides[typeID] ?? 'auto';
  const decide = (typeID: number): 'buy' | 'build' => {
    if (!book.has(typeID)) return 'buy';
    const requested = requestedOf(typeID);
    if (requested === 'buy' || requested === 'build') return requested;
    return input.autoMethod ? input.autoMethod(typeID) : 'build';
  };

  // ---- 1. 发现要造的子图：成环、过深的节点强制买 ----
  const forcedBuy = new Set<number>();
  const builds = (typeID: number) => book.has(typeID) && !forcedBuy.has(typeID) && decide(typeID) === 'build';

  let order: number[] = [];
  for (let guard = 0; guard <= book.size + 1; guard++) {
    const state = new Map<number, 'visiting' | 'done'>();
    const post: number[] = [];
    let restart = false;
    const visit = (typeID: number, depth: number): void => {
      if (restart || !builds(typeID) || state.get(typeID) === 'done') return;
      if (depth > maxDepth) {
        forcedBuy.add(typeID);
        warn({ kind: 'depth', typeID });
        restart = true;
        return;
      }
      state.set(typeID, 'visiting');
      for (const material of book.get(typeID)!.materials) {
        if (restart) return;
        if (state.get(material.typeID) === 'visiting') {
          // material 是 typeID 的祖先：把闭环的这个节点改成买
          forcedBuy.add(typeID);
          warn({ kind: 'cycle', typeID });
          restart = true;
          return;
        }
        visit(material.typeID, depth + 1);
      }
      if (restart) return;
      state.set(typeID, 'done');
      post.push(typeID);
    };
    for (const target of targets) visit(target.typeID, 0);
    if (!restart) {
      order = post.reverse();
      break;
    }
  }

  // ---- 2./3. 合并需求，父节点先于子节点逐个取整 ----
  const demand = new Map<number, number>();
  for (const target of targets) demand.set(target.typeID, (demand.get(target.typeID) ?? 0) + target.quantity);

  const nodes = new Map<number, PlanNode>();
  const jobs: PlanJob[] = [];
  const inventions: InventionUse[] = [];
  /** 几种产物共用的发明材料，用掉就减 */
  const spare = new Map(input.onHand);
  const takeSpare = (typeID: number, wanted: number): number => {
    const used = Math.min(wanted, spare.get(typeID) ?? 0);
    if (used > 0) spare.set(typeID, spare.get(typeID)! - used);
    return used;
  };

  for (const typeID of order) {
    const recipe = book.get(typeID)!;
    const gross = demand.get(typeID) ?? 0;
    const fromStock = stockOf(typeID, gross);
    const quantity = gross - fromStock;
    if (quantity <= 0) {
      // 库存全部抵扣：不开任务，也不再往下要材料
      nodes.set(typeID, {
        typeID,
        demand: gross,
        method: 'build',
        requested: requestedOf(typeID),
        recipe,
        runs: 0,
        produced: 0,
        surplus: 0,
        materials: [],
        me: 0,
        te: 0,
        origin: 'assumed',
        fromStock,
        jobCost: 0,
        seconds: 0,
        finishSeconds: 0,
      });
      continue;
    }
    const chosen = input.blueprint?.(typeID);
    const owned = recipe.kind === 'manufacturing' && !chosen ? input.library?.(recipe.blueprintTypeID) : undefined;
    const { kind } = recipe;
    const calc = calcBuild(env, recipe, quantity, assumed, input.inventionOption?.(typeID, quantity), input.bpcPurchase?.(typeID, quantity), owned, spare.get(recipe.blueprintTypeID), chosen);
    const { runs, me, te, jobPlan, invention, origin, bpcPurchase, blueprint, copying, original } = calc;
    if (kind !== 'blueprint' && (invention || bpcPurchase || copying)) takeSpare(recipe.blueprintTypeID, jobPlan.jobs.length);
    if (blueprint && Number.isFinite(blueprint.ownedRuns) && blueprint.ownedRuns < blueprint.neededRuns) {
      warn({ kind: 'bpcShort', typeID, short: blueprint.neededRuns - blueprint.ownedRuns });
    }
    const option = invention?.option;
    if (invention) {
      if (input.onHand) invention.covered = new Map(inventionMaterials(invention).map((material) => [material.typeID, takeSpare(material.typeID, material.quantity)] as const).filter(([, used]) => used > 0));
      inventions.push(invention);
      if (!Number.isFinite(invention.attempts)) warn({ kind: 'zeroProbability', typeID });
    }
    if (recipe.kind === 'reaction' && env.reactionBlocked) warn({ kind: 'reactionBlocked', typeID });

    for (const material of jobPlan.materials) {
      demand.set(material.typeID, (demand.get(material.typeID) ?? 0) + material.quantity);
    }

    let seconds = jobPlan.totalSeconds;
    if (kind !== 'planetary' && kind !== 'blueprint') jobPlan.jobs.forEach((job, index) =>
      jobs.push({
        key: `${kind}:${typeID}:${index}`,
        kind,
        typeID,
        blueprintTypeID: recipe.blueprintTypeID,
        runs: job.runs,
        seconds: job.timeSeconds,
        cost: job.jobCost,
      }),
    );
    let jobCost = jobPlan.jobCost;
    let scienceReady = 0;
    /** 按次数拆成几个任务，返回最长的那个多久 */
    const addScience = (kind: 'invention' | 'copying', blueprintTypeID: number, attempts: number, exact: number, fee: number): number => {
      let longest = 0;
      splitAttempts(attempts, exact, env.maxJobSeconds ?? 0).perJob.forEach((share, index) => {
        const taken = scienceJobSeconds(share, exact);
        longest = Math.max(longest, taken);
        jobs.push({
          // 第一个任务沿用旧键，后面的加序号
          key: index === 0 ? `${kind}:${typeID}` : `${kind}:${typeID}:${index}`,
          kind,
          typeID,
          blueprintTypeID,
          runs: scienceRuns(share),
          seconds: taken,
          cost: share * fee,
          attempts: share,
        });
        seconds += taken;
        jobCost += share * fee;
      });
      return longest;
    };
    if (copying) scienceReady = addScience('copying', recipe.blueprintTypeID, copying.count, copying.secondsExact, copying.fee);
    if (invention && Number.isFinite(invention.attempts)) {
      const lanes: { kind: 'invention' | 'copying'; exact: number; fee: number }[] = [
        { kind: 'invention', exact: invention.inventionSecondsExact, fee: invention.jobFee },
      ];
      if (option!.t1 === 'copy') lanes.push({ kind: 'copying', exact: invention.copySecondsExact, fee: invention.copyFee });
      const longest: number[] = [];
      for (const lane of lanes) {
        const ready = lane.kind === 'copying' ? takeSpare(invention.source.t1BlueprintTypeID, invention.attempts) : 0;
        longest.push(addScience(lane.kind, invention.source.t1BlueprintTypeID, invention.attempts - ready, lane.exact, lane.fee));
      }
      // 不限槽位时：先拷贝再发明，各取最长的一个任务
      scienceReady = longest.reduce((sum, value) => sum + value, 0);
    }

    nodes.set(typeID, {
      typeID,
      scienceSeconds: scienceReady,
      demand: gross,
      method: 'build',
      requested: requestedOf(typeID),
      recipe,
      runs,
      produced: runs * recipe.outputQuantity,
      surplus: runs * recipe.outputQuantity - quantity,
      jobPlan,
      materials: jobPlan.materials,
      me,
      te,
      origin,
      blueprint,
      fromStock,
      invention,
      bpcPurchase,
      copying,
      original,
      jobCost,
      seconds,
      finishSeconds: 0,
    });
  }

  // ---- 买入的叶子 ----
  const leaves = new Map<number, number>();
  for (const [typeID, gross] of demand) {
    if (nodes.has(typeID)) continue;
    const recipe = book.get(typeID);
    const self = input.selfSources?.[typeID];
    const fromStock = stockOf(typeID, gross);
    const quantity = gross - fromStock;
    nodes.set(typeID, {
      typeID,
      demand: gross,
      method: 'buy',
      requested: requestedOf(typeID),
      recipe,
      runs: 0,
      produced: quantity,
      surplus: 0,
      materials: [],
      me: 0,
      te: 0,
      origin: 'assumed',
      fromStock,
      self,
      jobCost: 0,
      seconds: self && self.perHour > 0 ? Math.round((quantity / self.perHour) * 3600) : 0,
      finishSeconds: 0,
    });
    if (quantity > 0) leaves.set(typeID, quantity);
  }

  // ---- 关键路径：子节点先完工，再开始自己的最长任务；发明在制造之前，与下层材料并行；一张原版同时只能做一个任务 ----
  for (const node of nodes.values()) {
    if (node.method === 'buy') node.finishSeconds = node.seconds;
  }
  // 行星上的几级是同时生产的，合起来只算一段时间
  const planetarySeconds = [...nodes.values()].some(onPlanet) ? (input.planetarySeconds ?? 0) : 0;
  const starts = new Map<number, number>();
  for (const typeID of [...order].reverse()) {
    const node = nodes.get(typeID)!;
    let ready = node.scienceSeconds ?? 0;
    for (const material of node.materials) {
      const child = nodes.get(material.typeID);
      ready = Math.max(ready, onPlanet(node) && onPlanet(child) ? starts.get(material.typeID)! : (child?.finishSeconds ?? 0));
    }
    starts.set(typeID, ready);
    node.finishSeconds = ready + (onPlanet(node) ? planetarySeconds : ((node.original ? node.jobPlan?.totalSeconds : node.jobPlan?.longestSeconds) ?? 0));
  }
  let critical = 0;
  for (const target of targets) critical = Math.max(critical, nodes.get(target.typeID)?.finishSeconds ?? 0);

  return {
    targets,
    nodes,
    order,
    leaves,
    jobs,
    inventions,
    totalSeconds: [...nodes.values()].reduce((sum, node) => sum + (node.self ? 0 : node.seconds), 0),
    criticalSeconds: critical,
    planetarySeconds,
    warnings,
  };
}
