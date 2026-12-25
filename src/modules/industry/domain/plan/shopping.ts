import { inventionMaterials } from './chain';
import { boughtOre, type RefiningMix } from './refining';
import type { ResolvedPlan } from './resolve';

export interface ShoppingLine {
  typeID: number;
  quantity: number;
  unitPrice?: number;
  cost?: number;
  /** 发明消耗的数据核心 / 解码器：期望值向上取整 */
  expected?: boolean;
  /** 买入的图纸：单价是手填的或合同价，不走市场价 */
  bpc?: boolean;
  /** 图纸是原版：能一直用，不算成本 */
  original?: boolean;
  /** 拷贝每张几个流程 */
  runs?: number;
  /** 买来精炼的压缩矿 */
  ore?: boolean;
}

/**
 * 采购清单：买入的叶子（自产的不列）加上发明用的数据核心与解码器（期望数量，已向上取整）。
 * 同一物品合并，按金额从高到低；缺价格的排在最后。
 */
export function shoppingLines(plan: ResolvedPlan, prices: ReadonlyMap<number, number>, onHand?: ReadonlyMap<number, number>, refining?: RefiningMix): ShoppingLine[] {
  const quantities = new Map<number, ShoppingLine>();
  const add = (typeID: number, quantity: number, expected: boolean) => {
    if (quantity <= 0) return;
    const line = quantities.get(typeID) ?? { typeID, quantity: 0 };
    line.quantity += quantity;
    if (expected) line.expected = true;
    quantities.set(typeID, line);
  };
  for (const [typeID, quantity] of plan.leaves) {
    if (plan.nodes.get(typeID)?.self) continue;
    add(typeID, Math.ceil(quantity - (refining?.minerals.get(typeID)?.used ?? 0) - 1e-6), false);
  }
  for (const ore of refining?.ores ?? []) {
    add(ore.typeID, boughtOre(ore), false);
    if (quantities.has(ore.typeID)) quantities.get(ore.typeID)!.ore = true;
  }
  for (const use of plan.inventions) {
    for (const material of inventionMaterials(use)) add(material.typeID, material.quantity, true);
  }
  const bpcLines: ShoppingLine[] = [];
  /** 同一种拷贝几处要买的合成一行 */
  const addCopies = (typeID: number, quantity: number, unitPrice: number, runs: number) => {
    const same = bpcLines.find((line) => line.typeID === typeID && !line.original);
    const cost = (same ? (same.cost ?? Number.NaN) : 0) + quantity * unitPrice;
    const total = (same?.quantity ?? 0) + quantity;
    const line: ShoppingLine = { typeID, quantity: total, runs: Math.max(runs, same?.runs ?? 0), bpc: true, ...(Number.isFinite(cost) ? { unitPrice: cost / total, cost } : {}) };
    if (same) bpcLines.splice(bpcLines.indexOf(same), 1, line);
    else bpcLines.push(line);
  };
  for (const node of plan.nodes.values()) {
    if (node.bpcPurchase && node.recipe && node.bpcPurchase.count > 0) {
      addCopies(node.recipe.blueprintTypeID, node.bpcPurchase.count, node.bpcPurchase.unitPrice, node.bpcPurchase.runs);
    }
    if (node.original && node.original.price !== 0 && node.recipe) {
      const { price } = node.original;
      bpcLines.push({ typeID: node.recipe.blueprintTypeID, quantity: 1, bpc: true, original: true, ...(Number.isFinite(price) ? { unitPrice: price, cost: price } : {}) });
    }
  }
  for (const use of plan.inventions) {
    if (use.option.t1 === 'buy' && Number.isFinite(use.attempts)) {
      const quantity = Math.ceil(Math.round(Math.max(0, use.attempts - (onHand?.get(use.source.t1BlueprintTypeID) ?? 0)) * 100) / 100);
      if (quantity > 0) addCopies(use.source.t1BlueprintTypeID, quantity, Math.max(0, use.option.t1Price ?? Number.NaN), 1);
    }
  }
  const lines = [...quantities.values()];
  for (const line of lines) {
    const price = prices.get(line.typeID);
    if (price !== undefined) {
      line.unitPrice = price;
      line.cost = line.quantity * price;
    }
  }
  return [...lines, ...bpcLines].sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1) || a.typeID - b.typeID);
}
