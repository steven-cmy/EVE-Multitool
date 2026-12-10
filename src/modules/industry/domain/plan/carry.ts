/**
 * 剩余产物与批次结转（纯函数）。
 *  - 一份计划里同一个中间品被多处用到时，需求先合并再取整（resolve.ts），多出来的部分是 `surplus`（任务按流程整批产出）；
 *  - 同一份目标做多轮（批次）时，上一轮多出来的中间品可以「计入下一轮」：下一轮把它当库存先抵扣，少造 / 少买；
 *    不结转 = 每一轮都当没有这些剩余（只有你自己的库存会被逐轮用掉）。
 * 目标产物本身的多余不结转（计划页里目标不抵扣库存）。
 */
import { mergeStock, type Stock } from './library';
import { resolvePlan, type PlanNode, type ResolveInput, type ResolvedPlan } from './resolve';

export interface SurplusLine {
  typeID: number;
  quantity: number;
}

/** 计划里每个要造的中间品多产出的数量（目标本身另算，不含） */
export function surplusOf(plan: ResolvedPlan): SurplusLine[] {
  const targets = new Set(plan.targets.map((target) => target.typeID));
  const lines: SurplusLine[] = [];
  for (const node of plan.nodes.values()) {
    if (node.method === 'build' && node.surplus > 0 && !targets.has(node.typeID)) {
      lines.push({ typeID: node.typeID, quantity: node.surplus });
    }
  }
  return lines.sort((a, b) => a.typeID - b.typeID);
}

export interface RoundResult {
  round: number;
  plan: ResolvedPlan;
  /** 这一轮从上一轮结转的剩余里抵扣的数量（不含用户自己的库存） */
  carried: Stock;
  /** 这一轮结束后可结转到下一轮的剩余 */
  leftover: Stock;
}

export interface RoundsTotals {
  /** 买入叶子总量 */
  leaves: Map<number, number>;
  jobs: number;
  jobCost: number;
  seconds: number;
}

export interface RoundsResult {
  rounds: RoundResult[];
  totals: RoundsTotals;
}

const nodeLeftover = (node: PlanNode, targets: ReadonlySet<number>) =>
  node.method === 'build' && node.surplus > 0 && !targets.has(node.typeID) ? node.surplus : 0;

/**
 * 连续做 `count` 轮。库存（用户自己的）逐轮被用掉；carry 为真时，每轮多出来的中间品并入下一轮的库存。
 */
export function projectRounds(base: ResolveInput, count: number, carry: boolean): RoundsResult {
  const rounds: RoundResult[] = [];
  const totals: RoundsTotals = { leaves: new Map(), jobs: 0, jobCost: 0, seconds: 0 };
  let own: Stock = { ...(base.stock ?? {}) };
  let carried: Stock = {};
  const hasStock = base.stock !== undefined;
  const targets = new Set(base.targets.map((target) => target.typeID));

  for (let round = 1; round <= Math.max(1, Math.floor(count)); round++) {
    const stock = carry ? mergeStock(own, carried) : own;
    const plan = resolvePlan({ ...base, stock: hasStock || carry ? stock : undefined });
    // 逐个节点：先用结转的，再用自己的库存（自己的库存是留给后面轮次的，所以优先消耗结转）
    const usedCarry: Stock = {};
    const nextOwn: Stock = { ...own };
    for (const node of plan.nodes.values()) {
      if (node.fromStock <= 0) continue;
      const fromCarry = Math.min(node.fromStock, carry ? (carried[node.typeID] ?? 0) : 0);
      if (fromCarry > 0) usedCarry[node.typeID] = fromCarry;
      const fromOwn = node.fromStock - fromCarry;
      if (fromOwn > 0) nextOwn[node.typeID] = Math.max(0, (nextOwn[node.typeID] ?? 0) - fromOwn);
    }
    const leftover: Stock = {};
    for (const [key, quantity] of Object.entries(carried)) {
      const left = quantity - (usedCarry[Number(key)] ?? 0);
      if (carry && left > 0) leftover[Number(key)] = left;
    }
    for (const node of plan.nodes.values()) {
      const extra = nodeLeftover(node, targets);
      if (extra > 0) leftover[node.typeID] = (leftover[node.typeID] ?? 0) + extra;
    }
    rounds.push({ round, plan, carried: usedCarry, leftover: carry ? leftover : {} });
    own = nextOwn;
    carried = carry ? leftover : {};

    for (const [typeID, quantity] of plan.leaves) totals.leaves.set(typeID, (totals.leaves.get(typeID) ?? 0) + quantity);
    totals.jobs += plan.jobs.length;
    totals.jobCost += plan.jobs.reduce((sum, job) => sum + job.cost, 0);
    totals.seconds += plan.totalSeconds;
  }
  return { rounds, totals };
}
