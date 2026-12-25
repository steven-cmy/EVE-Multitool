/**
 * 多角色任务分配与排程（纯函数，不联网）。
 *
 * 每个角色有自己的技能 → 自己的 PlanEnv：同一个任务不同角色的耗时 / 任务费不同（材料数量与技能无关，
 * 所以计划的物料需求对所有角色一样；发明成功率随科学技能变化，所以发明任务的期望尝试数因人而异）。
 * 槽位 = 1 + 槽位技能（slots.ts），ESI 在跑的任务先占住槽位到完工为止。
 *
 * 排程：任务之间有先后（材料的任务先于使用它的任务；拷贝 → 发明 → 制造），用「最长剩余路径优先」的
 * 列表排程：每次从「前置都排完」的任务里取剩余路径最长的，放到使它最早完工的 角色 × 槽位 上。
 *  - 手动指定的角色优先；指定的角色技能不够就忽略并警告（技能不足的角色不能被分到该任务）；
 *  - 没有任何角色技能够用的任务不分配，并给出缺哪个技能；
 *  - 输出每个任务的角色 / 起止时间，每个角色每个槽位池的负载与轮数（同一个槽位上依次做的任务数的最大值）。
 */
import { compareUrgency, goalUrgency, NOT_URGENT, type TargetGoals, type Urgency } from './deadline';
import { copySource } from './blueprints';
import { planInvention } from './chain';
import { scienceJobSeconds } from './science';
import type { PlanEnv } from './env';
import type { Transport } from './freight';
import type { PlanJob, ResolvedPlan } from './resolve';
import { occupied, type RunningJob } from './running';
import { SLOT_POOLS, poolOf, type SlotCounts, type SlotPool } from './slots';
import type { RecipeBook, SkillReq } from './types';

export interface CrewMember {
  id: string;
  name: string;
  /** 技能等级（这个角色自己的） */
  level: (skillID: number) => number;
  /** 按这个角色的技能建的计算环境 */
  env: PlanEnv;
  /** 槽位总数（技能算出） */
  slots: SlotCounts;
  /** ESI 在跑的任务（占槽位） */
  running: readonly RunningJob[];
}

export interface JobQuote {
  seconds: number;
  cost: number;
}

export type AssignWarning =
  | { kind: 'overSlots'; pool: SlotPool; jobs: number; slots: number }
  | { kind: 'noEligible'; key: string; typeID: number; missing: SkillReq[] }
  | { kind: 'manualIneligible'; key: string; typeID: number; memberId: string; missing: SkillReq[] };

export interface JobAssignment {
  key: string;
  pool: SlotPool;
  memberId?: string;
  slot: number;
  /** 这个角色做这个任务的耗时 / 任务费（未分配时用计划基准角色的） */
  seconds: number;
  cost: number;
  start: number;
  end: number;
  /** 用户手动指定的 */
  manual: boolean;
}

export interface PoolLoad {
  pool: SlotPool;
  slots: number;
  /** 在跑任务占用 */
  occupied: number;
  /** 分到的任务数 */
  jobs: number;
  /** 同一个槽位上依次做的任务数的最大值 */
  rounds: number;
  /** 分到的任务总秒数 */
  busySeconds: number;
  /** 最后一个任务完工的时刻（秒，0 = 现在） */
  endSeconds: number;
}

export interface MemberLoad {
  memberId: string;
  pools: Record<SlotPool, PoolLoad>;
  jobs: number;
  cost: number;
  busySeconds: number;
  endSeconds: number;
}

export interface AssignResult {
  assignments: Map<string, JobAssignment>;
  loads: MemberLoad[];
  warnings: AssignWarning[];
  /** 槽位 + 先后约束下的完工时间（秒） */
  makespan: number;
  /** 各任务按所分配角色算出的任务费合计 */
  jobCost: number;
  /** 任务总数 / 各槽位池的任务数 */
  jobCount: number;
  poolJobs: SlotCounts;
  /** 需要的轮数：所有角色所有槽位池里最大的一个 */
  rounds: number;
}

export const skillGap = (member: Pick<CrewMember, 'level'>, required: readonly SkillReq[] | undefined): SkillReq[] =>
  (required ?? []).filter((skill) => member.level(skill.typeID) < skill.level);

/** 某角色做某任务：耗时、任务费；没有数据（不是这个角色能算的）返回 undefined */
export function quoteJob(member: Pick<CrewMember, 'env'>, job: PlanJob, plan: ResolvedPlan, book: RecipeBook): JobQuote | undefined {
  const node = plan.nodes.get(job.typeID);
  if (job.kind === 'manufacturing' || job.kind === 'reaction') {
    const recipe = book.get(job.typeID);
    if (!recipe || !node) return undefined;
    const calc = member.env.runJob(recipe, job.runs, node.me, node.te);
    return { seconds: calc.timeSeconds, cost: calc.jobCost };
  }
  if (node?.copying && job.kind === 'copying') {
    const single = member.env.copyOne(copySource(node.recipe!));
    const copies = job.attempts ?? job.runs;
    return { seconds: scienceJobSeconds(copies, (single.secondsExact ?? single.seconds) * node.copying.runs), cost: copies * single.fee * node.copying.runs };
  }
  const use = node?.invention;
  if (!use) return undefined;
  const mine = planInvention(member.env, use.source, use.option, use.bpcCount);
  if (!Number.isFinite(mine.attempts)) return { seconds: Number.POSITIVE_INFINITY, cost: Number.POSITIVE_INFINITY };
  // 这个任务在基准角色那里占总尝试次数的比例；换成另一个角色，总次数随成功率变，任务按同样比例分
  const share = job.attempts !== undefined && use.attempts > 0 && Number.isFinite(use.attempts) ? job.attempts / use.attempts : 1;
  const attempts = mine.attempts * share;
  return job.kind === 'invention'
    ? { seconds: scienceJobSeconds(attempts, mine.inventionSecondsExact), cost: attempts * mine.jobFee }
    : { seconds: scienceJobSeconds(attempts, mine.copySecondsExact), cost: attempts * mine.copyFee };
}

/** 开这个任务需要的技能 */
export function requiredSkillsOf(job: PlanJob, book: RecipeBook): SkillReq[] {
  const recipe = book.get(job.typeID);
  if (job.kind === 'manufacturing' || job.kind === 'reaction') return recipe?.requiredSkills ?? [];
  if (job.kind === 'invention') return recipe?.invention?.requiredSkills ?? [];
  return (recipe?.invention ? recipe.invention.copyRequiredSkills : recipe?.copySkills) ?? [];
}

interface Slot {
  /** 已经占用的时间，按先后，互不重叠 */
  busy: { start: number; end: number }[];
  jobs: number;
}

/** 这个槽位最早什么时候放得下：前面空着的时间够长就排进去。free 是这段空闲从什么时候开始的 */
function fit(slot: Slot, readyAt: number, seconds: number): { start: number; free: number; at: number } {
  let free = 0;
  for (let at = 0; at < slot.busy.length; at++) {
    const taken = slot.busy[at]!;
    const start = Math.max(free, readyAt);
    if (start + seconds <= taken.start) return { start, free, at };
    free = Math.max(free, taken.end);
  }
  return { start: Math.max(free, readyAt), free, at: slot.busy.length };
}

export interface AssignInput {
  plan: ResolvedPlan;
  book: RecipeBook;
  /** 参与的角色；第一个是计划的基准角色 */
  members: readonly CrewMember[];
  /** 任务 key → 角色 id（手动指定） */
  manual?: Readonly<Record<string, string>>;
  /** 运输：材料送到才能开工，中间品搬到才能做下一步 */
  transport?: Transport;
  /** 各成品的优先级和要求完工的时间 */
  goals?: TargetGoals;
}

/** 任务 key → 必须先做完的任务：材料先于使用它的任务，拷贝 → 发明 → 制造，或拷贝 → 制造 */
export function jobDependencies(plan: ResolvedPlan): Map<string, string[]> {
  const jobsOfNode = new Map<number, PlanJob[]>();
  for (const job of plan.jobs) {
    const list = jobsOfNode.get(job.typeID);
    if (list) list.push(job);
    else jobsOfNode.set(job.typeID, [job]);
  }
  const preds = new Map<string, string[]>();
  for (const job of plan.jobs) {
    const list: string[] = [];
    const node = plan.nodes.get(job.typeID);
    if (job.kind === 'manufacturing' || job.kind === 'reaction') {
      for (const material of node?.materials ?? []) {
        for (const other of jobsOfNode.get(material.typeID) ?? []) {
          if (other.kind === 'manufacturing' || other.kind === 'reaction') list.push(other.key);
        }
      }
      for (const other of jobsOfNode.get(job.typeID) ?? []) {
        if (other.kind === 'invention' || (other.kind === 'copying' && node?.copying)) list.push(other.key);
      }
      // 一张原版同时只能做一个任务
      const mine = node?.original ? (jobsOfNode.get(job.typeID) ?? []) : [];
      if (mine.indexOf(job) > 0) list.push(mine[mine.indexOf(job) - 1]!.key);
    } else if (job.kind === 'invention') {
      for (const other of jobsOfNode.get(job.typeID) ?? []) if (other.kind === 'copying') list.push(other.key);
    }
    preds.set(job.key, list);
  }
  return preds;
}

/** 每次取出最小的数 */
class MinHeap {
  private readonly items: number[] = [];
  push(value: number) {
    const { items } = this;
    let at = items.push(value) - 1;
    while (at > 0) {
      const up = (at - 1) >> 1;
      if (items[up]! <= value) break;
      items[at] = items[up]!;
      at = up;
    }
    items[at] = value;
  }
  pop(): number | undefined {
    const { items } = this;
    const first = items[0];
    const last = items.pop();
    if (first === undefined || last === undefined || !items.length) return first;
    let at = 0;
    for (;;) {
      let next = at * 2 + 1;
      if (next >= items.length) break;
      if (next + 1 < items.length && items[next + 1]! < items[next]!) next += 1;
      if (items[next]! >= last) break;
      items[at] = items[next]!;
      at = next;
    }
    items[at] = last;
    return first;
  }
}

export function assignJobs(input: AssignInput): AssignResult {
  const { plan, book, members } = input;
  const manual = input.manual ?? {};
  const { transport } = input;
  const warnings: AssignWarning[] = [];
  const byId = new Map(members.map((member) => [member.id, member] as const));

  // ---- 每个角色每个槽位池的槽位：在跑任务占到完工为止 ----
  const slotsOf = new Map<string, Record<SlotPool, Slot[]>>();
  const loads = new Map<string, MemberLoad>();
  for (const member of members) {
    const pools = {} as Record<SlotPool, Slot[]>;
    const poolLoads = {} as Record<SlotPool, PoolLoad>;
    const busy = occupied(member.running);
    for (const pool of SLOT_POOLS) {
      const mine = member.running.filter((job) => job.pool === pool).map((job) => job.remainingSeconds);
      const count = Math.max(member.slots[pool], mine.length);
      pools[pool] = Array.from({ length: count }, (_, index) => ({ busy: mine[index] ? [{ start: 0, end: mine[index] }] : [], jobs: 0 }));
      poolLoads[pool] = { pool, slots: member.slots[pool], occupied: busy[pool], jobs: 0, rounds: 0, busySeconds: 0, endSeconds: 0 };
    }
    slotsOf.set(member.id, pools);
    loads.set(member.id, { memberId: member.id, pools: poolLoads, jobs: 0, cost: 0, busySeconds: 0, endSeconds: 0 });
  }

  // ---- 任务、前置、报价 ----
  const jobs = plan.jobs;
  const byKey = new Map(jobs.map((job) => [job.key, job] as const));
  const preds = jobDependencies(plan);
  const succs = new Map<string, string[]>();
  for (const [key, list] of preds) for (const pred of list) (succs.get(pred) ?? succs.set(pred, []).get(pred)!).push(key);

  const lagOf = (from: string, to: string) => transport?.lag(byKey.get(from)!, byKey.get(to)!)?.seconds ?? 0;
  const arrivalOf = (key: string) => Math.max(0, ...(transport?.inbound(byKey.get(key)!) ?? []).map((step) => step.seconds));

  /** 剩余路径长度（用基准耗时）：值越大越先排 */
  const tail = new Map<string, number>();
  const tailOf = (key: string): number => {
    const known = tail.get(key);
    if (known !== undefined) return known;
    tail.set(key, 0);
    const own = byKey.get(key)!.seconds;
    const value = own + Math.max(0, ...(succs.get(key) ?? []).map((next) => tailOf(next) + lagOf(key, next)));
    tail.set(key, value);
    return value;
  };
  for (const job of jobs) tailOf(job.key);

  /** 有多紧急：自己是成品就看它的要求，是组件就跟着最紧急的那个后续任务，往前推自己要用的时间 */
  const goals = input.goals ?? {};
  const targets = new Set(plan.targets.map((target) => target.typeID));
  const urgency = new Map<string, Urgency>();
  const urgencyOf = (key: string): Urgency => {
    const known = urgency.get(key);
    if (known) return known;
    urgency.set(key, NOT_URGENT);
    const job = byKey.get(key)!;
    let most = targets.has(job.typeID) ? goalUrgency(goals[job.typeID]) : NOT_URGENT;
    for (const next of succs.get(key) ?? []) {
      const { rank, latest } = urgencyOf(next);
      const wanted = { rank, latest: latest - lagOf(key, next) };
      if (compareUrgency(wanted, most) < 0) most = wanted;
    }
    const own = { rank: most.rank, latest: most.latest - job.seconds };
    urgency.set(key, own);
    return own;
  };
  const ordered = Object.keys(goals).length > 0;

  interface Option {
    member: CrewMember;
    quote: JobQuote;
  }
  const optionsOf = new Map<string, { eligible: Option[]; manualMissing?: SkillReq[]; best?: SkillReq[] }>();
  for (const job of jobs) {
    const required = requiredSkillsOf(job, book);
    const eligible: Option[] = [];
    let best: SkillReq[] | undefined;
    let manualMissing: SkillReq[] | undefined;
    for (const member of members) {
      const gap = skillGap(member, required);
      const quote = quoteJob(member, job, plan, book);
      const usable = gap.length === 0 && quote !== undefined && Number.isFinite(quote.seconds);
      if (usable) eligible.push({ member, quote });
      else if (gap.length > 0 && (!best || gap.length < best.length)) best = gap;
      if (!usable && manual[job.key] === member.id) manualMissing = gap;
    }
    optionsOf.set(job.key, { eligible, manualMissing, best });
  }

  // ---- 列表排程 ----
  const done = new Map<string, JobAssignment>();
  // 紧急的先排，其次剩余路径长的，一样长的按 key；前置都排完的才进队
  const order = jobs.map((job) => job.key).sort((a, b) => (ordered ? compareUrgency(urgencyOf(a), urgencyOf(b)) : 0) || tailOf(b) - tailOf(a) || a.localeCompare(b));
  const rankOf = new Map(order.map((key, rank) => [key, rank]));
  const blocking = new Map(jobs.map((job) => [job.key, preds.get(job.key)?.length ?? 0]));
  const ready = new MinHeap();
  order.forEach((key, rank) => !blocking.get(key) && ready.push(rank));
  const finishOf = (key: string, next: string) => (done.has(key) ? done.get(key)!.end + lagOf(key, next) : 0);
  for (let rank = ready.pop(); rank !== undefined; rank = ready.pop()) {
    const key = order[rank]!;
    for (const next of succs.get(key) ?? []) {
      const left = blocking.get(next)! - 1;
      blocking.set(next, left);
      if (left === 0) ready.push(rankOf.get(next)!);
    }
    const job = byKey.get(key)!;
    const pool = poolOf(job.kind);
    const options = optionsOf.get(key)!;
    let readyAt = arrivalOf(key);
    for (const pred of preds.get(key) ?? []) readyAt = Math.max(readyAt, finishOf(pred, key));

    let candidates = options.eligible;
    let isManual = false;
    const wanted = manual[key];
    if (wanted !== undefined && byId.has(wanted)) {
      const mine = options.eligible.filter((option) => option.member.id === wanted);
      if (mine.length > 0) {
        candidates = mine;
        isManual = true;
      } else {
        warnings.push({ kind: 'manualIneligible', key, typeID: job.typeID, memberId: wanted, missing: options.manualMissing ?? [] });
      }
    }
    if (candidates.length === 0) {
      warnings.push({ kind: 'noEligible', key, typeID: job.typeID, missing: options.best ?? [] });
      continue;
    }

    let pick: { option: Option; slot: number; start: number; end: number; at: number } | undefined;
    for (const option of candidates) {
      const slots = slotsOf.get(option.member.id)![pool];
      let slot = 0;
      let place = fit(slots[0]!, readyAt, option.quote.seconds);
      for (let index = 1; index < slots.length; index++) {
        const other = fit(slots[index]!, readyAt, option.quote.seconds);
        if (other.start < place.start || (other.start === place.start && other.free < place.free)) [slot, place] = [index, other];
      }
      const { start } = place;
      const end = start + option.quote.seconds;
      if (!pick || end < pick.end || (end === pick.end && option.quote.cost < pick.option.quote.cost)) {
        pick = { option, slot, start, end, at: place.at };
      }
    }
    const chosen = pick!;
    const slot = slotsOf.get(chosen.option.member.id)![pool][chosen.slot]!;
    slot.busy.splice(chosen.at, 0, { start: chosen.start, end: chosen.end });
    slot.jobs++;
    done.set(key, {
      key,
      pool,
      memberId: chosen.option.member.id,
      slot: chosen.slot,
      seconds: chosen.option.quote.seconds,
      cost: chosen.option.quote.cost,
      start: chosen.start,
      end: chosen.end,
      manual: isManual,
    });
  }

  // ---- 汇总 ----
  const assignments = new Map<string, JobAssignment>();
  for (const job of jobs) {
    assignments.set(
      job.key,
      done.get(job.key) ?? {
        key: job.key,
        pool: poolOf(job.kind),
        slot: 0,
        seconds: job.seconds,
        cost: job.cost,
        start: 0,
        end: 0,
        manual: false,
      },
    );
  }
  let makespan = transport?.ready ?? 0;
  let jobCost = 0;
  for (const assignment of done.values()) {
    const load = loads.get(assignment.memberId!)!;
    const poolLoad = load.pools[assignment.pool];
    poolLoad.jobs++;
    poolLoad.busySeconds += assignment.seconds;
    poolLoad.endSeconds = Math.max(poolLoad.endSeconds, assignment.end);
    load.jobs++;
    load.cost += assignment.cost;
    load.busySeconds += assignment.seconds;
    load.endSeconds = Math.max(load.endSeconds, assignment.end);
    makespan = Math.max(makespan, assignment.end);
    jobCost += assignment.cost;
  }
  let rounds = 0;
  for (const member of members) {
    for (const pool of SLOT_POOLS) {
      const poolLoad = loads.get(member.id)!.pools[pool];
      poolLoad.rounds = Math.max(0, ...slotsOf.get(member.id)![pool].map((slot) => slot.jobs));
      rounds = Math.max(rounds, poolLoad.rounds);
    }
  }

  const poolJobs: SlotCounts = { manufacturing: 0, science: 0, reaction: 0 };
  for (const job of jobs) poolJobs[poolOf(job.kind)]++;
  for (const pool of SLOT_POOLS) {
    const free = members.reduce((sum, member) => sum + Math.max(0, member.slots[pool] - occupied(member.running)[pool]), 0);
    if (poolJobs[pool] > free) warnings.push({ kind: 'overSlots', pool, jobs: poolJobs[pool], slots: free });
  }

  return {
    assignments,
    loads: members.map((member) => loads.get(member.id)!),
    warnings,
    makespan,
    jobCost,
    jobCount: jobs.length,
    poolJobs,
    rounds,
  };
}
