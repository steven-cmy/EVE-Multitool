/**
 * 按整份计划的时间挑每个组件买还是造：最高每小时 ISK、最少资金占用，或资金回报率最高。
 *
 * 总时间和占用都要把整份计划按时间走一遍才知道，不能像成本那样逐个物品算，所以一个一个换着试：
 * 从几个现成的方案里最好的一个开始，每次只换一个组件，变好就留下，直到换哪个都不再变好。
 * 这样得到的不保证是所有组合里最好的，但一定不比起点差。
 */
import type { Objective } from './types';

export const TIMED_OBJECTIVES = ['maxIskPerHour', 'minCapital', 'maxReturn'] as const satisfies readonly Objective[];
export type TimedObjective = (typeof TIMED_OBJECTIVES)[number];
/** 没有售价就比不了的目标 */
export const needsSalePrice = (objective: Objective): boolean => objective === 'maxIskPerHour' || objective === 'maxReturn';
export const isTimedObjective = (objective: Objective): objective is TimedObjective => (TIMED_OBJECTIVES as readonly Objective[]).includes(objective);

export interface CapitalGoal {
  objective: TimedObjective;
  /** 利润不能低于多少（最少资金占用） */
  minProfit?: number;
  /** 最高占用不能超过多少（资金回报率最高） */
  budget?: number;
}

/** 一种方案按时间走一遍的结果；算不出来的是 NaN */
export interface CapitalScore {
  peak: number;
  profit: number;
  /** 平均每天的回报率 */
  perDay: number;
  /** 利润 ÷ 从开工到成品备齐的小时数，不管同时占多少槽位 */
  perHour: number;
}

/** 利润 ÷ 总时间，每小时多少 ISK；没有时间就算不出来 */
export const iskPerHour = (profit: number, seconds: number | undefined): number | undefined => (seconds !== undefined && seconds > 0 && Number.isFinite(profit) ? (profit / seconds) * 3600 : undefined);

/** 离条件还差多少，0 就是符合；算不出来的当作差得最远。亏本时拖得越久平均下来亏得越少，每小时 ISK 和回报率都没有意义，所以要先赚钱 */
export function shortfall(score: CapitalScore, goal: CapitalGoal): number {
  const loss = score.profit > 0 ? 0 : 1 - score.profit;
  const miss = goal.objective === 'minCapital' ? (goal.minProfit === undefined ? 0 : goal.minProfit - score.profit) : loss + (goal.objective !== 'maxReturn' || goal.budget === undefined ? 0 : Math.max(0, score.peak - goal.budget));
  return Number.isNaN(miss) ? Number.POSITIVE_INFINITY : Math.max(0, miss);
}

const CENT = 0.01;
/** a 比 b 好：先看符不符合条件，再看目标，一样时占用少的看利润，每小时 ISK 一样的看利润，回报率一样的看占用 */
export function betterFor(goal: CapitalGoal, a: CapitalScore | undefined, b: CapitalScore | undefined): boolean {
  const value = (score: CapitalScore | undefined) => (score === undefined ? Number.NaN : goal.objective === 'minCapital' ? -score.peak : goal.objective === 'maxIskPerHour' ? score.perHour : score.perDay);
  if (Number.isNaN(value(a))) return false;
  if (Number.isNaN(value(b))) return true;
  const [missA, missB] = [shortfall(a!, goal), shortfall(b!, goal)];
  if (Math.max(missA, missB) > CENT && missA !== missB) return missA < missB;
  if (goal.objective === 'minCapital') return Math.abs(a!.peak - b!.peak) > CENT ? a!.peak < b!.peak : a!.profit > b!.profit + CENT;
  if (goal.objective === 'maxIskPerHour') return Math.abs(a!.perHour - b!.perHour) > CENT ? a!.perHour > b!.perHour : a!.profit > b!.profit + CENT;
  return Math.abs(a!.perDay - b!.perDay) > 1e-9 ? a!.perDay > b!.perDay : a!.peak < b!.peak - CENT;
}

export interface Trial<T> {
  score?: CapitalScore;
  /** 这个方案里能选买还是造的组件；没展开到的换了也没用 */
  open: ReadonlySet<number>;
  /** 调用方自己要留的 */
  value: T;
}

export interface SearchInput<T> {
  goal: CapitalGoal;
  /** 全部能选的组件，越靠近成品越靠前 */
  items: readonly number[];
  /** 从哪些方案开始：自己造的组件。第一个是现在的方案，别的不比它好就留着它 */
  seeds: readonly ReadonlySet<number>[];
  evaluate: (build: ReadonlySet<number>) => Trial<T>;
  /** 最省钱的方案里自己造的：某个组件改成自己造、多出下一层时，也试试下一层照它选 */
  hint?: ReadonlySet<number>;
  /** 最多试多少种 */
  limit?: number;
}

export interface SearchResult<T> {
  build: ReadonlySet<number>;
  trial: Trial<T>;
  tried: number;
  /** 试到上限停下的，再试可能还有更好的 */
  stopped: boolean;
}

/** 每试一种交出一次，方便分段算，不卡住页面 */
export function* searchCapital<T>(input: SearchInput<T>): Generator<number, SearchResult<T> | undefined> {
  const { goal, items, evaluate, limit = 400 } = input;
  const seen = new Set<string>();
  let best: { build: ReadonlySet<number>; trial: Trial<T> } | undefined;
  let tried = 0;
  const attempt = (build: ReadonlySet<number>): boolean => {
    const key = [...build].sort((a, b) => a - b).join();
    if (seen.has(key)) return false;
    seen.add(key);
    tried += 1;
    const trial = evaluate(build);
    if (best && !betterFor(goal, trial.score, best.trial.score)) return false;
    best = { build, trial };
    return true;
  };
  for (const seed of input.seeds) {
    attempt(seed);
    yield tried;
  }
  let improved = !!best;
  while (improved && tried < limit) {
    improved = false;
    for (const typeID of items) {
      if (tried >= limit) break;
      if (!best!.trial.open.has(typeID)) continue;
      const next = new Set(best!.build);
      const { open } = best!.trial;
      const adding = !next.delete(typeID);
      if (adding) next.add(typeID);
      improved = attempt(next) || improved;
      yield tried;
      if (adding && input.hint) {
        improved = attempt(new Set([...next, ...[...input.hint].filter((id) => !open.has(id))])) || improved;
        yield tried;
      }
    }
    // 没展开到的选择不影响结果，但会带着下一层一起变；去掉以后再找一遍，采用后重新找才不会又有变化
    const used = new Set([...best!.build].filter((id) => best!.trial.open.has(id)));
    if (!improved && used.size < best!.build.size) {
      best = { ...best!, build: used };
      improved = true;
    }
  }
  return best && { ...best, tried, stopped: improved && tried >= limit };
}
