/**
 * 囤货：做完一份计划多出来的东西，按地点、数量和当初花的钱记下来，后面的计划先用它。
 *
 *  - 同一地点的同一种物品合成一条，成本按平均算：拿走一部分，剩下的单价不变；
 *  - 不知道成本的留空，用到时按现在的市场价估，不按 0 算；
 *  - 计划开始执行时才真的拿走，规划时只是算进去。
 */
import { inventionMaterials, type InventionUse } from './chain';
import type { Stock } from './library';
import type { PlanNode, ResolvedPlan } from './resolve';

export interface PileItem {
  /** 星系 */
  place: number;
  typeID: number;
  quantity: number;
  /** 这些一共花了多少；不知道就没有 */
  cost?: number;
}

const EPSILON = 1e-6;
const sameItem = (a: Pick<PileItem, 'place' | 'typeID'>, b: Pick<PileItem, 'place' | 'typeID'>) => a.place === b.place && a.typeID === b.typeID;
export const unitCostOf = (item: PileItem): number | undefined => (item.cost === undefined ? undefined : item.cost / item.quantity);

export function parsePile(raw: unknown): PileItem[] {
  const items: PileItem[] = [];
  for (const entry of Array.isArray(raw) ? raw : []) {
    const v = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    const [place, typeID, quantity, cost] = [Number(v.place), Number(v.typeID), Number(v.quantity), v.cost];
    if (!Number.isInteger(place) || place <= 0 || !Number.isInteger(typeID) || typeID <= 0 || !Number.isFinite(quantity) || quantity < 1) continue;
    if (items.some((item) => sameItem(item, { place, typeID }))) continue;
    items.push({ place, typeID, quantity: Math.floor(quantity), cost: typeof cost === 'number' && Number.isFinite(cost) && cost >= 0 ? cost : undefined });
  }
  return items;
}

/** 放进去：和原来的合在一起；有一边不知道成本，合起来也不知道 */
export function deposit(pile: readonly PileItem[], added: readonly PileItem[]): PileItem[] {
  const next = pile.map((item) => ({ ...item }));
  for (const item of added) {
    const quantity = Math.floor(item.quantity + EPSILON);
    if (quantity < 1) continue;
    const cost = item.cost !== undefined && Number.isFinite(item.cost) ? item.cost : undefined;
    const existing = next.find((entry) => sameItem(entry, item));
    if (!existing) next.push({ place: item.place, typeID: item.typeID, quantity, cost });
    else {
      existing.cost = existing.cost === undefined || cost === undefined ? undefined : existing.cost + cost;
      existing.quantity += quantity;
    }
  }
  return next;
}

/** 拿走：成本按平均算 */
export function withdraw(pile: readonly PileItem[], wanted: readonly Pick<PileItem, 'place' | 'typeID' | 'quantity'>[]): PileItem[] {
  return pile.flatMap((item) => {
    const out = wanted.reduce((sum, entry) => sum + (sameItem(entry, item) ? entry.quantity : 0), 0);
    const quantity = item.quantity - Math.ceil(out - EPSILON);
    if (quantity < 1) return [];
    return [{ ...item, quantity, cost: item.cost === undefined ? undefined : (item.cost * quantity) / item.quantity }];
  });
}

/** 直接改一条；数量不到 1 就是删掉 */
export function setPileItem(pile: readonly PileItem[], item: PileItem): PileItem[] {
  if (item.quantity < 1) return pile.filter((entry) => !sameItem(entry, item));
  if (!pile.some((entry) => sameItem(entry, item))) return deposit(pile, [item]);
  return pile.map((entry) => (sameItem(entry, item) ? { ...item, quantity: Math.floor(item.quantity) } : entry));
}

/**
 * 库存加上囤货。角色资产里已经包含囤的那些货，两边取多的，不相加。
 */
export function stockWithPile(stock: Readonly<Stock> | undefined, assets: Readonly<Stock>, pile: ReadonlyMap<number, number>): Stock | undefined {
  if (!pile.size) return stock;
  const result: Stock = { ...stock };
  for (const [typeID, quantity] of pile) {
    const seen = assets[typeID] ?? 0;
    result[typeID] = (result[typeID] ?? 0) + Math.max(0, quantity - seen);
  }
  return result;
}

/** 计划用掉的囤货 */
export interface PileUse {
  place: number;
  /** 抵掉的材料和组件 */
  quantity: ReadonlyMap<number, number>;
  /** 抵掉的发明材料 */
  science: ReadonlyMap<number, number>;
  /** 单价：入库成本，不知道的按市场价 */
  unit: ReadonlyMap<number, number>;
  /** 每个从囤货地点运过来的运费 */
  freight: ReadonlyMap<number, number>;
}

/** 一共用掉多少，两种用途合在一起 */
export const pileTotal = (use: PileUse): Map<number, number> => {
  const total = new Map(use.quantity);
  for (const [typeID, quantity] of use.science) total.set(typeID, (total.get(typeID) ?? 0) + quantity);
  return total;
};

/** 库存抵掉的部分先算囤货的，不够才算别的库存 */
export function pileUse(plan: ResolvedPlan, place: number, items: readonly PileItem[], prices: ReadonlyMap<number, number>): PileUse | undefined {
  const quantity = new Map<number, number>();
  const science = new Map<number, number>();
  const unit = new Map<number, number>();
  for (const item of items) {
    if (item.place !== place) continue;
    let left = item.quantity;
    const node = Math.min(left, plan.nodes.get(item.typeID)?.fromStock ?? 0);
    left -= node;
    const covered = Math.min(left, plan.inventions.reduce((sum, use) => sum + (use.covered?.get(item.typeID) ?? 0), 0));
    if (node > 0) quantity.set(item.typeID, node);
    if (covered > 0) science.set(item.typeID, covered);
    if (node > 0 || covered > 0) unit.set(item.typeID, unitCostOf(item) ?? prices.get(item.typeID) ?? Number.NaN);
  }
  return unit.size ? { place, quantity, science, unit, freight: new Map() } : undefined;
}

/** 从囤货地点运到生产地点的运费摊到每一个上 */
export function withPileFreight(use: PileUse | undefined, freight: ReadonlyMap<number, number> | undefined): PileUse | undefined {
  if (!use || !freight?.size) return use;
  const each = new Map<number, number>();
  for (const [typeID, quantity] of pileTotal(use)) if (freight.has(typeID)) each.set(typeID, freight.get(typeID)! / quantity);
  return { ...use, freight: each };
}

export interface PileSpend {
  cost: number;
  freight: number;
}
const NOTHING: PileSpend = { cost: 0, freight: 0 };

/** 一种材料或组件里，囤货抵掉的部分花了多少 */
export function nodeSpend(node: PlanNode, pile: PileUse | undefined): PileSpend {
  const quantity = pile?.quantity.get(node.typeID) ?? 0;
  return quantity > 0 ? { cost: quantity * pile!.unit.get(node.typeID)!, freight: quantity * (pile!.freight.get(node.typeID) ?? 0) } : NOTHING;
}

/** 发明材料由囤货抵掉时，成本从市场价换成囤货的成本，差多少 */
export function scienceSpend(use: InventionUse, prices: ReadonlyMap<number, number>, pile: PileUse | undefined): PileSpend {
  if (!pile?.science.size || !use.covered?.size) return NOTHING;
  const total = { cost: 0, freight: 0 };
  for (const material of inventionMaterials({ ...use, covered: undefined })) {
    const covered = use.covered.get(material.typeID) ?? 0;
    const unit = pile.science.has(material.typeID) ? pile.unit.get(material.typeID) : undefined;
    if (!covered || unit === undefined) continue;
    // 发明的成本按期望次数算，不取整
    const each = use.datacores.find((core) => core.typeID === material.typeID)?.quantity ?? 1;
    total.cost += each * use.attempts * (covered / material.quantity) * (unit - (prices.get(material.typeID) ?? Number.NaN));
    total.freight += covered * (pile.freight.get(material.typeID) ?? 0);
  }
  return total;
}
