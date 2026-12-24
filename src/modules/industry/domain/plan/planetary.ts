/**
 * 计划里的行星开发：P1 到 P4 每一级都能选买还是自己产，全部自己产就是从采集做到底，中间某级买进就是进口加工。
 *
 *  - 花的钱只有海关税：运进行星的原料付进口税，运出行星的产物付出口税；留在同一颗行星上接着加工的不付；
 *  - 不占工业槽位，也不用角色开任务。几颗行星同时生产，全部算作一段时间，天数由用户定；
 *  - 采集的行星和只做加工的行星分开估算，进口加工不占采集的行星。
 */
import { estimateColonies, type ColonyEstimate } from '@/shared/planetary/estimate';
import { DEFAULT_SHIPPED_FROM, facilityOfTier, tierOf, type FacilityKind, type PiGraph } from '@/shared/planetary/graph';
import { exportFeePerUnit, importFeePerUnit, type TaxSettings } from '@/shared/planetary/tax';
import type { PlanNode, ResolvedPlan } from './resolve';
import type { Recipe, RecipeBook } from './types';

/** 默认多少天产够 */
export const DEFAULT_PLANETARY_DAYS = 7;

export interface PlanetaryRules {
  graph: PiGraph;
  tax: TaxSettings;
  /** 用户改过的：做出来以后要不要运到别的行星；没改的 P2 及以上要 */
  shipped: Readonly<Record<number, boolean>>;
}

export const isShipped = (rules: Pick<PlanetaryRules, 'graph' | 'shipped'>, typeID: number): boolean =>
  rules.shipped[typeID] ?? tierOf(rules.graph, typeID) >= DEFAULT_SHIPPED_FROM;

export const planetaryRecipes = (graph: PiGraph): [number, Recipe][] =>
  graph.schematics.map(({ output, inputs, cycleTime }) => [
    output.typeID,
    {
      kind: 'planetary',
      blueprintTypeID: output.typeID,
      productTypeID: output.typeID,
      outputQuantity: output.quantity,
      baseTimeSeconds: cycleTime,
      materials: inputs.map(({ typeID, quantity }) => ({ typeID, quantity })),
      maxProductionLimit: Number.MAX_SAFE_INTEGER,
    },
  ]);

/** 在行星上生产的节点 */
export const onPlanet = (node: PlanNode | undefined): node is PlanNode & { recipe: Recipe } => !!node && node.runs > 0 && node.recipe?.kind === 'planetary';
export const planetaryNodes = (plan: ResolvedPlan): PlanNode[] => [...plan.nodes.values()].filter(onPlanet);

/** 每种物品被行星加工用掉多少 */
const usedOnPlanets = (plan: ResolvedPlan): Map<number, number> => {
  const used = new Map<number, number>();
  for (const node of planetaryNodes(plan)) for (const { typeID, quantity } of node.materials) used.set(typeID, (used.get(typeID) ?? 0) + quantity);
  return used;
};
const stockShare = (node: PlanNode) => (node.demand > 0 ? node.fromStock / node.demand : 0);

export interface PlanetaryTaxes {
  /** 产物 → 每个周期的海关税，进口和出口合计。没选自己产的也有，比较时用 */
  perRun: ReadonlyMap<number, number>;
  /** 给行星加工用的物品，平均每个要付多少进口税：买进来时，和自己产时 */
  imports: ReadonlyMap<number, { buy: number; make: number }>;
}

/** 海关税跟着数量走：同一种 P1 一部分留在行星上加工、一部分运出去，只有运出去的付税 */
export function planetaryTaxes(plan: ResolvedPlan, rules: PlanetaryRules): PlanetaryTaxes {
  const { graph, tax } = rules;
  const used = usedOnPlanets(plan);
  const importFee = (typeID: number) => importFeePerUnit(tierOf(graph, typeID), tax);
  /** 用掉的里面有多少要运进来 */
  const broughtIn = (typeID: number): number => {
    const node = plan.nodes.get(typeID);
    const mined = tierOf(graph, typeID) === 0;
    if (!node) return mined ? 0 : 1;
    const stock = stockShare(node);
    if (node.self) return mined ? stock : 1;
    if (!onPlanet(node)) return 1;
    return isShipped(rules, typeID) ? 1 : stock;
  };
  const perRun = new Map<number, number>();
  const imports = new Map<number, { buy: number; make: number }>();
  for (const { output, inputs } of graph.schematics) {
    const node = plan.nodes.get(output.typeID);
    if (!node) continue;
    const here = isShipped(rules, output.typeID) ? 0 : Math.min(1, (used.get(output.typeID) ?? 0) / node.demand);
    const leaving = output.quantity * (1 - here) * exportFeePerUnit(tierOf(graph, output.typeID), tax);
    perRun.set(output.typeID, inputs.reduce((sum, input) => sum + input.quantity * broughtIn(input.typeID) * importFee(input.typeID), leaving));
  }
  for (const [typeID, quantity] of used) {
    const buy = (importFee(typeID) * quantity) / plan.nodes.get(typeID)!.demand;
    imports.set(typeID, { buy, make: isShipped(rules, typeID) ? buy : 0 });
  }
  return { perRun, imports };
}

/** 配方带上海关税 */
export const withTaxes = (book: RecipeBook, taxes: PlanetaryTaxes): RecipeBook =>
  new Map([...book].map(([typeID, recipe]) => [typeID, taxes.perRun.has(typeID) ? { ...recipe, feePerRun: taxes.perRun.get(typeID) } : recipe]));

export interface PlanetaryGroup {
  nodes: PlanNode[];
  /** 从外面运进来的，包括库存里的和自己采的 */
  takes: Map<number, number>;
  /** 用在别处的和多出来的 */
  gives: Map<number, number>;
  tax: number;
}

/** 互相供料的算一组，一起做完 */
export function planetaryGroups(plan: ResolvedPlan): PlanetaryGroup[] {
  const groups: PlanNode[][] = [];
  for (const node of planetaryNodes(plan)) {
    const linked = groups.filter((group) =>
      group.some((other) => other.materials.some(({ typeID }) => typeID === node.typeID) || node.materials.some(({ typeID }) => typeID === other.typeID)),
    );
    const merged = [node, ...linked.flat()];
    for (const group of linked) groups.splice(groups.indexOf(group), 1);
    groups.push(merged);
  }
  return groups.map((nodes) => {
    const takes = new Map<number, number>();
    const inner = new Map<number, number>();
    const add = (into: Map<number, number>, typeID: number, quantity: number) => {
      if (quantity > 0) into.set(typeID, (into.get(typeID) ?? 0) + quantity);
    };
    for (const node of nodes) {
      for (const { typeID, quantity } of node.materials) {
        const child = plan.nodes.get(typeID);
        const made = onPlanet(child) ? quantity * (1 - stockShare(child)) : 0;
        add(inner, typeID, made);
        add(takes, typeID, quantity - made);
      }
    }
    const gives = new Map<number, number>();
    for (const node of nodes) {
      const left = node.produced - (inner.get(node.typeID) ?? 0);
      if (left > 1e-6) gives.set(node.typeID, left);
    }
    return { nodes, takes, gives, tax: nodes.reduce((sum, node) => sum + (node.jobPlan?.jobCost ?? 0), 0) };
  });
}

export interface PlanetaryColonies {
  /** 采集，以及紧接着在同一颗行星上做的加工 */
  extraction?: ColonyEstimate;
  /** 原料从外面运进来的加工 */
  factory?: ColonyEstimate;
  /** 装不下、或没有合适的行星时没有 */
  total?: number;
}

export function planetaryColonies(
  plan: ResolvedPlan,
  rules: PlanetaryRules,
  options: { days: number; ccLevel: number; extractPerHourPerEcu: number; headsPerEcu: number },
): PlanetaryColonies | undefined {
  const nodes = planetaryNodes(plan);
  if (!nodes.length) return undefined;
  const hours = options.days * 24;
  const isRaw = (typeID: number) => tierOf(rules.graph, typeID) === 0 && !!plan.nodes.get(typeID)?.self;
  const mining = new Set(nodes.filter((node) => node.materials.some(({ typeID }) => isRaw(typeID))).map((node) => node.typeID));
  for (let grown = true; grown; ) {
    grown = false;
    for (const node of nodes) {
      const beside = node.materials.filter(({ typeID }) => onPlanet(plan.nodes.get(typeID)) && !isShipped(rules, typeID)).map(({ typeID }) => typeID);
      const all = [node.typeID, ...beside];
      if (!all.some((typeID) => mining.has(typeID)) || all.every((typeID) => mining.has(typeID))) continue;
      for (const typeID of all) mining.add(typeID);
      grown = true;
    }
  }
  const estimate = (members: PlanNode[]): ColonyEstimate | undefined => {
    if (!members.length) return undefined;
    const rawPerHour = new Map<number, number>();
    const facilities: Record<FacilityKind, number> = { basic: 0, advanced: 0, highTech: 0 };
    for (const node of members) {
      facilities[facilityOfTier(tierOf(rules.graph, node.typeID))!] += Math.ceil((node.runs * node.recipe!.baseTimeSeconds) / (hours * 3600) - 1e-9);
      for (const { typeID, quantity } of node.materials) {
        if (isRaw(typeID)) rawPerHour.set(typeID, (rawPerHour.get(typeID) ?? 0) + (quantity * (1 - stockShare(plan.nodes.get(typeID)!))) / hours);
      }
    }
    return estimateColonies({ ...options, plan: { rawPerHour, facilities } });
  };
  const extraction = estimate(nodes.filter((node) => mining.has(node.typeID)));
  const factory = estimate(nodes.filter((node) => !mining.has(node.typeID)));
  const parts = [extraction, factory].filter((entry) => entry !== undefined);
  return { extraction, factory, total: parts.every((entry) => entry.colonies !== undefined) ? parts.reduce((sum, entry) => sum + entry.colonies!, 0) : undefined };
}

export const PLANETARY_WAYS = ['buy', 'buyP3', 'buyP2', 'import', 'mine'] as const;
/** 直接买 / 买 P3、P2、P1 进来加工 / 从采集做到底 */
export type PlanetaryWay = (typeof PLANETARY_WAYS)[number];

export interface PlanetaryChoice {
  /** 自己产的 P1 到 P4 */
  make: number[];
  /** 自己采的 P0 */
  mine: number[];
}

/** 这些行星产物和往下的全部层级 */
export function planetaryBelow(graph: PiGraph, ...typeIDs: number[]): Set<number> {
  const all = new Set<number>();
  const walk = (typeID: number) => {
    if (all.has(typeID)) return;
    all.add(typeID);
    for (const input of graph.byOutput.get(typeID)?.inputs ?? []) walk(input.typeID);
  };
  typeIDs.forEach(walk);
  return all;
}

/** 这份计划直接用到的行星产物（没有被别的行星产物包住的），和它们往下的全部层级 */
export function planetaryScope(graph: PiGraph, plan: ResolvedPlan): { roots: number[]; all: Set<number> } {
  const roots = new Set<number>();
  const targets = new Set(plan.targets.map((target) => target.typeID));
  for (const typeID of targets) if (graph.byOutput.has(typeID)) roots.add(typeID);
  for (const node of plan.nodes.values()) {
    if (node.runs <= 0 || node.recipe?.kind === 'planetary') continue;
    for (const { typeID } of node.materials) if (graph.tier.has(typeID)) roots.add(typeID);
  }
  return { roots: [...roots], all: planetaryBelow(graph, ...roots) };
}

/** 每种做法从哪一级开始自己产 */
const LOWEST: Record<PlanetaryWay, number> = { buy: Number.POSITIVE_INFINITY, buyP3: 4, buyP2: 3, import: 2, mine: 1 };

export function planetaryChoice(graph: PiGraph, scope: Iterable<number>, way: PlanetaryWay): PlanetaryChoice {
  const ids = [...scope];
  return {
    make: ids.filter((typeID) => tierOf(graph, typeID) >= LOWEST[way]),
    mine: way === 'mine' ? ids.filter((typeID) => tierOf(graph, typeID) === 0) : [],
  };
}

/** 计划里真正自己产、自己采的是哪些；两种选法得到同样的计划时相等 */
export function planetaryKey(graph: PiGraph, plan: ResolvedPlan): string {
  const made = [...plan.nodes.values()].filter((node) => (node.recipe?.kind === 'planetary' && node.method === 'build' && node.runs > 0) || (!!node.self && graph.tier.has(node.typeID)));
  return made
    .map((node) => node.typeID)
    .sort((a, b) => a - b)
    .join();
}

/**
 * 每一级买还是自己产，哪种搭配最省钱：从几种整套做法里最便宜的开始，逐个换着试，直到换哪个都不再省。
 * 自己采的照 mine，不替用户加；P1 的原材料都是自己采的才会试着自己产。
 */
export function cheapestPlanetary(graph: PiGraph, scope: Iterable<number>, mine: readonly number[], seeds: readonly (readonly number[])[], costOf: (choice: PlanetaryChoice) => number): PlanetaryChoice {
  const ids = [...scope];
  const own = new Set(mine);
  const open = ids
    .filter((typeID) => tierOf(graph, typeID) >= 2 || (tierOf(graph, typeID) === 1 && graph.byOutput.get(typeID)!.inputs.every((input) => own.has(input.typeID))))
    .sort((a, b) => tierOf(graph, b) - tierOf(graph, a) || a - b);
  const tried = new Map<string, number>();
  const score = (make: ReadonlySet<number>) => {
    const list = open.filter((typeID) => make.has(typeID));
    const key = list.join();
    if (!tried.has(key)) {
      const cost = costOf({ make: list, mine: [...own] });
      tried.set(key, Number.isFinite(cost) ? cost : Number.POSITIVE_INFINITY);
    }
    return tried.get(key)!;
  };
  let best = new Set<number>();
  for (const seed of seeds) if (score(new Set(seed)) < score(best)) best = new Set(seed);
  for (let improved = true; improved; ) {
    improved = false;
    for (const typeID of open) {
      const next = new Set(best);
      if (!next.delete(typeID)) next.add(typeID);
      if (score(next) < score(best) - 0.01) {
        best = next;
        improved = true;
      }
    }
  }
  return { make: open.filter((typeID) => best.has(typeID)), mine: [...own] };
}
