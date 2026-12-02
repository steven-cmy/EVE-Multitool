/**
 * 配方链计算（纯函数，价格由调用方传入固定 Map，不触网）。
 *
 * 稳态模型：目标产物按“每小时 N 个”需求，沿配方往下推每一层每小时的需求量。
 * 一个配方一个周期产 q 个，工厂每小时跑 3600/cycleTime 个周期，所以
 *   周期/小时 = 需求/小时 ÷ q，输入/小时 = 周期/小时 × 输入数量，工厂数 = 周期/小时 × cycleTime/3600。
 * 同一物品被多处用到时需求相加（图是有向无环的）。工厂数给小数（精确）和向上取整（实际要建几座）。
 */
import { facilityOfTier, FACILITY_LOAD, outputPerHour, type FacilityKind, type PiGraph, type Schematic, type Tier } from './graph';
import { exportFeePerUnit, importFeePerUnit, type TaxSettings } from './tax';

/** make：自己生产（P0 即自己提取）；buy：从市场买来运进殖民地 */
export type Mode = 'make' | 'buy';

export interface PlanInput {
  graph: PiGraph;
  target: number;
  /** 目标产物每小时数量 */
  ratePerHour: number;
  /** 各物品的买 / 自产选择；没写的默认自产（P0 默认提取）。目标本身总是自产 */
  modes?: ReadonlyMap<number, Mode>;
  /** 自产的中间品是否在别的星球做、需要出口 + 进口（缴两次税）；没写的用 `shippedFrom` 层级及以上 */
  shipped?: ReadonlySet<number>;
  /** 价格（ISK / 个）：买中间品的价格和最终产物的卖价；缺失的物品算不出价值 */
  prices: ReadonlyMap<number, number>;
  tax: TaxSettings;
  /** 卖出最终产物时要不要缴出口税 */
  exportTarget?: boolean;
}

export interface PlanNode {
  typeID: number;
  tier: Tier;
  mode: Mode;
  /** 每小时需要的数量 */
  perHour: number;
  schematic?: Schematic;
  /** 自产时每小时跑几个周期、需要几座工厂（小数） */
  cyclesPerHour: number;
  factories: number;
  factoriesCeil: number;
  facility?: FacilityKind;
  /** 买入时每小时花费（含进口税之前）；自产或没价格为 0 */
  purchaseCost: number;
  /** 本节点每小时缴的进出口税 */
  taxCost: number;
  /** 买入但没有价格 */
  missingPrice: boolean;
}

export interface Plan {
  target: number;
  ratePerHour: number;
  /** 按层级从高到低、同层按 typeID 排序 */
  nodes: PlanNode[];
  /** 每个工厂种类需要的座数（向上取整） */
  facilities: Record<FacilityKind, number>;
  /** 需要提取的 P0（每小时数量）；买入的 P0 不在里面 */
  rawPerHour: Map<number, number>;
  revenue: number | undefined;
  purchaseCost: number;
  taxCost: number;
  /** 利润 / 小时 = 收入 − 买入 − 税；目标没有价格时为 undefined */
  profit: number | undefined;
  missingPrices: number[];
}

/** 默认哪些自产中间品要出口 + 进口：P2 及以上（P0 提取与 P1 加工通常在同一颗行星） */
export const DEFAULT_SHIPPED_FROM: Tier = 2;

export function defaultShipped(graph: PiGraph, target: number): Set<number> {
  return new Set(
    [...graph.tier].filter(([typeID, tier]) => tier >= DEFAULT_SHIPPED_FROM && typeID !== target).map(([typeID]) => typeID),
  );
}

export function planChain(input: PlanInput): Plan {
  const { graph, target, ratePerHour, prices, tax } = input;
  const modes = input.modes ?? new Map();
  const shipped = input.shipped ?? defaultShipped(graph, target);
  const demand = new Map<number, number>([[target, ratePerHour]]);
  const nodes: PlanNode[] = [];

  const reachable = new Set<number>();
  const collect = (typeID: number) => {
    if (reachable.has(typeID)) return;
    reachable.add(typeID);
    for (const part of graph.byOutput.get(typeID)?.inputs ?? []) collect(part.typeID);
  };
  collect(target);
  // 按层级从高到低处理：高层的需求都累加完才轮到低层
  const order = [...reachable].sort((a, b) => (graph.tier.get(b) ?? 0) - (graph.tier.get(a) ?? 0) || a - b);

  const rawPerHour = new Map<number, number>();
  const facilities: Record<FacilityKind, number> = { basic: 0, advanced: 0, highTech: 0 };
  const missing = new Set<number>();
  let purchaseCost = 0;
  let taxCost = 0;

  for (const typeID of order) {
    const tier = (graph.tier.get(typeID) ?? 0) as Tier;
    const perHour = demand.get(typeID) ?? 0;
    const schematic = graph.byOutput.get(typeID);
    const mode: Mode = typeID === target ? 'make' : (modes.get(typeID) ?? 'make');
    let cyclesPerHour = 0;
    let factories = 0;
    let buyCost = 0;
    let nodeTax = 0;
    let missingPrice = false;

    if (mode === 'buy') {
      const price = prices.get(typeID);
      if (price === undefined || !(price > 0)) {
        missingPrice = true;
        missing.add(typeID);
      } else {
        buyCost = perHour * price;
      }
      nodeTax = perHour * importFeePerUnit(tier, tax);
    } else if (schematic) {
      cyclesPerHour = perHour / schematic.output.quantity;
      factories = (cyclesPerHour * schematic.cycleTime) / 3600;
      for (const part of schematic.inputs) {
        demand.set(part.typeID, (demand.get(part.typeID) ?? 0) + cyclesPerHour * part.quantity);
      }
      if (shipped.has(typeID)) nodeTax = perHour * (exportFeePerUnit(tier, tax) + importFeePerUnit(tier, tax));
    } else {
      // P0 自己提取
      rawPerHour.set(typeID, perHour);
    }

    const factoriesCeil = Math.ceil(factories - 1e-9);
    const facility = facilityOfTier(tier);
    if (facility && mode === 'make') facilities[facility] += factoriesCeil;
    purchaseCost += buyCost;
    taxCost += nodeTax;
    nodes.push({
      typeID,
      tier,
      mode,
      perHour,
      schematic,
      cyclesPerHour,
      factories,
      factoriesCeil,
      facility,
      purchaseCost: buyCost,
      taxCost: nodeTax,
      missingPrice,
    });
  }

  const targetTier = (graph.tier.get(target) ?? 0) as Tier;
  if (input.exportTarget !== false) taxCost += ratePerHour * exportFeePerUnit(targetTier, tax);
  const targetPrice = prices.get(target);
  const revenue = targetPrice !== undefined && targetPrice > 0 ? ratePerHour * targetPrice : undefined;
  return {
    target,
    ratePerHour,
    nodes,
    facilities,
    rawPerHour,
    revenue,
    purchaseCost,
    taxCost,
    profit: revenue === undefined ? undefined : revenue - purchaseCost - taxCost,
    missingPrices: [...missing],
  };
}

export interface Recommendation {
  mode: Mode;
  /** 买一个的成本（含进口税）；没价格为 undefined */
  buyCost: number | undefined;
  /** 自产一个的成本（输入按各自最优获取方式，含需要时的进出口税）；P0 为提取的估值 */
  makeCost: number;
}

/**
 * 买 vs 自产的最优推荐：自底向上，每个物品取 min(买, 自产)。
 * 自产成本 = Σ 输入数量 × 该输入的最优成本 ÷ 产出数量 +（该物品要出口进口时的税）；
 * P0 自产（提取）成本 = rawValue（默认 0：只算时间 / 殖民地容量，不算机会成本；可填 P0 市价）。
 * 没有价格的物品不能买，只能自产。
 */
export function recommendModes(input: {
  graph: PiGraph;
  target: number;
  prices: ReadonlyMap<number, number>;
  tax: TaxSettings;
  shipped?: ReadonlySet<number>;
  /** 自己提取 1 个 P0 的估值 */
  rawValue?: (typeID: number) => number;
}): Map<number, Recommendation> {
  const { graph, prices, tax } = input;
  const shipped = input.shipped ?? defaultShipped(graph, input.target);
  const rawValue = input.rawValue ?? (() => 0);
  const result = new Map<number, Recommendation>();
  const best = (typeID: number): number => {
    const known = result.get(typeID);
    if (known) return known.mode === 'buy' ? known.buyCost! : known.makeCost;
    const tier = (graph.tier.get(typeID) ?? 0) as Tier;
    const schematic = graph.byOutput.get(typeID);
    const price = prices.get(typeID);
    const buyCost = price !== undefined && price > 0 ? price + importFeePerUnit(tier, tax) : undefined;
    let makeCost: number;
    if (!schematic) {
      makeCost = rawValue(typeID);
    } else {
      makeCost =
        schematic.inputs.reduce((sum, part) => sum + part.quantity * best(part.typeID), 0) / schematic.output.quantity;
      if (shipped.has(typeID)) makeCost += exportFeePerUnit(tier, tax) + importFeePerUnit(tier, tax);
    }
    const mode: Mode = buyCost !== undefined && buyCost < makeCost ? 'buy' : 'make';
    result.set(typeID, { mode, buyCost, makeCost });
    return mode === 'buy' ? buyCost! : makeCost;
  };
  best(input.target);
  return result;
}

/** 从推荐里取出需要“买”的物品 → 方便直接作为 planChain 的 modes（目标本身不算） */
export const modesFromRecommendation = (
  recommendation: ReadonlyMap<number, Recommendation>,
  target: number,
): Map<number, Mode> =>
  new Map([...recommendation].filter(([typeID]) => typeID !== target).map(([typeID, rec]) => [typeID, rec.mode]));

/** 一座工厂满负荷每小时的目标产出，用来给“每小时数量”一个合理默认值 */
export const defaultRate = (graph: PiGraph, target: number): number => {
  const schematic = graph.byOutput.get(target);
  return schematic ? outputPerHour(schematic) : 0;
};

export { FACILITY_LOAD };
