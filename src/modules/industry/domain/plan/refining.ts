/**
 * 买矿物还是买压缩矿：在能出这些矿物的压缩矿里挑最省钱的搭配，买矿不划算的矿物照样直接买。
 *
 *  - 比较的是花出去的钱：矿价 + 运到精炼地点的运费 + 精炼税，对比矿物价 + 运费；
 *  - 多出来的矿物不当作收入来凑便宜，另外列成余料；
 *  - 没有价格的矿、会精炼出没有价格的东西的矿，都不考虑；
 *  - 先按连续数量求最优，再取整到一份一份，取整后不够的部分直接买矿物；
 *  - 指定了哪些材料要精炼时，这些一定精炼，矿只按它们的需要量买；顺带炼出来的别的材料先抵扣需要量。
 */
import { solve } from 'yalps';
import type { CompressedOre } from '@/shared/refining/ores';
import { reprocessBatchOutput } from '@/shared/refining/yield';
import type { SurplusCost } from './costs';
import { boughtShare, siteOfKind, type FreightCosts, type FreightSites } from './freight';
import type { ResolvedPlan } from './resolve';
import { ANYWHERE } from './run';

/** 在哪里精炼：买材料的地方、制造的地方、反应的地方 */
export const REFINING_PLACES = ['materials', 'engineering', 'reaction'] as const;
export type RefiningPlace = (typeof REFINING_PLACES)[number];

export interface RefiningState {
  enabled: boolean;
  place: RefiningPlace;
  /** 指定要精炼的材料；没有时，凡是精炼更省的都精炼 */
  items?: number[];
  /** 不想买的矿 */
  exclude: number[];
  /** 自己采的矿：每小时采多少个，0 = 不计时间 */
  mine: Record<number, number>;
}

export const defaultRefining = (): RefiningState => ({ enabled: false, place: 'materials', exclude: [], mine: {} });

export function parseRefining(raw: unknown): RefiningState {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    enabled: v.enabled === true,
    place: REFINING_PLACES.find((place) => place === v.place) ?? 'materials',
    exclude: parseIds(v.exclude),
    mine: parseMine(v.mine),
    ...(parseIds(v.items).length ? { items: parseIds(v.items) } : {}),
  };
}

const parseIds = (raw: unknown): number[] => (Array.isArray(raw) ? [...new Set(raw.filter((id): id is number => Number.isInteger(id) && id > 0))] : []);

const parseMine = (raw: unknown): Record<number, number> =>
  Object.fromEntries(
    Object.entries(raw && typeof raw === 'object' ? raw : {})
      .filter(([typeID, perHour]) => /^[1-9]\d*$/.test(typeID) && Number.isFinite(perHour) && perHour >= 0)
      .map(([typeID, perHour]) => [Number(typeID), perHour as number]),
  );

export const refiningSite = (sites: FreightSites, place: RefiningPlace): number =>
  (place === 'materials' ? sites.materials : sites[place]) ?? ANYWHERE;

/** 在精炼地点拿到就行的材料要多少：在买材料的地方精炼时是全部，否则只有在那里用掉的 */
export function refiningNeeds(plan: ResolvedPlan, sites: FreightSites, place: RefiningPlace): Map<number, number> {
  const here = refiningSite(sites, place);
  const needs = new Map<number, number>();
  if (here === (sites.materials ?? ANYWHERE)) {
    for (const [typeID, quantity] of plan.leaves) if (!plan.nodes.get(typeID)?.self) needs.set(typeID, quantity);
    return needs;
  }
  for (const node of plan.nodes.values()) {
    if (node.runs <= 0 || !node.recipe || siteOfKind(node.recipe.kind, sites) !== here) continue;
    for (const material of node.materials) {
      const child = plan.nodes.get(material.typeID);
      const quantity = child ? material.quantity * boughtShare(child) : 0;
      if (quantity > 0) needs.set(material.typeID, (needs.get(material.typeID) ?? 0) + quantity);
    }
  }
  return needs;
}

export interface RefiningInput {
  place: number;
  needs: ReadonlyMap<number, number>;
  ores: readonly CompressedOre[];
  yieldOf: (ore: CompressedOre) => number;
  /** 小数，按精炼出来的东西的市价收 */
  tax: number;
  prices: ReadonlyMap<number, number>;
  /** 运到精炼地点每个多少运费；就在买的地方精炼时是 0 */
  inbound: (typeID: number) => number;
  exclude?: ReadonlySet<number>;
  /** 手上已经有的矿，不用再花钱买 */
  have?: ReadonlyMap<number, number>;
  /** 一定要精炼的材料；不给时哪种省就用哪种 */
  only?: ReadonlySet<number>;
  /** 自己采的矿：按卖掉能拿多少算，直接送到精炼的地方，没有运费 */
  mined?: ReadonlyMap<number, { price: number; perHour: number }>;
}

export interface RefiningOre {
  typeID: number;
  portions: number;
  /** 一共精炼多少个，其中多少是手上就有的 */
  quantity: number;
  owned: number;
  yieldRatio: number;
  unitPrice: number;
  /** 要买的那部分花多少；自己采的按卖掉能拿多少算 */
  cost: number;
  mined: boolean;
  /** 自己采要多久，没填产量时是 0 */
  seconds: number;
}

/** 要花钱买、也要运的数量 */
export const boughtOre = (ore: RefiningOre): number => (ore.mined ? 0 : ore.quantity - ore.owned);

export interface RefiningMineral {
  typeID: number;
  need: number;
  refined: number;
  /** 精炼出来、用得上的 */
  used: number;
  left: number;
  /** 每个精炼出来的摊到多少矿钱和税 */
  unitCost: number;
  /** 每个精炼出来的摊到多少矿的运费，按装满估 */
  unitFreight: number;
}

export interface RefiningMix {
  place: number;
  ores: RefiningOre[];
  minerals: Map<number, RefiningMineral>;
  oreCost: number;
  tax: number;
  /** 这样搭配一共花多少（含运费和还要直接买的矿物），和全部直接买矿物花多少 */
  total: number;
  direct: number;
  /** 自己采的矿一种接一种采，全部采完要多久 */
  mineSeconds: number;
}

/** 每种矿物里有多少是精炼来的，0 到 1 */
export const refinedShare = (mix: RefiningMix | undefined, typeID: number): number => {
  const mineral = mix?.minerals.get(typeID);
  return mineral && mineral.need > 0 ? mineral.used / mineral.need : 0;
};

/** 这种材料现在选的是不是精炼：指定过的按指定的，没指定时大半靠精炼得到的就算 */
export const isRefined = (state: RefiningState, mix: RefiningMix | undefined, typeID: number): boolean =>
  state.enabled && (state.items ? state.items.includes(typeID) : refinedShare(mix, typeID) >= 0.5);

/** 把一种材料改成精炼或买；一种都不剩时关掉精炼 */
export function chooseRefined(state: RefiningState, mix: RefiningMix | undefined, typeID: number, on: boolean): Pick<RefiningState, 'enabled' | 'items'> {
  const now = state.enabled ? (state.items ?? [...(mix?.minerals.keys() ?? [])].filter((id) => isRefined(state, mix, id))) : [];
  const items = [...now.filter((id) => id !== typeID), ...(on ? [typeID] : [])];
  return items.length ? { enabled: true, items } : { enabled: false, items: undefined };
}

/** 指定要精炼的材料直接买时按多少倍计价：只有精炼不到时才会去买 */
const AVOID = 1000;

/** 没有能用的矿时是 undefined；算下来直接买更便宜时 ores 是空的 */
export function refiningMix(input: RefiningInput): RefiningMix | undefined {
  const { prices, inbound } = input;
  const landed = (typeID: number) => (prices.get(typeID) ?? Number.NaN) + inbound(typeID);
  const needs = new Map([...input.needs].filter(([typeID, quantity]) => quantity > 0 && Number.isFinite(landed(typeID))));
  const forced = input.only && new Set([...input.only].filter((typeID) => needs.has(typeID)));
  const wanted: { has: (typeID: number) => boolean } = forced ?? needs;
  const weight = (typeID: number) => (forced?.has(typeID) ? AVOID : 1);
  const candidates = input.ores.flatMap((ore) => {
    const owned = Math.floor((input.have?.get(ore.typeID) ?? 0) / ore.portion + 1e-9);
    const mined = input.mined?.get(ore.typeID);
    const each = (mined ? mined.price : landed(ore.typeID)) * ore.portion;
    const buyable = Number.isFinite(each) && !input.exclude?.has(ore.typeID);
    if (!buyable && owned <= 0) return [];
    if (!ore.materials.some((material) => wanted.has(material.materialTypeID))) return [];
    if (ore.materials.some((material) => !Number.isFinite(prices.get(material.materialTypeID) ?? Number.NaN))) return [];
    const yieldRatio = input.yieldOf(ore);
    const value = ore.materials.reduce((sum, material) => sum + material.quantity * yieldRatio * prices.get(material.materialTypeID)!, 0);
    /** 取多少份刚好满足需要量最小的那种矿物，求解时用它当一个单位 */
    const unit = 1 / Math.max(...ore.materials.map((material) => (material.quantity * yieldRatio) / ((wanted.has(material.materialTypeID) ? needs.get(material.materialTypeID) : undefined) ?? Number.POSITIVE_INFINITY)), 1e-12);
    return [{ ore, mined, owned, unit, each: buyable ? each : Number.POSITIVE_INFINITY, buyable, yieldRatio, tax: value * input.tax }];
  });
  if (!needs.size || !candidates.length) return undefined;

  const direct = [...needs].reduce((sum, [typeID, quantity]) => sum + quantity * landed(typeID), 0);
  if (!(direct > 0)) return undefined;

  // 数量级差得很远：每种矿物按需要量、花费按全部直接买的钱折成 1 左右再求解
  /** counted：炼出来能抵扣的材料；limit：指定的材料一共最多炼出多少（各按需要量折算） */
  const cheapest = (counted: { has: (typeID: number) => boolean }, limit?: number): number[] | undefined => {
    const variables: [string, [string, number][]][] = [];
    const constraints: [string, { min?: number; max?: number }][] = limit === undefined ? [] : [['limit', { max: limit }]];
    for (const [typeID, quantity] of needs) {
      if (!counted.has(typeID)) continue;
      constraints.push([`need:${typeID}`, { min: 1 }]);
      variables.push([`direct:${typeID}`, [['cost', (quantity * landed(typeID) * weight(typeID)) / direct], [`need:${typeID}`, 1]]]);
    }
    candidates.forEach((entry, index) => {
      const gives = entry.ore.materials.flatMap((material): [string, number][] => {
        const need = counted.has(material.materialTypeID) ? needs.get(material.materialTypeID) : undefined;
        return need ? [[`need:${material.materialTypeID}`, (material.quantity * entry.yieldRatio * entry.unit) / need]] : [];
      });
      if (limit !== undefined) gives.push(['limit', made(entry) * entry.unit]);
      if (entry.buyable) variables.push([`buy:${index}`, [['cost', ((entry.each + entry.tax) * entry.unit) / direct], ...gives]]);
      if (entry.owned > 0) {
        constraints.push([`own:${index}`, { max: entry.owned / entry.unit }]);
        variables.push([`own:${index}`, [['cost', (entry.tax * entry.unit) / direct], [`own:${index}`, 1], ...gives]]);
      }
    });
    const solution = solve({ direction: 'minimize', objective: 'cost', constraints, variables });
    if (solution.status !== 'optimal') return undefined;
    const result = candidates.map(() => 0);
    for (const [key, amount] of solution.variables) {
      const [kind, index] = key.split(':') as [string, string];
      if (kind !== 'direct') result[Number(index)]! += amount * candidates[Number(index)]!.unit;
    }
    return result;
  };
  /** 一份矿炼出多少指定的材料，各按需要量折算 */
  const made = (entry: (typeof candidates)[number]) =>
    entry.ore.materials.reduce((sum, { materialTypeID, quantity }) => sum + (forced?.has(materialTypeID) ? (quantity * entry.yieldRatio) / needs.get(materialTypeID)! : 0), 0);
  let ideal = cheapest(wanted) ?? candidates.map(() => 0);
  if (forced) {
    // 矿的总量由指定的材料定，再在这个范围里挑顺带炼出的东西最抵钱的搭配
    const limit = ideal.reduce((sum, count, index) => sum + count * made(candidates[index]!), 0);
    ideal = cheapest(needs, limit * (1 + 1e-9)) ?? ideal;
  }

  const outputs = (portions: readonly number[]) => {
    const refined = new Map<number, number>();
    portions.forEach((count, index) => {
      if (count <= 0) return;
      const { ore, yieldRatio } = candidates[index]!;
      for (const line of reprocessBatchOutput(ore.materials, yieldRatio, count)) refined.set(line.typeID, (refined.get(line.typeID) ?? 0) + line.quantity);
    });
    return refined;
  };
  const outlay = (portions: readonly number[], real = false): number => {
    const refined = outputs(portions);
    let total = 0;
    portions.forEach((count, index) => {
      const entry = candidates[index]!;
      const bought = Math.max(0, count - entry.owned);
      total += count * entry.tax + (bought > 0 ? bought * entry.each : 0);
    });
    for (const [typeID, quantity] of needs) total += Math.max(0, quantity - (refined.get(typeID) ?? 0)) * landed(typeID) * (real ? 1 : weight(typeID));
    return total;
  };
  /** 取整后一份一份地试着减和加，直到不再更省 */
  const polish = (start: readonly number[]) => {
    const portions = [...start];
    let best = outlay(portions);
    for (let round = 0; round < 3; round++) {
      let changed = false;
      portions.forEach((count, index) => {
        if (count === 0 && ideal[index] === 0) return;
        for (const next of [0, count - 1, count + 1]) {
          if (next < 0 || next === portions[index]) continue;
          const previous = portions[index]!;
          portions[index] = next;
          const total = outlay(portions);
          if (total < best - 1e-6) {
            best = total;
            changed = true;
          } else portions[index] = previous;
        }
      });
      if (!changed) break;
    }
    return { portions, total: best };
  };
  const { portions } = [polish(ideal.map((count) => Math.floor(count + 1e-9))), polish(ideal.map((count) => Math.ceil(count - 1e-9)))].reduce((a, b) => (b.total < a.total ? b : a));

  const total = outlay(portions, true);
  const refined = outputs(portions);
  let oreCost = 0;
  let tax = 0;
  let oreFreight = 0;
  const ores: RefiningOre[] = [];
  portions.forEach((count, index) => {
    if (count <= 0) return;
    const entry = candidates[index]!;
    const { typeID, portion } = entry.ore;
    const quantity = count * portion;
    const owned = Math.min(quantity, entry.owned * portion);
    const mined = entry.mined;
    const unitPrice = mined ? mined.price : (prices.get(typeID) ?? Number.NaN);
    const cost = quantity > owned ? (quantity - owned) * unitPrice : 0;
    oreCost += cost;
    tax += count * entry.tax;
    if (quantity > owned && !mined) oreFreight += (quantity - owned) * inbound(typeID);
    ores.push({ typeID, portions: count, quantity, owned, yieldRatio: entry.yieldRatio, unitPrice, cost, mined: !!mined, seconds: mined && mined.perHour > 0 ? Math.round(((quantity - owned) / mined.perHour) * 3600) : 0 });
  });
  // 一批矿出好几种矿物：花的钱按各自的市价分摊
  const value = [...refined].reduce((sum, [typeID, quantity]) => sum + quantity * prices.get(typeID)!, 0);
  const each = (typeID: number, cost: number) => (value > 0 ? (cost * prices.get(typeID)!) / value : 0);
  const minerals = new Map<number, RefiningMineral>();
  for (const typeID of new Set([...needs.keys(), ...refined.keys()])) {
    const need = needs.get(typeID) ?? 0;
    const made = refined.get(typeID) ?? 0;
    const used = Math.min(need, made);
    minerals.set(typeID, { typeID, need, refined: made, used, left: made - used, unitCost: each(typeID, oreCost + tax), unitFreight: each(typeID, oreFreight) });
  }
  return { place: input.place, ores: ores.sort((a, b) => b.cost - a.cost || a.typeID - b.typeID), minerals, oreCost, tax, total, direct, mineSeconds: ores.reduce((sum, ore) => sum + ore.seconds, 0) };
}

/** 材料的单价：精炼来的按摊到的矿钱和税，直接买的按市价，按数量平均 */
export function refinedPrices(plan: ResolvedPlan, prices: ReadonlyMap<number, number>, mix: RefiningMix | undefined): ReadonlyMap<number, number> {
  if (!mix?.ores.length) return prices;
  const result = new Map(prices);
  for (const { typeID, used, unitCost } of mix.minerals.values()) {
    const all = plan.leaves.get(typeID) ?? 0;
    if (used > 0 && all > 0) result.set(typeID, prices.get(typeID)! + ((unitCost - prices.get(typeID)!) * used) / all);
  }
  return result;
}

/** 精炼多出来的矿物占了多少钱 */
export const refiningLeft = (mix: RefiningMix | undefined, freight?: Pick<FreightCosts, 'refined'>): (SurplusCost & { goods: number })[] =>
  mix?.ores.length
    ? [...mix.minerals.values()]
        .filter((mineral) => mineral.left > 0)
        .map(({ typeID, left, unitCost }) => ({ typeID, quantity: left, goods: left * unitCost, cost: left * unitCost + (freight?.refined?.get(typeID) ?? 0) }))
    : [];
