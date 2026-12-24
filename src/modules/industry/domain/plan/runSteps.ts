/**
 * 把算好的计划变成一步步要做的事，以及重排：
 * 已经开始的留着，剩下的按「还差多少」重新展开成计划，再接到后面。
 */
import { inventionMaterials } from './chain';
import type { AssignResult } from './assign';
import { legDelay, legItemCost, legKey, planetaryWindow, siteOfKind, WAIT_KEY, type FreightInput, type FreightSites, type LegKind, type PlanFreight, type Transport, type TransportStep } from './freight';
import { onPlanet, planetaryGroups } from './planetary';
import type { RefiningMix } from './refining';
import type { PlanTarget, ResolvedPlan } from './resolve';
import { ANYWHERE, gotOf, isOpen, partial, progressOf, settle, usable, type Flow, type Ledger, type PlanRun, type RunStep } from './run';
import { runTotals, type RunTotals } from './runStock';
import { pileTotal, type PileUse } from './stockpile';
import type { ShoppingLine } from './shopping';
import { stageBuys } from './staging';

/** 还要造多少目标：卖掉的、手上的、正在造的都不用再造 */
export function remainingTargets(targets: readonly PlanTarget[], ledger: Ledger): PlanTarget[] {
  const have = usable(ledger);
  return targets.flatMap((target) => {
    const quantity = target.quantity - (ledger.sold.get(target.typeID) ?? 0) - (have.get(target.typeID) ?? 0);
    return quantity > 1e-6 ? [{ typeID: target.typeID, quantity: Math.ceil(quantity - 1e-6) }] : [];
  });
}

/** 手上的东西去掉已经算作成品的图纸拷贝：那几张要拿去卖，不能再当成制造或发明用的 */
export function withoutGoalCopies(have: ReadonlyMap<number, number>, targets: readonly PlanTarget[], ledger: Ledger, isCopy: (typeID: number) => boolean): ReadonlyMap<number, number> {
  const rest = new Map(have);
  for (const { typeID, quantity } of targets) {
    if (!isCopy(typeID) || !rest.has(typeID)) continue;
    rest.set(typeID, rest.get(typeID)! - Math.min(rest.get(typeID)!, Math.max(0, quantity - (ledger.sold.get(typeID) ?? 0))));
  }
  return rest;
}

/** 手上的货不在要用的地方：要跟着运的部分，路段 → 物品 → 数量 */
export function stockCargo(plan: ResolvedPlan, sites: FreightSites, ledger: Ledger, targets: readonly PlanTarget[], refining?: RefiningMix): Map<string, Map<number, number>> {
  const cargo = new Map<string, Map<number, number>>();
  const load = (kind: LegKind, from: number, to: number, typeID: number, quantity: number) => {
    if (!(quantity > 1e-6)) return;
    const key = legKey(kind, from, to);
    const items = cargo.get(key) ?? new Map<number, number>();
    items.set(typeID, (items.get(typeID) ?? 0) + quantity);
    cargo.set(key, items);
  };
  /** 地点 → 物品 → 数量，分配出去就减掉 */
  const left = new Map<number, Map<number, number>>();
  const add = (place: number, typeID: number, quantity: number) => {
    const here = left.get(place) ?? new Map<number, number>();
    here.set(typeID, (here.get(typeID) ?? 0) + quantity);
    left.set(place, here);
  };
  for (const [place, items] of ledger.held) for (const [typeID, quantity] of items) add(place, typeID, quantity);
  for (const flow of ledger.coming) add(flow.place, flow.typeID, flow.quantity);
  const use = (place: number, typeID: number, quantity: number): number => {
    const have = left.get(place)?.get(typeID) ?? 0;
    const used = Math.max(0, Math.min(have, quantity));
    if (used > 0) left.get(place)!.set(typeID, have - used);
    return used;
  };
  const elsewhere = (here: number) => [...left.keys()].filter((place) => place !== here && place !== ANYWHERE);

  const needs: Flow[] = [];
  for (const node of plan.nodes.values()) {
    if (node.runs <= 0 || !node.recipe) continue;
    const here = siteOfKind(node.recipe.kind, sites);
    for (const material of node.materials) {
      const child = plan.nodes.get(material.typeID);
      if (child && child.fromStock > 0) needs.push({ typeID: material.typeID, place: here, quantity: (material.quantity * child.fromStock) / child.demand });
    }
    for (const [typeID, quantity] of node.invention?.covered ?? []) needs.push({ typeID, quantity, place: sites.engineering });
  }
  for (const ore of refining?.ores ?? []) needs.push({ typeID: ore.typeID, quantity: ore.owned, place: refining!.place });
  // 先让每一处用掉本地的，剩下的缺口再从别处运
  for (const need of needs) need.quantity -= use(need.place, need.typeID, need.quantity);
  for (const need of needs) need.quantity -= use(ANYWHERE, need.typeID, need.quantity);
  for (const need of needs) {
    for (const place of elsewhere(need.place)) {
      const moved = use(place, need.typeID, need.quantity);
      load(place === sites.materials ? 'in' : 'move', place, need.place, need.typeID, moved);
      need.quantity -= moved;
    }
  }
  if (sites.products) {
    for (const target of targets) {
      let quantity = target.quantity - (ledger.sold.get(target.typeID) ?? 0);
      quantity -= use(sites.products, target.typeID, quantity);
      quantity -= use(ANYWHERE, target.typeID, quantity);
      for (const place of elsewhere(sites.products)) {
        const moved = use(place, target.typeID, quantity);
        load('out', place, sites.products, target.typeID, moved);
        quantity -= moved;
      }
    }
  }
  return cargo;
}

/** 用现有存货的任务，要等还没到手的那部分 */
export function withArrivals(
  transport: Transport,
  plan: ResolvedPlan,
  freight: PlanFreight,
  sites: FreightSites,
  ledger: Ledger,
  extra: ReadonlyMap<string, ReadonlyMap<number, number>>,
  now: number,
): Transport {
  const arrival = new Map<number, number>();
  for (const flow of ledger.coming) arrival.set(flow.typeID, Math.max(arrival.get(flow.typeID) ?? 0, (flow.at - now) / 1000));
  const legs = new Map(freight.legs.map((leg) => [leg.key, leg]));
  const waits = (typeID: number, here: number): TransportStep[] => {
    const arrived = arrival.get(typeID) ?? 0;
    const steps: TransportStep[] = arrived > 0 ? [{ key: WAIT_KEY, seconds: arrived }] : [];
    for (const [key, items] of extra) {
      const leg = legs.get(key);
      if (items.has(typeID) && leg && leg.kind !== 'out' && leg.to === here && leg.estimate.mode !== 'none') {
        steps.push({ key, seconds: arrived + (leg.estimate.seconds ?? 0) });
      }
    }
    return steps;
  };
  return {
    ...transport,
    inbound: (job) => {
      const node = plan.nodes.get(job.typeID);
      const here = siteOfKind(job.kind, sites);
      const steps = [...transport.inbound(job)];
      if (job.kind === 'manufacturing' || job.kind === 'reaction') {
        for (const material of node?.materials ?? []) if ((plan.nodes.get(material.typeID)?.fromStock ?? 0) > 0) steps.push(...waits(material.typeID, here));
        if (node?.invention || node?.bpcPurchase || node?.copying) steps.push(...waits(job.blueprintTypeID, here));
      } else if (job.kind === 'invention') {
        for (const typeID of node?.invention?.covered?.keys() ?? []) steps.push(...waits(typeID, here));
        steps.push(...waits(job.blueprintTypeID, here));
      }
      return steps;
    },
  };
}

/** 规划时把囤货和库存当成已经在手上的：囤货在囤货地点，别的库存不限地点 */
export function pileLedger(plan: ResolvedPlan, pile: PileUse): Ledger {
  const rest = new Map<number, number>();
  for (const node of plan.nodes.values()) {
    const other = node.fromStock - (pile.quantity.get(node.typeID) ?? 0);
    if (other > 0) rest.set(node.typeID, other);
  }
  return { held: new Map([[ANYWHERE, rest], [pile.place, pileTotal(pile)]]), coming: [], sold: new Map() };
}

export interface StepInput {
  plan: ResolvedPlan;
  freight: PlanFreight;
  sites: FreightSites;
  freightInput: Pick<FreightInput, 'volumes' | 'materialPrices' | 'productPrices' | 'contexts'>;
  assignment: AssignResult;
  shopping: readonly ShoppingLine[];
  refining?: RefiningMix;
  /** 用户要的全部目标，不是还没造的 */
  targets: readonly PlanTarget[];
  /** 成品送到，离现在多少秒 */
  delivered: number;
  /** 卖一个能拿到多少，已扣税费 */
  netPrice: (typeID: number) => number | undefined;
  now: number;
  sold?: ReadonlyMap<number, number>;
  /** 每次重排用新的编号，不和留下来的撞上 */
  revision: number;
  /** 每隔几天买一次；没填或 0 就是一开始全部买齐 */
  buyEvery?: number;
  links?: readonly (readonly [number, number])[];
}

const known = (value: number | undefined) => (value !== undefined && Number.isFinite(value) ? value : undefined);

export function buildSteps(input: StepInput): RunStep[] {
  const { plan, freight, sites, assignment, now } = input;
  const steps: RunStep[] = [];
  const at = (seconds: number) => now + Math.round(seconds * 1000);
  const add = (id: string, step: Omit<RunStep, 'id' | 'status'>) => steps.push({ id: `${input.revision}/${id}`, status: 'todo', ...step });

  const origin = sites.materials ?? ANYWHERE;
  for (const line of input.shopping) {
    if (!(line.quantity > 0)) continue;
    add(`buy:${line.typeID}${line.original ? ':original' : ''}`, {
      kind: 'buy',
      asset: line.original,
      takes: [],
      // 蓝图直接放在生产地点，没有运输环节
      gives: [{ typeID: line.typeID, quantity: line.quantity, place: line.bpc ? sites.engineering : origin }],
      cost: known(line.cost),
      start: now,
      end: now,
    });
  }
  for (const [typeID, quantity] of plan.leaves) {
    const node = plan.nodes.get(typeID);
    if (!node?.self) continue;
    add(`self:${typeID}`, {
      kind: 'buy',
      self: true,
      takes: [],
      gives: [{ typeID, quantity, place: ANYWHERE }],
      cost: known(node.self.unitCost * quantity),
      start: now,
      end: at(node.seconds),
    });
  }

  if (input.refining?.ores.length) {
    const { ores, minerals, place, tax } = input.refining;
    // 自己采的矿一种接一种采
    let mined = 0;
    for (const ore of ores) {
      if (!ore.mined || ore.quantity <= ore.owned) continue;
      add(`self:${ore.typeID}`, {
        kind: 'buy',
        self: true,
        takes: [],
        gives: [{ typeID: ore.typeID, quantity: ore.quantity - ore.owned, place: ANYWHERE }],
        cost: known(ore.cost),
        start: at(mined),
        end: at(mined + ore.seconds),
      });
      mined += ore.seconds;
    }
    // 矿采完、运到了才能精炼
    const arrive = Math.max(mined, ...freight.legs.filter((leg) => leg.to === place && ores.some((ore) => leg.items.has(ore.typeID))).map((leg) => leg.estimate.seconds ?? 0));
    add('refine', {
      kind: 'refine',
      takes: ores.map((ore) => ({ typeID: ore.typeID, quantity: ore.quantity, place })),
      gives: [...minerals.values()]
        .filter((mineral) => mineral.refined > 0)
        .map(({ typeID, refined }) => ({ typeID, quantity: refined, place, cost: known(refined * (input.freightInput.materialPrices.get(typeID) ?? Number.NaN)) })),
      cost: known(tax),
      start: at(arrive),
      end: at(arrive),
    });
  }

  const planets = planetaryWindow(plan, freight, sites);
  for (const { takes, gives, tax, nodes } of planets ? planetaryGroups(plan) : []) {
    const place = siteOfKind('planetary', sites);
    const worth = [...gives].map(([typeID, quantity]) => quantity * (input.freightInput.materialPrices.get(typeID) ?? Number.NaN));
    // 有一种没有价格就都按数量分，不混着算
    const priced = worth.every((value) => Number.isFinite(value));
    add(`planet:${Math.min(...nodes.map((node) => node.typeID))}`, {
      kind: 'planet',
      takes: [...takes].map(([typeID, quantity]) => ({ typeID, quantity, place })),
      gives: [...gives].map(([typeID, quantity], index) => ({ typeID, quantity, place, cost: priced ? worth[index] : undefined })),
      cost: known(tax),
      start: at(planets!.start),
      end: at(planets!.end),
    });
  }

  const madeAt = (typeID: number) =>
    onPlanet(plan.nodes.get(typeID)) ? planets!.end : Math.max(0, ...plan.jobs.filter((job) => job.typeID === typeID && (job.kind === 'manufacturing' || job.kind === 'reaction')).map((job) => assignment.assignments.get(job.key)?.end ?? 0));
  for (const leg of freight.legs) {
    const { mode, seconds = 0, collateral } = leg.estimate;
    if (mode === 'none') continue;
    // 组件造好一种搬一种，材料和成品一起运
    const groups = leg.kind === 'move' ? [...leg.items].map((item) => [item]) : [[...leg.items]];
    for (const items of groups) {
      const start = leg.kind === 'in' ? legDelay(leg, input.refining) : leg.kind === 'out' ? Math.max(0, input.delivered - seconds) : madeAt(items[0]![0]);
      const flows = (place: number): Flow[] => items.map(([typeID, quantity]) => ({ typeID, quantity, place }));
      const each = items.map(([typeID, quantity]) => legItemCost(leg, typeID, quantity, input.freightInput));
      const cost = each.reduce((sum, value) => sum + value, 0);
      add(leg.kind === 'move' ? `${leg.key}:${items[0]![0]}` : leg.key, {
        kind: 'haul',
        takes: flows(leg.from),
        gives: flows(leg.to).map((flow, index) => ({ ...flow, cost: known(each[index]) })),
        cost: known(leg.kind === 'move' ? cost : leg.estimate.cost),
        start: at(start),
        end: at(start + seconds),
        leg: { key: leg.key, from: leg.from, to: leg.to, mode, collateral: known(leg.kind === 'move' ? undefined : collateral) },
      });
    }
  }

  for (const job of plan.jobs) {
    const node = plan.nodes.get(job.typeID);
    const placed = assignment.assignments.get(job.key);
    if (!node?.recipe || !placed) continue;
    const place = siteOfKind(job.kind, sites);
    const takes: Flow[] = [];
    const gives: Flow[] = [];
    const use = node.invention;
    if (job.kind === 'manufacturing' || job.kind === 'reaction') {
      const calc = node.jobPlan?.jobs[Number(job.key.split(':')[2])];
      for (const material of calc?.materials ?? []) if (material.quantity > 0) takes.push({ typeID: material.typeID, quantity: material.quantity, place });
      if (use || node.bpcPurchase || node.copying) takes.push({ typeID: node.recipe.blueprintTypeID, quantity: 1, place });
      gives.push({ typeID: job.typeID, quantity: job.runs * node.recipe.outputQuantity, place });
    } else if (node.copying) gives.push({ typeID: job.blueprintTypeID, quantity: job.attempts ?? job.runs, place });
    else if (use) {
      const attempts = job.attempts ?? job.runs;
      const share = use.attempts > 0 ? attempts / use.attempts : 0;
      if (job.kind === 'copying') gives.push({ typeID: job.blueprintTypeID, quantity: attempts, place });
      else {
        const needed = new Map(use.covered);
        for (const material of inventionMaterials(use)) needed.set(material.typeID, (needed.get(material.typeID) ?? 0) + material.quantity);
        for (const [typeID, quantity] of needed) if (quantity > 0 && (use.option.t1 === 'free' || typeID !== job.blueprintTypeID)) takes.push({ typeID, quantity: quantity * share, place });
        if (use.option.t1 !== 'free') takes.push({ typeID: job.blueprintTypeID, quantity: attempts, place });
        gives.push({ typeID: node.recipe.blueprintTypeID, quantity: use.bpcCount * share, place });
      }
    }
    add(job.key, {
      kind: 'job',
      takes,
      gives,
      cost: known(placed.cost),
      start: at(placed.start),
      end: at(placed.start + placed.seconds),
      job: { kind: job.kind, typeID: job.typeID, blueprintTypeID: job.blueprintTypeID, runs: job.runs, memberId: placed.memberId, original: node.original ? true : undefined },
    });
  }

  for (const target of input.targets) {
    const quantity = target.quantity - (input.sold?.get(target.typeID) ?? 0);
    if (!(quantity > 0)) continue;
    const price = input.netPrice(target.typeID);
    add(`sell:${target.typeID}`, {
      kind: 'sell',
      takes: [{ typeID: target.typeID, quantity, place: sites.products ?? sites.engineering }],
      gives: [],
      income: known(price === undefined ? undefined : price * quantity),
      start: at(input.delivered),
      end: at(input.delivered),
    });
  }
  return input.buyEvery ? stageBuys(steps, { every: input.buyEvery * 86_400, now, freight, freightInput: input.freightInput, links: input.links ?? [] }) : steps;
}

/** 两地之间没有运输步骤的，东西直接能用；卖出地点也一样 */
export function openLinks(sites: FreightSites, modeOf: (key: string) => string): [number, number][] {
  const pairs = new Map<string, [number, number]>();
  const link = (kind: LegKind, from: number, to: number) => {
    if (from !== to && modeOf(legKey(kind, from, to)) === 'none') pairs.set(`${from}:${to}`, [from, to]);
  };
  const makers = [...new Set([sites.engineering, sites.reaction, sites.planet ?? sites.engineering])];
  const holders = sites.stockpile ? [...new Set([...makers, sites.stockpile])] : makers;
  for (const to of makers) {
    if (sites.materials) link('in', sites.materials, to);
    for (const from of holders) if (from !== sites.materials) link('move', from, to);
  }
  if (sites.products) for (const from of makers) link('out', from, sites.products);
  // 没写卖出地点：造好就算能卖
  else for (const from of makers) if (from !== sites.engineering) pairs.set(`${from}:${sites.engineering}`, [from, sites.engineering]);
  return [...pairs.values()];
}

const mergeFlows = (step: RunStep, fresh: readonly Flow[], done: readonly Flow[]): Flow[] =>
  fresh.map((flow) => ({ ...flow, quantity: flow.quantity + (done.some((entry) => entry.typeID === flow.typeID) ? gotOf(step, flow.typeID) : 0) }));
const sum = (a: number | undefined, b: number | undefined) => (a === undefined || b === undefined ? undefined : a + b);

/** 重排：已经开始的不动，还没开始的换成新算的；买了或卖了一部分的，接着原来那一步 */
export function replaceOpen(run: PlanRun, fresh: readonly RunStep[], sites: FreightSites, links: [number, number][], now: number): PlanRun {
  const rest = [...fresh];
  const flowsOf = (step: RunStep) => (step.kind === 'sell' ? step.takes : step.gives);
  const kept = run.steps.flatMap((step): RunStep[] => {
    if (step.status === 'todo') return [];
    if (!isOpen(step) || !partial(step)) return [step];
    const flows = flowsOf(step);
    const index = rest.findIndex((entry) => entry.kind === step.kind && !!entry.self === !!step.self && !!entry.asset === !!step.asset && flowsOf(entry)[0]?.typeID === flows[0]?.typeID);
    const share = progressOf(step);
    const paid = step.kind === 'sell' ? undefined : (step.paid ?? (step.cost === undefined ? undefined : step.cost * share));
    const earned = step.kind === 'sell' ? (step.earned ?? (step.income === undefined ? undefined : step.income * share)) : undefined;
    // 剩下的不需要了：到手多少就算多少，计划数也改成这么多
    if (index < 0) {
      const only = flows.map((flow) => ({ ...flow, quantity: gotOf(step, flow.typeID) }));
      return [{ ...step, status: 'done', doneAt: now, paid, earned, ...(step.kind === 'sell' ? { takes: only } : { gives: only }) }];
    }
    const next = rest.splice(index, 1)[0]!;
    const same = { ...next, id: step.id, status: 'doing' as const, startedAt: step.startedAt, got: step.got };
    return [
      step.kind === 'sell'
        ? { ...same, earned, takes: mergeFlows(step, next.takes, step.takes), income: sum(earned, next.income) }
        : { ...same, paid, gives: mergeFlows(step, next.gives, step.gives), cost: sum(paid, next.cost) },
    ];
  });
  return {
    ...run,
    sites: { ...sites },
    links,
    steps: [...settle(kept), ...rest],
    revision: run.revision + 1,
    previous: { steps: run.steps, sites: run.sites, links: run.links },
  };
}

export function startRun(steps: RunStep[], plan: ResolvedPlan, sites: FreightSites, links: [number, number][], now: number, pile?: PileUse): PlanRun {
  const taken = pile ? pileTotal(pile) : new Map<number, number>();
  const run: PlanRun = {
    startedAt: now,
    sites: { ...sites },
    links,
    steps,
    opening: [
      ...[...plan.nodes.values()]
        .map((node) => ({ typeID: node.typeID, quantity: node.fromStock - (pile?.quantity.get(node.typeID) ?? 0), place: ANYWHERE }))
        .filter((flow) => flow.quantity > 0),
      ...[...taken].map(([typeID, quantity]) => ({ typeID, quantity, place: pile!.place, cost: known(pile!.unit.get(typeID)! * quantity), pile: true })),
    ],
    baseline: { finish: now, steps: JSON.parse(JSON.stringify(steps)) as RunStep[] },
    revision: 0,
  };
  const { finish, cost, income } = runTotals(run, now);
  return { ...run, baseline: { ...run.baseline, finish, cost: known(cost), income: known(income) } };
}

export interface RunDiff {
  before: RunTotals;
  after: RunTotals;
  /** 还要买的数量变了多少；正数是要补买 */
  buys: Flow[];
  /** 还要开的任务流程数变了多少 */
  jobs: { typeID: number; kind: string; runs: number }[];
}

export function diffRuns(before: PlanRun, after: PlanRun, now: number): RunDiff {
  const buys = new Map<number, number>();
  const jobs = new Map<string, RunDiff['jobs'][number]>();
  for (const [run, sign] of [[before, -1], [after, 1]] as const) {
    for (const step of run.steps) {
      if (!isOpen(step)) continue;
      if (step.kind === 'buy') for (const flow of step.gives) buys.set(flow.typeID, (buys.get(flow.typeID) ?? 0) + sign * (flow.quantity - gotOf(step, flow.typeID)));
      if (step.job && step.status === 'todo') {
        const key = `${step.job.kind}:${step.job.typeID}`;
        const entry = jobs.get(key) ?? { typeID: step.job.typeID, kind: step.job.kind, runs: 0 };
        entry.runs += sign * step.job.runs;
        jobs.set(key, entry);
      }
    }
  }
  return {
    before: runTotals(before, now),
    after: runTotals(after, now),
    buys: [...buys].filter(([, quantity]) => Math.abs(quantity) > 1e-6).map(([typeID, quantity]) => ({ typeID, quantity, place: ANYWHERE })),
    jobs: [...jobs.values()].filter((entry) => entry.runs !== 0),
  };
}
