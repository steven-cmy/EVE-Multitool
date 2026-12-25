/**
 * 执行中的计划剩下什么、花了多少：每种东西的单价 = 得到它一共花的钱 ÷ 得到的数量，
 * 自己造的把用掉的材料也算进去。路上丢掉的不另算，补买的钱会算进来。
 */
import { ANYWHERE, gotOf, ledgerOf, partial, progressOf, projectTimes, weightOf, type Flow, type PlanRun, type RunStep } from './run';
import type { PileItem } from './stockpile';

const paidOf = (step: RunStep) => step.paid ?? step.cost ?? Number.NaN;

/** 每种东西在某个地点的单价，运费只算到运去的那个地点；只看已经开始的步骤 */
function unitCosts(run: PlanRun): (typeID: number, place: number) => number {
  const makers = new Map<number, RunStep[]>();
  /** 地点:物品 → 运过去花的运费，和那里一共到过多少 */
  const carried = new Map<string, number>();
  const arrived = new Map<string, number>();
  const add = (into: Map<string, number>, flow: Flow, value: number) => {
    const key = `${flow.place}:${flow.typeID}`;
    into.set(key, (into.get(key) ?? 0) + value);
  };
  for (const flow of run.opening) add(arrived, flow, flow.quantity);
  for (const step of run.steps) {
    if (step.status === 'todo' || step.kind === 'sell' || step.asset) continue;
    for (const flow of step.gives) add(arrived, flow, gotOf(step, flow.typeID));
    if (step.kind !== 'haul') {
      for (const flow of step.gives) makers.set(flow.typeID, [...(makers.get(flow.typeID) ?? []), step]);
      continue;
    }
    // 运费按计划里各自分摊的比例算
    const planned = step.gives.reduce((sum, flow) => sum + (flow.cost ?? 0), 0);
    const paid = paidOf(step);
    for (const flow of step.gives) add(carried, flow, paid === 0 ? 0 : paid * (planned > 0 ? (flow.cost ?? 0) / planned : 1 / step.gives.length));
  }
  const freightOf = (typeID: number, place: number) => {
    const quantity = arrived.get(`${place}:${typeID}`) ?? 0;
    return quantity > 0 ? (carried.get(`${place}:${typeID}`) ?? 0) / quantity : 0;
  };
  const known = new Map<number, number>();
  const baseOf = (typeID: number): number => {
    if (known.has(typeID)) return known.get(typeID)!;
    known.set(typeID, 0);
    let quantity = 0;
    let cost = 0;
    for (const flow of run.opening) {
      if (flow.typeID !== typeID) continue;
      quantity += flow.quantity;
      cost += flow.pile ? (flow.cost ?? Number.NaN) : 0;
    }
    for (const step of makers.get(typeID) ?? []) {
      quantity += gotOf(step, typeID);
      const weights = step.gives.map((flow) => ({ typeID: flow.typeID, weight: weightOf(step, flow, gotOf(step, flow.typeID)) }));
      const all = weights.reduce((sum, entry) => sum + entry.weight, 0);
      const mine = weights.reduce((sum, entry) => sum + (entry.typeID === typeID ? entry.weight : 0), 0);
      const used = step.takes.reduce((sum, flow) => sum + flow.quantity * (baseOf(flow.typeID) + freightOf(flow.typeID, flow.place)), 0);
      cost += (paidOf(step) + used) * (all > 0 ? mine / all : 1 / step.gives.length);
    }
    known.set(typeID, quantity > 0 ? cost / quantity : 0);
    return known.get(typeID)!;
  };
  return (typeID, place) => baseOf(typeID) + freightOf(typeID, place);
}

/** 现在剩下的东西。蓝图拷贝不算：流程数和材料效率各不相同，不能当材料囤 */
export function leftoversOf(run: PlanRun): PileItem[] {
  const blueprints = new Set(run.steps.flatMap((step) => (step.job ? [step.job.blueprintTypeID] : [])));
  const unitOf = unitCosts(run);
  const items: PileItem[] = [];
  for (const [place, here] of ledgerOf(run).held) {
    for (const [typeID, amount] of here) {
      const quantity = Math.floor(amount + 1e-6);
      if (quantity < 1 || blueprints.has(typeID)) continue;
      const cost = unitOf(typeID, place) * quantity;
      items.push({ place: place === ANYWHERE ? run.sites.engineering : place, typeID, quantity, cost: Number.isFinite(cost) ? cost : undefined });
    }
  }
  return items;
}

/** 剩下的步骤都按计划做完时，会剩多少钱的东西 */
export function surplusCostOf(run: PlanRun): number {
  const steps = run.steps.map((step): RunStep => {
    if (step.status === 'done') return step;
    const rest = step.cost === undefined ? Number.NaN : step.cost * (1 - progressOf(step));
    return { ...step, status: 'done', got: undefined, paid: step.status === 'doing' && partial(step) && step.paid !== undefined ? step.paid + rest : step.paid };
  });
  return leftoversOf({ ...run, steps }).reduce((sum, item) => sum + (item.cost ?? Number.NaN), 0);
}

/** 不做了：从囤货里拿的、还没用掉的放回去 */
export function unusedPile(run: PlanRun): PileItem[] {
  const held = new Map<number, number>();
  for (const here of ledgerOf(run).held.values()) for (const [typeID, quantity] of here) held.set(typeID, (held.get(typeID) ?? 0) + quantity);
  return run.opening.flatMap((flow: Flow) => {
    if (!flow.pile) return [];
    const quantity = Math.min(flow.quantity, held.get(flow.typeID) ?? 0);
    held.set(flow.typeID, (held.get(flow.typeID) ?? 0) - quantity);
    return quantity >= 1 ? [{ place: flow.place, typeID: flow.typeID, quantity, cost: flow.cost === undefined ? undefined : (flow.cost * quantity) / flow.quantity }] : [];
  });
}

export interface RunTotals {
  /** 全部做完的时间 */
  finish: number;
  /** 已经付出的，和按计划还要付的 */
  spent: number;
  cost: number;
  earned: number;
  income: number;
  /** 会剩下的东西占的花费，不算进成本和利润 */
  surplus: number;
  /** 买原版图纸付的钱，不算进成本和利润 */
  assets: number;
  profit: number;
}

export function runTotals(run: PlanRun, now: number): RunTotals {
  const totals = { finish: run.finishedAt ?? 0, spent: 0, cost: 0, earned: 0, income: 0, surplus: surplusCostOf(run), assets: 0 };
  // 从囤货里拿的，花的是当初入库的钱
  for (const flow of run.opening) if (flow.pile) totals.cost += flow.cost ?? Number.NaN;
  totals.spent = totals.cost;
  if (!run.finishedAt) for (const time of projectTimes(run, now).values()) totals.finish = Math.max(totals.finish, time.end);
  for (const step of run.steps) {
    if (step.asset) {
      totals.assets += step.paid ?? step.cost ?? Number.NaN;
      continue;
    }
    const share = progressOf(step);
    const cost = step.cost ?? Number.NaN;
    const begun = step.status !== 'todo';
    const settled = step.status === 'done' || (begun && !partial(step));
    const paid = step.paid ?? (!begun || (partial(step) && share === 0) ? 0 : partial(step) ? cost * share : cost);
    // 出售没有花费，收入已经扣过税费
    if (step.kind !== 'sell') {
      totals.spent += paid;
      totals.cost += paid + (settled ? 0 : cost * (1 - share));
      totals.earned += step.earned ?? 0;
      totals.income += step.earned ?? 0;
      continue;
    }
    const income = step.income ?? Number.NaN;
    const earned = step.earned ?? (share === 0 ? 0 : income * share);
    totals.earned += earned;
    totals.income += earned + (step.status === 'done' ? 0 : income * (1 - share));
  }
  totals.cost -= totals.surplus;
  return { ...totals, profit: totals.income - totals.cost };
}
