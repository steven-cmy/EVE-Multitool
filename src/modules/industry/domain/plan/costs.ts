/**
 * 逐级造价：自己造的物品不用市场价，而用「整批成本 ÷ 整批产量」当单价，再带进上一级的材料里。
 *
 * 整批成本 = 材料（买的按市场价，自己造的按它的单位造价）+ 任务费 + 发明 / 买 BPC 的费用。
 * 一批造得比需要的多时，多出来的部分按单位造价单独列成余料，不算进成品的成本。
 * 有运费时，买来的材料加上运到生产地点的运费；在两个生产地点之间搬的组件，运费算到用它的那一步。
 * 价格不全时结果是 NaN，界面显示成“—”，不按 0 算。
 */
import { blueprintCost } from './blueprints';
import { inventionTotalCost } from './chain';
import type { FreightCosts } from './freight';
import type { PlanNode, ResolvedPlan } from './resolve';
import { nodeSpend, scienceSpend, type PileUse } from './stockpile';

export interface SurplusCost {
  typeID: number;
  quantity: number;
  cost: number;
}

export interface PlanCosts {
  /** typeID → 单价：买的是市场价，自产的是手填单价，自己造的是单位造价；库存里的材料也按这个单价估 */
  units: Map<number, number>;
  /** 单价加上运到要用它的地方的运费；没有运费时和 units 一样 */
  landed: Map<number, number>;
  surplus: SurplusCost[];
  /** 余料占用的实际花费（库存抵扣的材料不花钱，囤货按入库成本） */
  surplusCost: number;
}

export function planCosts(plan: ResolvedPlan, prices: ReadonlyMap<number, number>, freight?: Pick<FreightCosts, 'unit' | 'science'>, pile?: PileUse): PlanCosts {
  const units = new Map<number, number>();
  const landed = new Map<number, number>();
  const carry = (typeID: number) => freight?.unit.get(typeID) ?? 0;
  const fromPile = (node: PlanNode) => {
    const spend = nodeSpend(node, pile);
    return spend.cost + spend.freight;
  };
  /** 每用掉一个实际花的钱：由库存抵扣的部分不花钱，囤货按入库成本 */
  const spent = new Map<number, number>();
  const surplus: SurplusCost[] = [];
  let surplusCost = 0;

  for (const node of plan.nodes.values()) {
    if (node.method === 'build' && node.runs > 0) continue;
    const unit = node.self?.unitCost ?? prices.get(node.typeID) ?? Number.NaN;
    const bought = node.method === 'buy' ? node.demand - node.fromStock : 0;
    units.set(node.typeID, unit);
    landed.set(node.typeID, unit + carry(node.typeID));
    spent.set(node.typeID, ((bought > 0 ? (unit + carry(node.typeID)) * bought : 0) + fromPile(node)) / node.demand);
  }

  // order 是父节点在前，倒过来就是材料先算好
  for (const typeID of [...plan.order].reverse()) {
    const node = plan.nodes.get(typeID);
    if (!node || node.runs === 0) continue;
    const fees =
      (node.jobPlan?.jobCost ?? 0) +
      blueprintCost(node) +
      (freight?.science.get(typeID) ?? 0) +
      (node.invention ? inventionCostOrNaN(node.invention, prices) : 0);
    const batch = (table: ReadonlyMap<number, number>) =>
      node.materials.reduce((sum, material) => sum + material.quantity * (table.get(material.typeID) ?? Number.NaN), fees);
    const covered = node.invention ? scienceSpend(node.invention, prices, pile) : undefined;
    units.set(typeID, batch(landed) / node.produced);
    landed.set(typeID, units.get(typeID)! + carry(typeID));
    const spentEach = (batch(spent) + (covered ? covered.cost + covered.freight : 0)) / node.produced;
    spent.set(typeID, ((spentEach + carry(typeID)) * (node.demand - node.fromStock) + fromPile(node)) / node.demand);
    if (node.surplus > 0) {
      const cost = spentEach * node.surplus;
      surplus.push({ typeID, quantity: node.surplus, cost });
      surplusCost += cost;
    }
  }
  return { units, landed, surplus: surplus.reverse(), surplusCost };
}

export function inventionCostOrNaN(use: Parameters<typeof inventionTotalCost>[0], prices: ReadonlyMap<number, number>): number {
  const total = inventionTotalCost(use, (typeID) => prices.get(typeID));
  return total.missing.length > 0 ? Number.NaN : total.cost;
}
