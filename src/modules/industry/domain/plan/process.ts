/**
 * 按流程一次选好来源：制造、反应、图纸、行星开发、精炼、采矿各选买、自己造，或者按省钱的来。
 *
 *  - 只改来源，不改数量和价格；已经填过的价格、产量都留着；
 *  - 图纸：制造用自己的原版就算自己的，不另外拷贝；T2、T3 自己造是拷贝、发明（逆向工程）；反应配方不能拷贝，不在里面；
 *  - 买图纸只换知道价格的，不知道价格的换过去成本就算不出来了；
 *  - 采矿包括矿、冰、气云。行星上的原材料算在行星开发里。
 */
import { blueprintWays } from './blueprints';
import type { InventionDecision } from './optimize';
import type { PlanState } from './state';
import { newSelfSource } from './supply';
import { DEFAULT_INVENTION_PREFS, type InventionPrefs, type RecipeBook, type SupplyTool } from './types';

export const PROCESSES = ['manufacturing', 'reaction', 'blueprint', 'planetary', 'refining', 'mining'] as const;
export type Process = (typeof PROCESSES)[number];
export const PROCESS_CHOICES = ['buy', 'build', 'cheapest'] as const;
export type ProcessChoice = (typeof PROCESS_CHOICES)[number];

/** 会被改到的那几项 */
export type Sources = Pick<PlanState, 'overrides' | 'selfSources' | 'inventions' | 'blueprints' | 'refining' | 'cheapest'>;

export interface ProcessScope {
  targets: readonly number[];
  /** 每个流程管哪些东西：成品自己不算（图纸除外）。精炼是材料，采矿是气云 */
  items: Record<Process, number[]>;
  /** 要发明的（T2、T3） */
  invented: ReadonlySet<number>;
  /** 行星上的原材料 */
  raw: number[];
  /** 能炼出这些材料的矿 */
  ores: number[];
  /** 图纸：知道买来要多少钱的 */
  priced: ReadonlySet<number>;
}

export function processScope(input: {
  targets: readonly number[];
  /** 从成品往下可能用到的全部物品 */
  universe: readonly number[];
  book: RecipeBook;
  supplies: ReadonlyMap<number, SupplyTool>;
  ores: readonly { typeID: number; materials: readonly { materialTypeID: number }[] }[];
  /** 买这种图纸有没有价格 */
  priced: (typeID: number) => boolean;
}): ProcessScope {
  const targets = new Set(input.targets);
  const items = Object.fromEntries(PROCESSES.map((process) => [process, []])) as unknown as Record<Process, number[]>;
  const [invented, priced] = [new Set<number>(), new Set<number>()];
  const raw: number[] = [];
  const refinable = new Set(input.ores.flatMap((ore) => ore.materials.map((material) => material.materialTypeID)));
  for (const typeID of input.universe) {
    const recipe = input.book.get(typeID);
    if (recipe) {
      // 成品本身就是图纸拷贝的：总是自己发明或拷贝，不在这里选
      if (recipe.kind === 'blueprint') continue;
      if (!targets.has(typeID)) items[recipe.kind].push(typeID);
      const ways = blueprintWays(recipe);
      if (ways.includes('copy') || ways.includes('invent')) {
        items.blueprint.push(typeID);
        if (recipe.invention) invented.add(typeID);
        if (input.priced(typeID)) priced.add(typeID);
      }
      continue;
    }
    const tool = input.supplies.get(typeID);
    if (tool === 'pi') raw.push(typeID);
    if (tool === 'mining') items.mining.push(typeID);
    if (refinable.has(typeID)) items.refining.push(typeID);
  }
  const wanted = new Set(items.refining);
  const ores = input.ores.filter((ore) => ore.materials.some((material) => wanted.has(material.materialTypeID))).map((ore) => ore.typeID);
  return { targets: input.targets, items, invented, raw, ores, priced };
}

/** 这份计划会用到的流程 */
export const processesOf = (scope: ProcessScope): Process[] =>
  PROCESSES.filter((process) => scope.items[process].length > 0 || (process === 'planetary' && scope.raw.length > 0) || (process === 'mining' && scope.ores.length > 0));

const isBought = (sources: Sources, scope: ProcessScope, typeID: number): boolean => {
  const way = sources.blueprints[typeID]?.way;
  return way === 'buyCopy' || way === 'buyOriginal' || (scope.invented.has(typeID) && sources.inventions[typeID]?.t2 === 'buy');
};
/** 发明的细节：没选过的就是发明加拷贝，不用解码器 */
const inventionKey = (sources: Sources, typeID: number): string => {
  const { t2, t1, decryptor } = sources.inventions[typeID] ?? DEFAULT_INVENTION_PREFS;
  return `${t2}-${t1}-${decryptor}`;
};

/** 现在选的东西记成一串；和按省钱选完时一样，才算还是省钱的那种选法 */
export function processKey(sources: Sources, scope: ProcessScope, process: Process): string {
  const { overrides, selfSources, refining } = sources;
  const ids = scope.items[process];
  const chosen =
    process === 'blueprint'
      ? ids.map((typeID) => (isBought(sources, scope, typeID) ? `${typeID}b` : scope.invented.has(typeID) ? `${typeID}${inventionKey(sources, typeID)}` : `${typeID}`))
      : process === 'refining'
        ? [refining.enabled ? (refining.items ?? ['any']).join() : '']
        : process === 'mining'
          ? [...ids.filter((typeID) => selfSources[typeID]), '/', ...scope.ores.filter((typeID) => refining.mine[typeID] !== undefined)]
          : [...ids.filter((typeID) => overrides[typeID] === 'build'), ...(process === 'planetary' ? ['/', ...scope.raw.filter((typeID) => selfSources[typeID])] : [])];
  return `${[...scope.targets].sort((a, b) => a - b).join()}:${chosen.join()}`;
}

/** 这个流程现在选的是哪一种；有买有造时是 mixed */
export function processStatus(sources: Sources, scope: ProcessScope, process: Process): ProcessChoice | 'mixed' {
  if (sources.cheapest?.[process] !== undefined && sources.cheapest[process] === processKey(sources, scope, process)) return 'cheapest';
  const pick = (own: readonly boolean[]): ProcessChoice | 'mixed' => (own.every((entry) => !entry) ? 'buy' : own.every(Boolean) ? 'build' : 'mixed');
  const ids = scope.items[process];
  switch (process) {
    case 'blueprint': {
      const bought = ids.map((typeID) => isBought(sources, scope, typeID));
      // 不知道价格的本来就换不过去
      if (scope.priced.size && ids.every((typeID, index) => bought[index] || !scope.priced.has(typeID))) return 'buy';
      // 用自己的原版、拷贝、发明都算自己的
      return bought.some(Boolean) ? 'mixed' : 'build';
    }
    case 'refining': {
      const { enabled, items } = sources.refining;
      if (!enabled) return 'buy';
      return items ? pick(ids.map((typeID) => items.includes(typeID))) : 'cheapest';
    }
    case 'mining':
      return pick([...ids.map((typeID) => !!sources.selfSources[typeID]), ...scope.ores.map((typeID) => sources.refining.mine[typeID] !== undefined)]);
    default:
      return pick([...ids.map((typeID) => sources.overrides[typeID] === 'build'), ...(process === 'planetary' ? scope.raw.map((typeID) => !!sources.selfSources[typeID]) : [])]);
  }
}

const without = <T>(record: Readonly<Record<number, T>>, ids: readonly number[]): Record<number, T> => {
  const next = { ...record };
  for (const typeID of ids) delete next[typeID];
  return next;
};

/** 列出的自己造，这个流程里其余的买 */
export const withBuilt = (sources: Sources, scope: ProcessScope, process: 'manufacturing' | 'reaction' | 'planetary', build: readonly number[]): Sources => ({
  ...sources,
  overrides: { ...without(sources.overrides, scope.items[process]), ...Object.fromEntries(build.map((typeID) => [typeID, 'build' as const])) },
});

/** 行星上的原材料、气云：列出的自己采，其余的买；填过的产量留着 */
const withSelf = (sources: Sources, ids: readonly number[], own: readonly number[], via: SupplyTool): Sources => ({
  ...sources,
  selfSources: { ...without(sources.selfSources, ids), ...Object.fromEntries(own.map((typeID) => [typeID, sources.selfSources[typeID] ?? newSelfSource(via)])) },
});
export const withMinedGas = (sources: Sources, scope: ProcessScope, own: readonly number[]): Sources => withSelf(sources, scope.items.mining, own, 'mining');
export const withMinedRaw = (sources: Sources, scope: ProcessScope, own: readonly number[]): Sources => withSelf(sources, scope.raw, own, 'pi');
export const withMinedOres = (sources: Sources, scope: ProcessScope, own: readonly number[]): Sources => ({
  ...sources,
  refining: { ...sources.refining, mine: { ...without(sources.refining.mine, scope.ores), ...Object.fromEntries(own.map((typeID) => [typeID, sources.refining.mine[typeID] ?? 0])) } },
});

function withBlueprints(sources: Sources, scope: ProcessScope, choice: ProcessChoice): Sources {
  const blueprints = { ...sources.blueprints };
  const inventions = { ...sources.inventions };
  for (const typeID of scope.items.blueprint) {
    if (choice === 'buy' && !scope.priced.has(typeID)) continue;
    if (scope.invented.has(typeID)) {
      const patch: Partial<InventionPrefs> = { t2: choice === 'buy' ? 'buy' : choice === 'build' ? 'invent' : 'auto', ...(choice === 'buy' ? {} : { t1: choice === 'build' ? 'copy' : 'auto' }) };
      inventions[typeID] = { ...(inventions[typeID] ?? DEFAULT_INVENTION_PREFS), ...patch };
      // 按省钱的来：手上有现成的就直接用
      blueprints[typeID] = { ...blueprints[typeID], way: choice === 'buy' ? 'buyCopy' : choice === 'build' ? 'invent' : 'own' };
    } else {
      const way = blueprints[typeID]?.way ?? 'own';
      // 自己拷贝也是自己的，选过就不动
      if (choice !== 'build' || way === 'buyCopy' || way === 'buyOriginal') blueprints[typeID] = { ...blueprints[typeID], way: choice === 'buy' ? 'buyCopy' : 'own' };
    }
  }
  return { ...sources, blueprints, inventions };
}

/** 发明选了自动的，写成比较出来的那种：买拷贝还是发明、T1 从哪来、用什么解码器；指定过的不动 */
export function withDecisions(sources: Sources, decisions: ReadonlyMap<number, InventionDecision>): Sources {
  const inventions = { ...sources.inventions };
  for (const [typeID, decision] of decisions) {
    const current = inventions[typeID] ?? DEFAULT_INVENTION_PREFS;
    const invent = decision.t2 === 'invent';
    inventions[typeID] = {
      ...current,
      t2: current.t2 === 'auto' ? decision.t2 : current.t2,
      t1: current.t1 === 'auto' && invent ? decision.t1 : current.t1,
      decryptor: current.decryptor === 'auto' && invent ? (decision.decryptorTypeID ?? 'none') : current.decryptor,
    };
  }
  return { ...sources, inventions };
}

/** 把一个流程整个换成买或自己造。按省钱的来：图纸和发明先改成自动，等比较完再定；精炼会一直跟着价格自己挑 */
export function chooseProcess(sources: Sources, scope: ProcessScope, process: Process, choice: ProcessChoice): Sources {
  const all = choice === 'build';
  switch (process) {
    case 'blueprint':
      return withBlueprints(sources, scope, choice);
    case 'refining':
      return { ...sources, refining: { ...sources.refining, enabled: choice !== 'buy' && scope.items.refining.length > 0, items: all ? [...scope.items.refining] : undefined } };
    case 'mining':
      return withMinedOres(withMinedGas(sources, scope, all ? scope.items.mining : []), scope, all ? scope.ores : []);
    case 'planetary':
      return withMinedRaw(withBuilt(sources, scope, process, all ? scope.items.planetary : []), scope, all ? scope.raw : []);
    default:
      return withBuilt(sources, scope, process, all ? scope.items[process] : []);
  }
}

/** 记下哪几个流程是按省钱选的 */
export const markCheapest = (sources: Sources, scope: ProcessScope, processes: readonly Process[]): Sources => ({
  ...sources,
  cheapest: Object.fromEntries(processes.map((process) => [process, processKey(sources, scope, process)])),
});

export const parseCheapest = (raw: unknown): Sources['cheapest'] => {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(PROCESSES.flatMap((process) => (typeof v[process] === 'string' ? [[process, v[process]]] : [])));
};
