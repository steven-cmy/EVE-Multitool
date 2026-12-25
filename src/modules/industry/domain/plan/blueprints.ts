/**
 * 图纸从哪里来：用已有的、自己拷贝、买拷贝、买原版。T2 和 T3 的发明设置在 InventionPrefs 里。
 *
 *  - 拷贝用一次就没了，花的钱算进成本；原版能一直用、也能转卖，花的钱不算成本，只算占用的资金；
 *  - 反应的配方不能拷贝，只能用已有的或者买原版；
 *  - 价格先看手填的，没填看合同里的挂价，都没有就是不知道（NaN），不按 0 算。
 */
import type { LibraryEntry } from './library';
import type { BlueprintPrefs, BlueprintWay, InventionPrefs, InventionSource, Recipe } from './types';

/** 图纸的参考价：拷贝按每个流程，原版按每张。没有的就不在里面 */
export interface BlueprintPrices {
  copy: ReadonlyMap<number, number>;
  /** 发明用掉的 T1 拷贝：不挑 ME、TE，1 个流程的价格 */
  input: ReadonlyMap<number, number>;
  original: ReadonlyMap<number, number>;
}

/** 这个组件选定的图纸来源；用已有的没有这一项 */
export interface BlueprintChoice {
  way: 'copy' | 'buyCopy' | 'buyOriginal';
  me: number;
  te: number;
  /** 买来的、或者当成品的拷贝每张几个流程；没写就按每个任务要用的 */
  runs?: number;
  /** 手填的价格：每张 */
  price?: number;
  /** 参考价：拷贝每个流程、原版每张 */
  market?: number;
  /** 执行中的计划：原版已经买了 */
  bought?: boolean;
}

/** 自己拷贝：每张拷贝的流程数、耗时、任务费 */
export interface CopyUse {
  count: number;
  runs: number;
  secondsExact: number;
  fee: number;
  cost: number;
}

export interface CopyPurchase {
  count: number;
  /** 每张几个流程 */
  runs: number;
  unitPrice: number;
  total: number;
}

/** 算进成本的图纸花费：买拷贝的钱和拷贝任务费；原版不算 */
export const blueprintCost = (part: { bpcPurchase?: CopyPurchase; copying?: CopyUse }): number => (part.bpcPurchase?.total ?? 0) + (part.copying?.cost ?? 0);

/** 能选哪几种；T2 和 T3 的发明、买拷贝在 InventionPrefs 里选 */
export function blueprintWays(recipe: Recipe): BlueprintWay[] {
  if (recipe.kind === 'planetary' || recipe.kind === 'blueprint') return [];
  if (recipe.kind === 'reaction') return ['own', 'buyOriginal'];
  if (recipe.invention) return ['own', 'invent', 'buyCopy'];
  return ['own', ...(recipe.copySeconds ? (['copy'] as const) : []), 'buyCopy', 'buyOriginal'];
}

/** 拷贝任务要用的数据，和发明里拷贝 T1 蓝图是同一种任务 */
export const copySource = (recipe: Recipe): Pick<InventionSource, 'copySeconds' | 't1Materials' | 't1BlueprintTypeID' | 'relic'> => ({
  copySeconds: recipe.copySeconds ?? 0,
  t1Materials: recipe.copyMaterials ?? recipe.materials,
  t1BlueprintTypeID: recipe.blueprintTypeID,
});

/** 用户的选择 → 计划怎么算。自己拷贝时用自己那张原版的 ME 和 TE，没有就按研究满的算；拷贝当成品时，每张默认拷满流程 */
export function blueprintChoice(recipe: Recipe, prefs: BlueprintPrefs | undefined, owned: LibraryEntry | undefined, prices: BlueprintPrices, bought = false): BlueprintChoice | undefined {
  if (recipe.kind === 'blueprint' && !recipe.invention) {
    const mine = owned?.original ? owned : undefined;
    const runs = Math.min(recipe.maxProductionLimit, Math.max(1, prefs?.runs ?? recipe.maxProductionLimit));
    return { way: 'copy', me: prefs?.me ?? mine?.me ?? 10, te: prefs?.te ?? mine?.te ?? 20, runs };
  }
  if (!prefs || recipe.invention) return undefined;
  const { way, me, te, runs } = prefs;
  if (way === 'own' || way === 'invent' || !blueprintWays(recipe).includes(way)) return undefined;
  const { blueprintTypeID } = recipe;
  if (way === 'copy') {
    const mine = owned?.original ? owned : undefined;
    return { way, me: mine?.me ?? 10, te: mine?.te ?? 20 };
  }
  if (way === 'buyCopy') return { way, me: me ?? 10, te: te ?? 20, runs, price: prefs.copyPrice, market: prices.copy.get(blueprintTypeID) };
  return { way, me: me ?? 0, te: te ?? 0, price: prefs.originalPrice, market: prices.original.get(blueprintTypeID), bought };
}

/** 发明设置里没手填的价格用参考价补上：T2 拷贝按基础流程数，T1 拷贝按 1 个流程 */
export function pricedInvention(recipe: Recipe, prefs: InventionPrefs, prices: BlueprintPrices): InventionPrefs {
  const source = recipe.invention;
  if (!source) return prefs;
  const each = prices.copy.get(recipe.blueprintTypeID);
  return {
    ...prefs,
    t2Price: prefs.t2Price ?? (each === undefined ? undefined : each * source.baseRuns),
    // 古文物有市场价，不看合同
    t1Price: prefs.t1Price ?? (source.relic ? undefined : prices.input.get(source.t1BlueprintTypeID)),
  };
}
