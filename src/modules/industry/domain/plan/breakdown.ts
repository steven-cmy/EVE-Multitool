/**
 * 成本构成：把花掉的钱按「材料 / 任务费 / 发明和拷贝 / 海关税 / 运费」分开，逐层往上汇总时保留分类。
 *
 * 口径和 costs.ts 一致：按实际花费（库存抵扣的不花钱），余料占用的部分不算进成品，
 * 所以整份计划各类之和 = 汇总里的成品成本。价格不全的那一类是 NaN，界面显示成“—”。
 */
import { blueprintCost } from './blueprints';
import { inventionCostOrNaN } from './costs';
import type { FreightCosts } from './freight';
import type { PlanSummary } from './profit';
import type { PlanNode, ResolvedPlan } from './resolve';
import { nodeSpend, scienceSpend, type PileUse } from './stockpile';

export const COST_KINDS = ['material', 'job', 'science', 'customs', 'freight'] as const;
export type CostKind = (typeof COST_KINDS)[number];
export type CostParts = Record<CostKind, number>;

/** 花在哪一种物品上：材料是买的那种，任务费和发明是造的那种，运费是运的那种 */
export interface CostLine {
  kind: CostKind;
  typeID: number;
  cost: number;
}

/** 组成某个物品的一项：它的一种直接材料，或它自己的任务（own） */
export interface CostComponent {
  typeID: number;
  own: boolean;
  parts: CostParts;
  total: number;
}

export interface CostBreakdown {
  /** 整份计划，或一种组件在计划里的全部用量 */
  of: (typeID?: number) => { parts: CostParts; total: number; lines: CostLine[]; components: CostComponent[] };
  /** 每用一个实际花的钱 */
  unit: (typeID: number) => number;
}

type Key = `${CostKind}:${number}`;
type Lines = Map<Key, number>;

const add = (into: Lines, from: Lines | undefined, times: number) => {
  for (const [key, cost] of from ?? []) into.set(key, (into.get(key) ?? 0) + cost * times);
};
const toLines = (lines: Lines): CostLine[] =>
  [...lines]
    .map(([key, cost]) => {
      const [kind, id] = key.split(':') as [CostKind, string];
      return { kind, typeID: Number(id), cost };
    })
    .filter((line) => line.cost !== 0)
    .sort((a, b) => (Number.isNaN(b.cost) ? 1 : Number.isNaN(a.cost) ? -1 : b.cost - a.cost));
const toParts = (lines: Lines): CostParts => {
  const parts: CostParts = { material: 0, job: 0, science: 0, customs: 0, freight: 0 };
  for (const [key, cost] of lines) parts[key.split(':')[0] as CostKind] += cost;
  return parts;
};
export const partsTotal = (parts: CostParts): number => COST_KINDS.reduce((sum, kind) => sum + parts[kind], 0);

export function costBreakdown(plan: ResolvedPlan, prices: ReadonlyMap<number, number>, freight?: Pick<FreightCosts, 'unit' | 'science'>, pile?: PileUse): CostBreakdown {
  const carry = (typeID: number) => freight?.unit.get(typeID) ?? 0;
  /** 每用掉一个里，由囤货抵掉的部分 */
  const fromPile = (node: PlanNode): Lines => {
    const { cost, freight: carried } = nodeSpend(node, pile);
    return new Map<Key, number>([
      [`material:${node.typeID}`, cost / node.demand],
      [`freight:${node.typeID}`, carried / node.demand],
    ]);
  };
  /** 每用掉一个的花费明细 */
  const spent = new Map<number, Lines>();
  /** 自己造的：每造一个，自己的任务费和发明费 */
  const own = new Map<number, Lines>();

  for (const node of plan.nodes.values()) {
    if (node.method === 'build' && node.runs > 0) continue;
    const bought = node.method === 'buy' ? node.demand - node.fromStock : 0;
    const unit = node.self?.unitCost ?? prices.get(node.typeID) ?? Number.NaN;
    spent.set(node.typeID, 
      new Map<Key, number>(
        bought > 0
          ? [
              [`material:${node.typeID}`, (unit * bought) / node.demand],
              [`freight:${node.typeID}`, (carry(node.typeID) * bought) / node.demand],
            ]
          : [],
      ),
    );
    if (pile) add(spent.get(node.typeID)!, fromPile(node), 1);
  }
  for (const typeID of [...plan.order].reverse()) {
    const node = plan.nodes.get(typeID);
    if (!node || node.runs === 0) continue;
    const covered = node.invention ? scienceSpend(node.invention, prices, pile) : { cost: 0, freight: 0 };
    const mine: Lines = new Map<Key, number>([
      [`${node.recipe?.kind === 'planetary' ? 'customs' : 'job'}:${typeID}`, (node.jobPlan?.jobCost ?? 0) / node.produced],
      [
        `science:${typeID}`,
        (blueprintCost(node) + (node.invention ? inventionCostOrNaN(node.invention, prices) : 0) + covered.cost) / node.produced,
      ],
      [`freight:${typeID}`, ((freight?.science.get(typeID) ?? 0) + covered.freight) / node.produced],
    ]);
    own.set(typeID, mine);
    const share = (node.demand - node.fromStock) / node.demand;
    const lines: Lines = new Map();
    add(lines, mine, share);
    for (const material of node.materials) add(lines, spent.get(material.typeID), (material.quantity / node.produced) * share);
    add(lines, new Map<Key, number>([[`freight:${typeID}`, carry(typeID)]]), share);
    if (pile) add(lines, fromPile(node), 1);
    spent.set(typeID, lines);
  }

  const of: CostBreakdown['of'] = (typeID) => {
    const roots = typeID === undefined ? plan.targets : [{ typeID, quantity: plan.nodes.get(typeID)?.demand ?? 0 }];
    const all: Lines = new Map();
    const components = new Map<string, { typeID: number; own: boolean; lines: Lines }>();
    const component = (id: number, isOwn: boolean, lines: Lines | undefined, times: number) => {
      const key = `${isOwn}:${id}`;
      const entry = components.get(key) ?? { typeID: id, own: isOwn, lines: new Map() as Lines };
      add(entry.lines, lines, times);
      components.set(key, entry);
    };
    for (const root of roots) {
      const node = plan.nodes.get(root.typeID);
      if (!node) continue;
      add(all, spent.get(root.typeID), root.quantity);
      if (node.runs === 0) {
        component(root.typeID, true, spent.get(root.typeID), root.quantity);
        continue;
      }
      const made = root.quantity * ((node.demand - node.fromStock) / node.demand);
      component(root.typeID, true, own.get(root.typeID), made);
      component(root.typeID, true, new Map<Key, number>([[`freight:${root.typeID}`, carry(root.typeID)]]), made);
      if (pile) component(root.typeID, true, fromPile(node), root.quantity);
      for (const material of node.materials) {
        component(material.typeID, false, spent.get(material.typeID), (material.quantity / node.produced) * made);
      }
    }
    const parts = toParts(all);
    return {
      parts,
      total: partsTotal(parts),
      lines: toLines(all),
      components: [...components.values()]
        .map((entry) => {
          const own = toParts(entry.lines);
          return { typeID: entry.typeID, own: entry.own, parts: own, total: partsTotal(own) };
        })
        .filter((entry) => entry.total !== 0)
        .sort((a, b) => (Number.isNaN(b.total) ? 1 : Number.isNaN(a.total) ? -1 : b.total - a.total)),
    };
  };
  return { of, unit: (typeID) => partsTotal(toParts(spent.get(typeID) ?? new Map())) };
}

export type PriceStepKey = CostKind | 'salesTax' | 'brokerFee' | 'freightOut';
export interface PriceSteps {
  /** 售价总额 */
  gross: number;
  /** 从售价里依次扣掉的 */
  steps: { key: PriceStepKey; cost: number }[];
  profit: number;
}

export const PRICE_STEP_KEYS: readonly PriceStepKey[] = [...COST_KINDS, 'salesTax', 'brokerFee', 'freightOut'];

/** 存下来的顺序：不认识的丢掉，没有的按默认顺序补在后面 */
export const priceStepOrder = (saved: unknown): PriceStepKey[] => {
  const known = Array.isArray(saved) ? PRICE_STEP_KEYS.filter((key) => saved.includes(key)).sort((a, b) => saved.indexOf(a) - saved.indexOf(b)) : [];
  return [...known, ...PRICE_STEP_KEYS.filter((key) => !known.includes(key))];
};

/** 把一项挪到另一项的位置 */
export function moveStep(order: readonly PriceStepKey[], key: PriceStepKey, onto: PriceStepKey): PriceStepKey[] {
  const at = order.indexOf(onto);
  const rest = order.filter((name) => name !== key);
  return [...rest.slice(0, at), key, ...rest.slice(at)];
}

/**
 * 选中的几项和保本线比：先放其余的，剩下多少位置给选中的。
 * 售价里要扣的（成本、税费、成品运费）都在条里，所以保本线就是售价。
 */
export function compareSteps(gross: number, steps: PriceSteps['steps'], picked: ReadonlySet<PriceStepKey>) {
  const sum = (list: PriceSteps['steps']) => list.reduce((total, step) => total + step.cost, 0);
  const total = sum(steps.filter((step) => picked.has(step.key)));
  const free = gross - sum(steps.filter((step) => !picked.has(step.key)));
  const room = Math.max(0, free);
  return { total, /** 线内留给它们的 */ room, /** 正数是超出，负数是还剩 */ over: total - room, /** 其余的自己已经超出多少 */ restOver: Math.max(0, -free) };
}

/** 从售价到利润：先扣成品的成本，再扣卖出时的税费和成品运费 */
export function priceSteps(summary: PlanSummary, parts: CostParts): PriceSteps {
  return {
    gross: summary.gross,
    steps: [
      ...COST_KINDS.map((key) => ({ key, cost: parts[key] })),
      { key: 'salesTax' as const, cost: summary.salesTax },
      { key: 'brokerFee' as const, cost: summary.brokerFee },
      { key: 'freightOut' as const, cost: summary.freightOut },
    ].filter((step) => step.cost !== 0),
    profit: summary.profit,
  };
}
