/**
 * 执行中的计划：一串步骤（采购、运输、任务、出售），每一步记着计划值和实际值。
 *
 *  - 每一步写明从哪里拿走什么、在哪里得到什么；手上有多少货、哪些步骤现在能做，都从这里推出来，不另外存；
 *  - 开始了就扣掉材料，做完了才得到东西；做到一半的采购和出售只算已经到手的部分；
 *  - 出状况只改这一步的实际值。剩下的怎么办由重排决定（runSteps.ts），已经开始的步骤不动。
 */
import { FREIGHT_MODES, LEG_KEY, type FreightMode, type FreightSites } from './freight';
import type { JobKind } from './types';

export const STEP_KINDS = ['buy', 'haul', 'refine', 'planet', 'job', 'sell'] as const;
export type StepKind = (typeof STEP_KINDS)[number];
export type StepStatus = 'todo' | 'doing' | 'done';
export const STEP_ISSUES = ['lost', 'late', 'short', 'failed'] as const;
export type StepIssue = (typeof STEP_ISSUES)[number];

/** 哪里都能用：开始执行时就有的库存、自己准备的原料 */
export const ANYWHERE = 0;

export interface Flow {
  /** 物品；发明和拷贝得到的蓝图用蓝图的 typeID */
  typeID: number;
  quantity: number;
  /** 星系，ANYWHERE = 不限 */
  place: number;
  /** 运输时这种货分摊的运费；精炼和行星上产出的占多少价值，成本按它分；从囤货里拿的，当初花了多少 */
  cost?: number;
  /** 开始执行时从囤货里拿的 */
  pile?: boolean;
}

export interface RunStep {
  id: string;
  kind: StepKind;
  status: StepStatus;
  takes: Flow[];
  gives: Flow[];
  /** 计划的花费和收入；缺价格时没有 */
  cost?: number;
  income?: number;
  /** 计划的起止，毫秒时间戳 */
  start: number;
  end: number;
  job?: { kind: JobKind; typeID: number; blueprintTypeID: number; runs: number; memberId?: string; original?: boolean };
  leg?: { key: string; from: number; to: number; mode: FreightMode; collateral?: number };
  /** 自己准备的原料，不用买 */
  self?: boolean;
  /** 买的是原版图纸：能一直用，不算成本，也不会用掉 */
  asset?: boolean;

  // ---- 实际 ----
  startedAt?: number;
  /** 进行中的预计什么时候好 */
  dueAt?: number;
  doneAt?: number;
  /** 实际得到（出售是实际卖出）的数量；没写就和计划一样 */
  got?: Record<number, number>;
  paid?: number;
  earned?: number;
  issue?: StepIssue;
  /** 这个问题已经重排过，或者用户说不用管 */
  settled?: boolean;
  /** 对上的游戏里的工业任务 */
  jobIds?: number[];
}

export interface RunBaseline {
  finish: number;
  /** 缺价格时没有 */
  cost?: number;
  income?: number;
  steps: RunStep[];
}

export interface PlanRun {
  startedAt: number;
  finishedAt?: number;
  sites: FreightSites;
  /** 两地之间没选运法：东西当作直接就能用 */
  links: [number, number][];
  steps: RunStep[];
  /** 开始时手上就有的 */
  opening: Flow[];
  /** 开始执行时的整份计划，之后不改 */
  baseline: RunBaseline;
  /** 剩下的东西已经放进囤货 */
  stored?: { at: number; place: number };
  /** 重排过几次 */
  revision: number;
  /** 用户说过和这份计划无关的游戏任务，不再自动对上 */
  ignoredJobs?: number[];
  /** 上一次重排之前的样子；之后又更新过进度就撤不回去了 */
  previous?: Pick<PlanRun, 'steps' | 'sites' | 'links'>;
}

const EPSILON = 1e-6;
const enough = (have: number, need: number) => have >= need - Math.max(EPSILON, need * 1e-9);
/** 这一步要交出来的东西：出售看卖掉的，其余看得到的 */
export const outputOf = (step: RunStep): Flow[] => (step.kind === 'sell' ? step.takes : step.gives);
export const gotOf = (step: RunStep, typeID: number): number => {
  if (step.got) return step.got[typeID] ?? 0;
  return step.status === 'done' ? outputOf(step).reduce((sum, flow) => sum + (flow.typeID === typeID ? flow.quantity : 0), 0) : 0;
};
/** 一步得到好几种东西时，花的钱按什么分：精炼和行星生产按价值，别的按数量 */
export const weightOf = (step: RunStep, flow: Flow, quantity: number): number =>
  (step.kind === 'refine' || step.kind === 'planet') && flow.cost !== undefined && flow.quantity > 0 ? (flow.cost * quantity) / flow.quantity : quantity;
/** 可以分几次做的：买和卖 */
export const partial = (step: RunStep) => step.kind === 'buy' || step.kind === 'sell';
export const isOpen = (step: RunStep) => step.status !== 'done';
/** 做了一部分，0 到 1 */
export function progressOf(step: RunStep): number {
  if (step.status === 'done') return 1;
  if (!partial(step)) return 0;
  const flows = outputOf(step);
  const total = flows.reduce((sum, flow) => sum + flow.quantity, 0);
  return total > 0 ? Math.min(1, flows.reduce((sum, flow) => sum + gotOf(step, flow.typeID), 0) / total) : 0;
}

// ---------------------------------------------------------------------------
// 手上的货
// ---------------------------------------------------------------------------

export type Holdings = Map<number, Map<number, number>>;

export interface Ledger {
  /** 现在就在手上：地点 → 物品 → 数量 */
  held: Holdings;
  /** 已经开始、还没到手的 */
  coming: (Flow & { at: number })[];
  /** 已经卖掉的 */
  sold: Map<number, number>;
}

/** 一个地点能用到哪些地方的货：本地、没有运输环节的来处、不限地点的 */
export const sourcesOf = (run: Pick<PlanRun, 'links'>, place: number): number[] => [
  ...new Set([place, ...run.links.filter(([, to]) => to === place).map(([from]) => from), ANYWHERE]),
];
const amountAt = (held: Holdings, places: readonly number[], typeID: number) =>
  places.reduce((sum, place) => sum + (held.get(place)?.get(typeID) ?? 0), 0);
const put = (held: Holdings, { typeID, quantity, place }: Flow) => {
  if (!(quantity > 0)) return;
  const here = held.get(place) ?? new Map<number, number>();
  here.set(typeID, (here.get(typeID) ?? 0) + quantity);
  held.set(place, here);
};

export function ledgerOf(run: PlanRun): Ledger {
  const held: Holdings = new Map();
  const coming: Ledger['coming'] = [];
  const sold = new Map<number, number>();
  for (const flow of run.opening) put(held, flow);
  for (const step of run.steps) {
    // 原版不会用掉，也不当材料，不记在货里
    if (step.status === 'todo' || step.kind === 'sell' || step.asset) continue;
    if (step.status === 'doing' && !partial(step)) {
      for (const flow of step.gives) coming.push({ ...flow, at: step.dueAt ?? step.end });
    } else for (const flow of step.gives) put(held, { ...flow, quantity: gotOf(step, flow.typeID) });
  }
  const take = ({ typeID, quantity, place }: Flow) => {
    let left = quantity;
    // 先扣本地的；没记到货就开工的，从别处或路上的扣，免得同一批货算两次
    for (const from of new Set([...sourcesOf(run, place), ...held.keys()])) {
      const have = held.get(from)?.get(typeID) ?? 0;
      const used = Math.min(have, left);
      if (used > 0) held.get(from)!.set(typeID, have - used);
      left -= used;
    }
    for (const flow of coming) {
      if (flow.typeID !== typeID || left <= 0) continue;
      const used = Math.min(flow.quantity, left);
      flow.quantity -= used;
      left -= used;
    }
  };
  for (const step of run.steps) {
    if (step.kind === 'sell') {
      for (const flow of step.takes) {
        const quantity = gotOf(step, flow.typeID);
        if (quantity > 0) sold.set(flow.typeID, (sold.get(flow.typeID) ?? 0) + quantity);
        take({ ...flow, quantity });
      }
    } else if (step.status !== 'todo') step.takes.forEach(take);
  }
  return { held, coming: coming.filter((flow) => flow.quantity > EPSILON), sold };
}

/** 每种东西一共有多少：手上的加上快到手的 */
export function usable(ledger: Ledger): Map<number, number> {
  const total = new Map<number, number>();
  const add = (typeID: number, quantity: number) => total.set(typeID, (total.get(typeID) ?? 0) + quantity);
  for (const here of ledger.held.values()) for (const [typeID, quantity] of here) if (quantity > EPSILON) add(typeID, quantity);
  for (const flow of ledger.coming) add(flow.typeID, flow.quantity);
  return total;
}

// ---------------------------------------------------------------------------
// 现在能做什么
// ---------------------------------------------------------------------------

export interface StepState {
  /** 材料都在手上 */
  ready: boolean;
  /** 在等哪些步骤 */
  waiting: string[];
  /** 没有任何步骤会送来的东西，要重排才有着落 */
  missing: Flow[];
}

/** 某种东西在某几个地点：谁还会送来，谁还要用 */
interface Traffic {
  /** 还会送来的，按送到的先后 */
  suppliers: { step: RunStep; quantity: number }[];
  /** 还会送来多少 */
  coming: number;
  /** 还没拿走材料的步骤，按开工先后；total 是到这一步为止一共要多少 */
  takers: { start: number; rank: number; total: number }[];
}

/** 一次算很多步时共用：按物品分好的步骤。计划一变就要重新建 */
export interface StepIndex {
  rank: ReadonlyMap<string, number>;
  sources: (place: number) => number[];
  traffic: (typeID: number, place: number) => Traffic;
}

export function indexSteps(run: PlanRun): StepIndex {
  const rank = new Map(run.steps.map((step, index) => [step.id, index]));
  const places = new Map<number, number[]>();
  const sources = (place: number) => places.get(place) ?? places.set(place, sourcesOf(run, place)).get(place)!;
  const gives = new Map<number, { step: RunStep; flow: Flow }[]>();
  const takes = new Map<number, { step: RunStep; flow: Flow }[]>();
  const add = (map: typeof gives, step: RunStep, flow: Flow) => (map.get(flow.typeID) ?? map.set(flow.typeID, []).get(flow.typeID)!).push({ step, flow });
  for (const step of run.steps) {
    if (!isOpen(step)) continue;
    for (const flow of step.gives) add(gives, step, flow);
    if (step.status !== 'doing' || partial(step)) for (const flow of step.takes) add(takes, step, flow);
  }
  const known = new Map<string, Traffic>();
  const build = (typeID: number, place: number): Traffic => {
    const from = sources(place);
    const bySupplier = new Map<RunStep, number>();
    for (const { step, flow } of gives.get(typeID) ?? []) {
      if (from.includes(flow.place)) bySupplier.set(step, (bySupplier.get(step) ?? 0) + flow.quantity - gotOf(step, typeID));
    }
    const suppliers = [...bySupplier]
      .flatMap(([step, quantity]) => (quantity > 0 ? [{ step, quantity }] : []))
      .sort((a, b) => a.step.end - b.step.end || rank.get(a.step.id)! - rank.get(b.step.id)!);
    let total = 0;
    const takers = (takes.get(typeID) ?? [])
      .filter(({ flow }) => sources(flow.place).some((entry) => entry !== ANYWHERE && from.includes(entry)))
      .sort((a, b) => a.step.start - b.step.start || rank.get(a.step.id)! - rank.get(b.step.id)!)
      .map(({ step, flow }) => ({ start: step.start, rank: rank.get(step.id)!, total: (total += flow.quantity - (partial(step) ? gotOf(step, typeID) : 0)) }));
    return { suppliers, coming: suppliers.reduce((sum, entry) => sum + entry.quantity, 0), takers };
  };
  return {
    rank,
    sources,
    traffic: (typeID, place) => {
      const key = `${typeID}@${place}`;
      return known.get(key) ?? known.set(key, build(typeID, place)).get(key)!;
    },
  };
}

/** 比这一步先开工的一共要用多少 */
function takenBefore({ takers }: Traffic, start: number, rank: number): number {
  let [low, high] = [0, takers.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    const entry = takers[middle]!;
    if (entry.start < start || (entry.start === start && entry.rank < rank)) low = middle + 1;
    else high = middle;
  }
  return low > 0 ? takers[low - 1]!.total : 0;
}

export function stepState(run: PlanRun, step: RunStep, ledger = ledgerOf(run), index = indexSteps(run)): StepState {
  const waiting = new Set<string>();
  const missing: Flow[] = [];
  let ready = true;
  if (step.job?.original) {
    for (const other of run.steps) if (other.asset && isOpen(other) && other.gives.some((flow) => flow.typeID === step.job!.blueprintTypeID)) waiting.add(other.id);
    ready = !waiting.size;
  }
  for (const flow of step.takes) {
    const need = flow.quantity - (partial(step) ? gotOf(step, flow.typeID) : 0);
    const have = amountAt(ledger.held, index.sources(flow.place), flow.typeID);
    if (enough(have, need)) continue;
    ready = false;
    const traffic = index.traffic(flow.typeID, flow.place);
    // 分几次送来的，先到的给先开工的用；轮到这一步时够了就不等后面几次
    const until = need + takenBefore(traffic, step.start, index.rank.get(step.id) ?? 0);
    let expected = have;
    let own = 0;
    for (const { step: other, quantity } of traffic.suppliers) {
      if (other.id === step.id) {
        own = quantity;
        continue;
      }
      if (enough(expected, until)) break;
      waiting.add(other.id);
      expected += quantity;
    }
    if (enough(expected, need)) continue;
    // 上面没提前停下，就是全部送来的都算进去了
    missing.push({ ...flow, quantity: need - (have + traffic.coming - own) });
  }
  return { ready, waiting: [...waiting], missing };
}

/** 手上的和还会送来的，按开工先后分给各步，分不到的就是缺的。几步合用一种东西时，单看每一步都够，合起来可能不够 */
export function shortages(run: PlanRun, ledger = ledgerOf(run)): Map<string, Flow[]> {
  const pool: Holdings = new Map();
  for (const [place, here] of ledger.held) for (const [typeID, quantity] of here) put(pool, { typeID, quantity, place });
  for (const flow of ledger.coming) put(pool, flow);
  const open = run.steps.filter((step) => step.status === 'todo' || (step.status === 'doing' && partial(step)));
  for (const step of open) for (const flow of step.gives) put(pool, { ...flow, quantity: flow.quantity - gotOf(step, flow.typeID) });
  const short = new Map<string, Flow[]>();
  const places = new Map<number, number[]>();
  const sources = (place: number) => places.get(place) ?? places.set(place, sourcesOf(run, place)).get(place)!;
  for (const step of [...open].sort((a, b) => a.start - b.start || a.end - b.end)) {
    for (const flow of step.takes) {
      const need = flow.quantity - (partial(step) ? gotOf(step, flow.typeID) : 0);
      let left = need;
      for (const place of sources(flow.place)) {
        const have = pool.get(place)?.get(flow.typeID) ?? 0;
        const used = Math.min(have, left);
        if (used > 0) pool.get(place)!.set(flow.typeID, have - used);
        left -= used;
      }
      if (!enough(need - left, need)) short.set(step.id, [...(short.get(step.id) ?? []), { ...flow, quantity: left }]);
    }
  }
  return short;
}

export interface RunBoard {
  doing: RunStep[];
  ready: RunStep[];
  /** 还不能做的，和它们在等什么 */
  blocked: { step: RunStep; state: StepState }[];
  done: RunStep[];
}

export function boardOf(run: PlanRun): RunBoard {
  const ledger = ledgerOf(run);
  const short = shortages(run, ledger);
  const index = indexSteps(run);
  const board: RunBoard = { doing: [], ready: [], blocked: [], done: [] };
  for (const step of run.steps) {
    if (step.status === 'done') board.done.push(step);
    else if (step.status === 'doing' && !partial(step)) board.doing.push(step);
    else {
      const state = stepState(run, step, ledger, index);
      if (state.ready) board.ready.push(step);
      else board.blocked.push({ step, state: { ...state, missing: short.get(step.id) ?? [] } });
    }
  }
  const byStart = (a: RunStep, b: RunStep) => a.start - b.start || a.end - b.end;
  board.doing.sort((a, b) => (a.dueAt ?? a.end) - (b.dueAt ?? b.end));
  board.ready.sort(byStart);
  board.blocked.sort((a, b) => byStart(a.step, b.step));
  board.done.sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));
  return board;
}

/** 做这一步之前还没完成的全部步骤，先后顺序排好 */
export function openBefore(run: PlanRun, id: string): RunStep[] {
  const ledger = ledgerOf(run);
  const index = indexSteps(run);
  const byId = new Map(run.steps.map((step) => [step.id, step]));
  const seen = new Set([id]);
  const result: RunStep[] = [];
  const visit = (step: RunStep) => {
    if (step.status === 'doing' && !partial(step)) return;
    for (const other of stepState(run, step, ledger, index).waiting) {
      if (seen.has(other)) continue;
      seen.add(other);
      visit(byId.get(other)!);
      result.push(byId.get(other)!);
    }
  };
  const step = byId.get(id);
  if (step) visit(step);
  return result;
}

/** 任务要等槽位，采购和运材料可能分几批：都不早于计划 */
const onSchedule = (step: RunStep) => !!step.job || (step.kind === 'buy' && !step.self) || !!step.leg?.key.startsWith('in:');
/** 按现在的进度往后推每一步的起止；不按计划时间的，前面好了就能开始 */
export function projectTimes(run: PlanRun, now: number): Map<string, { start: number; end: number }> {
  const times = new Map<string, { start: number; end: number }>();
  const byId = new Map(run.steps.map((step) => [step.id, step]));
  const ledger = ledgerOf(run);
  const index = indexSteps(run);
  const visit = (step: RunStep): { start: number; end: number } => {
    const known = times.get(step.id);
    if (known) return known;
    if (step.status === 'done') {
      const at = step.doneAt ?? step.end;
      times.set(step.id, { start: step.startedAt ?? at, end: at });
    } else if (step.status === 'doing' && !partial(step)) {
      times.set(step.id, { start: step.startedAt ?? now, end: Math.max(now, step.dueAt ?? step.end) });
    } else {
      times.set(step.id, { start: now, end: now });
      let start = onSchedule(step) ? Math.max(now, step.start) : now;
      for (const id of stepState(run, step, ledger, index).waiting) start = Math.max(start, visit(byId.get(id)!).end);
      times.set(step.id, { start, end: start + (step.end - step.start) });
    }
    return times.get(step.id)!;
  };
  run.steps.forEach(visit);
  return times;
}

// ---------------------------------------------------------------------------
// 更新进度
// ---------------------------------------------------------------------------

const change = (run: PlanRun, id: string, patch: (step: RunStep) => RunStep): PlanRun => ({
  ...run,
  previous: undefined,
  steps: run.steps.map((step) => (step.id === id ? patch(step) : step)),
});
/** 重新来过：去掉全部实际值 */
const cleared = ({ id, kind, takes, gives, cost, income, start, end, job, leg, self }: RunStep): RunStep => ({
  id,
  kind,
  status: 'todo',
  takes,
  gives,
  cost,
  income,
  start,
  end,
  job,
  leg,
  self,
});

export function startStep(run: PlanRun, id: string, now: number, patch: Pick<RunStep, 'dueAt' | 'paid' | 'jobIds'> = {}): PlanRun {
  return change(run, id, (step) => ({ ...step, status: 'doing', startedAt: step.startedAt ?? now, dueAt: now + (step.end - step.start), ...patch }));
}

export interface StepActual {
  got?: Record<number, number>;
  paid?: number;
  earned?: number;
  issue?: StepIssue;
}

/** 做完了。得到的比计划少就记成有问题；多了没关系 */
export function finishStep(run: PlanRun, id: string, now: number, actual: StepActual = {}): PlanRun {
  return change(run, id, (step) => {
    // 之前记过一部分、这次没写数量：剩下的按计划补齐
    const rest = 1 - progressOf(step);
    const fill = (done: number | undefined, planned: number | undefined) => (done === undefined || planned === undefined ? undefined : done + planned * rest);
    const base = step.got && !actual.got ? { ...step, got: undefined, paid: fill(step.paid, step.cost), earned: fill(step.earned, step.income) } : step;
    const next: RunStep = { ...base, ...actual, status: 'done', startedAt: step.startedAt ?? now, doneAt: now, settled: undefined };
    const short = outputOf(step).some((flow) => !enough(gotOf(next, flow.typeID), flow.quantity));
    next.issue = actual.issue ?? (short ? (step.job ? 'failed' : 'short') : undefined);
    return next;
  });
}

/** 买到或卖掉了一部分；够数就算做完 */
export function recordPart(run: PlanRun, id: string, now: number, actual: Omit<StepActual, 'issue'>): PlanRun {
  const step = run.steps.find((entry) => entry.id === id);
  if (!step || !partial(step)) return run;
  if (outputOf(step).every((flow) => enough(actual.got?.[flow.typeID] ?? 0, flow.quantity))) return finishStep(run, id, now, actual);
  if (!Object.values(actual.got ?? {}).some((quantity) => quantity > 0)) return resetStep(run, id);
  return change(run, id, (entry) => ({ ...entry, ...actual, status: 'doing', startedAt: entry.startedAt ?? now, doneAt: undefined, issue: undefined }));
}

export const delayStep = (run: PlanRun, id: string, dueAt: number): PlanRun =>
  change(run, id, (step) => ({ ...step, status: 'doing', dueAt, issue: 'late', settled: undefined }));
/** 回到没开始；对上过的游戏任务以后不再自动对上 */
export const resetStep = (run: PlanRun, id: string): PlanRun =>
  ignoreJobs(change(run, id, cleared), run.steps.find((step) => step.id === id)?.jobIds ?? []);
export const ignoreJobs = (run: PlanRun, ids: readonly number[]): PlanRun =>
  ids.length ? { ...run, ignoredJobs: [...new Set([...(run.ignoredJobs ?? []), ...ids])] } : run;

/** 问题还没处理的步骤 */
export const openIssues = (run: PlanRun): RunStep[] => run.steps.filter((step) => step.issue && !step.settled);
export const settle = (steps: readonly RunStep[]): RunStep[] => steps.map((step) => (step.issue && !step.settled ? { ...step, settled: true } : step));

// ---------------------------------------------------------------------------
// 存档
// ---------------------------------------------------------------------------

const JOB_KINDS: readonly JobKind[] = ['manufacturing', 'reaction', 'invention', 'copying'];
const object = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {});
const num = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
const amount = (value: unknown): number | undefined => ((num(value) ?? -1) >= 0 ? (value as number) : undefined);
const typeId = (value: unknown): number | undefined => (Number.isInteger(value) && (value as number) > 0 ? (value as number) : undefined);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const parseFlows = (raw: unknown): Flow[] =>
  list(raw).flatMap((entry) => {
    const v = object(entry);
    const typeID = typeId(v.typeID);
    const quantity = amount(v.quantity);
    return typeID && quantity !== undefined ? [{ typeID, quantity, place: amount(v.place) ?? ANYWHERE, cost: amount(v.cost), pile: v.pile === true || undefined }] : [];
  });

function parseStep(raw: unknown): RunStep[] {
  const v = object(raw);
  const kind = STEP_KINDS.find((entry) => entry === v.kind);
  const [start, end] = [num(v.start), num(v.end)];
  if (!kind || typeof v.id !== 'string' || !v.id || start === undefined || end === undefined) return [];
  const j = object(v.job);
  const jobKind = JOB_KINDS.find((entry) => entry === j.kind);
  const [product, blueprint] = [typeId(j.typeID), typeId(j.blueprintTypeID)];
  const l = object(v.leg);
  const mode = FREIGHT_MODES.find((entry) => entry === l.mode);
  const [from, to] = [typeId(l.from), typeId(l.to)];
  if (kind === 'job' && !(jobKind && product && blueprint)) return [];
  if (kind === 'haul' && !(mode && from && to && typeof l.key === 'string' && LEG_KEY.test(l.key))) return [];
  const got = v.got && typeof v.got === 'object' ? Object.entries(v.got).filter(([id, quantity]) => typeId(Number(id)) && amount(quantity) !== undefined) : undefined;
  const jobIds = list(v.jobIds).flatMap((id) => typeId(id) ?? []);
  return [
    {
      id: v.id,
      kind,
      status: v.status === 'doing' || v.status === 'done' ? v.status : 'todo',
      takes: parseFlows(v.takes),
      gives: parseFlows(v.gives),
      cost: amount(v.cost),
      income: num(v.income),
      start,
      end: Math.max(start, end),
      job:
        kind === 'job'
          ? { kind: jobKind!, typeID: product!, blueprintTypeID: blueprint!, runs: typeId(j.runs) ?? 1, memberId: typeof j.memberId === 'string' ? j.memberId : undefined, original: j.original === true || undefined }
          : undefined,
      leg: kind === 'haul' ? { key: l.key as string, from: from!, to: to!, mode: mode!, collateral: amount(l.collateral) } : undefined,
      self: v.self === true || undefined,
      asset: v.asset === true || undefined,
      startedAt: num(v.startedAt),
      dueAt: num(v.dueAt),
      doneAt: num(v.doneAt),
      got: got && Object.fromEntries(got as [string, number][]),
      paid: amount(v.paid),
      earned: amount(v.earned),
      issue: STEP_ISSUES.find((entry) => entry === v.issue),
      settled: v.settled === true || undefined,
      jobIds: jobIds.length ? jobIds : undefined,
    },
  ];
}

const parseSteps = (raw: unknown): RunStep[] => {
  const seen = new Set<string>();
  return list(raw)
    .flatMap(parseStep)
    .filter((step) => !seen.has(step.id) && !!seen.add(step.id));
};
const parseSites = (raw: unknown): FreightSites | undefined => {
  const v = object(raw);
  const [engineering, reaction] = [typeId(v.engineering), typeId(v.reaction)];
  return engineering && reaction ? { engineering, reaction, planet: typeId(v.planet), materials: typeId(v.materials), products: typeId(v.products), stockpile: typeId(v.stockpile) } : undefined;
};
const parseLinks = (raw: unknown): [number, number][] =>
  list(raw).flatMap((entry) => {
    const [from, to] = [typeId(list(entry)[0]), typeId(list(entry)[1])];
    return from && to ? [[from, to] as [number, number]] : [];
  });

/** 读不出步骤的当作还没开始执行 */
export function parseRun(raw: unknown): PlanRun | undefined {
  const v = object(raw);
  const startedAt = num(v.startedAt);
  const sites = parseSites(v.sites);
  const steps = parseSteps(v.steps);
  if (startedAt === undefined || !sites || !steps.length) return undefined;
  const ignored = list(v.ignoredJobs).flatMap((id) => typeId(id) ?? []);
  const base = object(v.baseline);
  const stored = object(v.stored);
  const [storedAt, storedPlace] = [num(stored.at), typeId(stored.place)];
  const before = object(v.previous);
  const beforeSites = parseSites(before.sites);
  const beforeSteps = parseSteps(before.steps);
  return {
    startedAt,
    finishedAt: num(v.finishedAt),
    sites,
    links: parseLinks(v.links),
    steps,
    opening: parseFlows(v.opening),
    stored: storedAt !== undefined && storedPlace ? { at: storedAt, place: storedPlace } : undefined,
    baseline: { finish: num(base.finish) ?? startedAt, cost: num(base.cost), income: num(base.income), steps: parseSteps(base.steps) },
    revision: Math.floor(amount(v.revision) ?? 0),
    ignoredJobs: ignored.length ? ignored : undefined,
    previous: beforeSites && beforeSteps.length ? { sites: beforeSites, links: parseLinks(before.links), steps: beforeSteps } : undefined,
  };
}
