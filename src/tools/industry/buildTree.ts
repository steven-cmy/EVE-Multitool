import { materialQuantity } from './manufacturing';

/**
 * 多级制造树（纯函数）。
 *
 * 规则（与方案 I3 一致）：
 * - 每个节点默认"直接买"；有蓝图且未被标记 buy 时展开成子节点；
 * - 子节点默认 ME10/TE20（由 options.me 控制，反应节点不用 ME/TE）；
 * - 最多展开 `depthLimit` 层（默认 6），`visited` 防成环；
 * - 中间产物有剩余时只显示 "多余 N"，不抵扣；
 * - 采购清单把所有叶子按类型合并。
 */

export interface TreeBlueprint {
  blueprintTypeID: number;
  productTypeID: number;
  activity: 'manufacturing' | 'reaction';
  outputQuantity: number;
  materials: { typeID: number; quantity: number }[];
  timeSeconds: number;
}

export interface BuildTreeOptions {
  rootTypeID: number;
  runs: number;
  /** key = 产物 typeID，同一产物多张蓝图时取 blueprintTypeID 最小的 */
  blueprints: Map<number, TreeBlueprint[]>;
  /** 叶子材料单价（市场价或 adjusted price 都可以） */
  prices: Map<number, number>;
  /** 强制某个产物买或造；默认有蓝图就造 */
  selection?: Map<number, 'buy' | 'build'>;
  me?: number;
  te?: number;
  depthLimit?: number;
  /** 节点加工费回调（EIV, runs）；不传则为 0 */
  jobCost?: (eiv: number, runs: number) => number;
}

export interface BuildNode {
  typeID: number;
  quantity: number;
  runs: number;
  produced: number;
  extra: number;
  leaf: boolean;
  blueprintTypeID?: number;
  cost: number;
  children: BuildNode[];
}

export interface PurchaseEntry {
  typeID: number;
  quantity: number;
  cost: number;
}

export interface BuildTreeResult {
  root: BuildNode;
  purchases: PurchaseEntry[];
  totalCost: number;
}

const pickBlueprint = (
  blueprints: Map<number, TreeBlueprint[]>,
  typeID: number,
): TreeBlueprint | undefined => {
  const options = blueprints.get(typeID);
  if (!options || options.length === 0) {
    return undefined;
  }
  return [...options].sort((a, b) => a.blueprintTypeID - b.blueprintTypeID)[0];
};

const expand = (
  options: BuildTreeOptions,
  typeID: number,
  quantity: number,
  depth: number,
  visited: Set<number>,
): BuildNode => {
  const price = options.prices.get(typeID) ?? 0;
  const blueprint = pickBlueprint(options.blueprints, typeID);
  const depthLimit = options.depthLimit ?? 6;
  const forced = options.selection?.get(typeID);

  const canBuild =
    Boolean(blueprint) &&
    forced !== 'buy' &&
    depth < depthLimit &&
    !visited.has(typeID);

  if (!blueprint || !canBuild) {
    return {
      typeID,
      quantity,
      runs: 0,
      produced: quantity,
      extra: 0,
      leaf: true,
      cost: quantity * price,
      children: [],
    };
  }

  const outputQuantity = Math.max(1, blueprint.outputQuantity);
  const runs = Math.ceil(quantity / outputQuantity);
  const produced = runs * outputQuantity;
  const me = blueprint.activity === 'reaction' ? 0 : (options.me ?? 10);

  const nextVisited = new Set(visited);
  nextVisited.add(typeID);

  const children = blueprint.materials.map((material) =>
    expand(
      options,
      material.typeID,
      materialQuantity(material.quantity, runs, me, 1),
      depth + 1,
      nextVisited,
    ),
  );

  const materialsCost = children.reduce((sum, child) => sum + child.cost, 0);
  const baseMaterialsCost = blueprint.materials.reduce(
    (sum, material) => sum + material.quantity * runs * (options.prices.get(material.typeID) ?? 0),
    0,
  );
  const job = options.jobCost ? options.jobCost(baseMaterialsCost, runs) : 0;

  return {
    typeID,
    quantity,
    runs,
    produced,
    extra: produced - quantity,
    leaf: false,
    blueprintTypeID: blueprint.blueprintTypeID,
    cost: materialsCost + job,
    children,
  };
};

const collectLeaves = (node: BuildNode, into: Map<number, PurchaseEntry>) => {
  if (node.leaf) {
    const existing = into.get(node.typeID);
    if (existing) {
      existing.quantity += node.quantity;
      existing.cost += node.cost;
    } else {
      into.set(node.typeID, { typeID: node.typeID, quantity: node.quantity, cost: node.cost });
    }
    return;
  }
  for (const child of node.children) {
    collectLeaves(child, into);
  }
};

export function buildTree(options: BuildTreeOptions): BuildTreeResult {
  const root = expand(options, options.rootTypeID, options.runs, 0, new Set());
  const collected = new Map<number, PurchaseEntry>();
  collectLeaves(root, collected);
  const purchases = [...collected.values()].sort((a, b) => b.cost - a.cost);

  return {
    root,
    purchases,
    totalCost: purchases.reduce((sum, entry) => sum + entry.cost, 0),
  };
}

/** 把采购清单格式化成 F8 能识别的 "名称 x 数量"（名称由调用方补） */
export const formatPurchaseLine = (name: string, quantity: number): string =>
  `${name} x ${quantity}`;
