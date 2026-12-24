/**
 * 计划页树状图布局（纯函数）：成品在最右边，材料从左边汇入；同一物品只有一个节点，多处用到就多条连线汇入。
 *
 * 列 = 离成品最远的步数：成品在最右列，它的材料在左边一列，自己造的材料再往左展开一列。
 * 折叠沿用列表的语义：折叠一个节点，它只有这条路径可达的上游就从图里隐藏。
 * 数量口径不在这里算：连线数量直接取自 `resolvePlan` 的节点材料。
 * 启用精炼时，精炼得到的材料左边再接两列：整份计划共用的一个精炼节点，和它要的矿。数量取自精炼的搭配。
 */
import { routeEdge, type RouteBox } from '@/shared/flowRoute';
import { blueprintWays } from './blueprints';
import { inventionMaterials } from './chain';
import type { RefiningMix, RefiningOre } from './refining';
import type { PlanNode, ResolvedPlan } from './resolve';

export type FlowKind = 'buy' | 'planetary' | 'reaction' | 'manufacturing' | 'refine' | 'ore' | 'blueprint' | 'input' | 'copy';

/** 精炼节点的编号。矿用负的物品编号，不和计划里的物品混在一起 */
export const REFINERY = -1;
export const oreKey = (typeID: number): number => -typeID;
/** 图纸节点按产物编号，排在矿的编号之外 */
const BLUEPRINT_BASE = 1e9;
export const blueprintKey = (productTypeID: number): number => -BLUEPRINT_BASE - productTypeID;
/** 发明材料的节点按物品编号，排在图纸之外：和计划里买来的同一种物品分开画 */
const INPUT_BASE = 2e9;
export const inputKey = (typeID: number): number => -INPUT_BASE - typeID;
/** 图纸节点 → 产物；别的节点没有 */
export const blueprintProduct = (key: number): number | undefined => (key < -BLUEPRINT_BASE && key > -INPUT_BASE ? -key - BLUEPRINT_BASE : undefined);

export interface FlowRefining {
  typeID: number;
  node?: undefined;
  /** 矿的节点才有；没有的是精炼节点 */
  ore?: RefiningOre;
  column: number;
  kind: 'refine' | 'ore';
  expandable: boolean;
  expanded: boolean;
  root: false;
  uses: number;
}

/** 图纸：挂在用它的那个物品左边 */
export interface FlowBlueprint {
  typeID: number;
  node?: undefined;
  ore?: undefined;
  product: PlanNode;
  column: number;
  kind: 'blueprint';
  expandable: false;
  expanded: false;
  root: false;
  uses: number;
}

/** 发明要用的东西：成品是图纸拷贝时画在它左边 */
export interface FlowInput {
  typeID: number;
  node?: undefined;
  ore?: undefined;
  input: { typeID: number; quantity: number; /** T1 拷贝：自己拷贝时是任务费，买来时是买价；材料没有，按材料价格算 */ copy?: { cost: number; own: boolean } };
  column: number;
  kind: 'input';
  expandable: false;
  expanded: false;
  root: false;
  uses: number;
}

export type FlowCard = FlowNode | FlowRefining | FlowBlueprint | FlowInput;

export interface FlowNode {
  typeID: number;
  node: PlanNode;
  column: number;
  kind: FlowKind;
  /** 有上游可折叠 / 展开 */
  expandable: boolean;
  expanded: boolean;
  /** 没有被任何可见节点使用：成品 */
  root: boolean;
  /** 被几个可见节点用到 */
  uses: number;
}

export interface FlowEdge {
  /** 输入（线的左端） */
  from: number;
  /** 使用它的节点（线的右端） */
  to: number;
  quantity: number;
}

export interface FlowColumn {
  index: number;
  nodes: FlowCard[];
  /** 本列出现的类别，按 ore → refine → buy → planetary → reaction → manufacturing 排 */
  kinds: FlowKind[];
  /** 本列含成品 */
  hasTarget: boolean;
}

export interface PlanFlow {
  columns: FlowColumn[];
  edges: FlowEdge[];
}

const KIND_ORDER: FlowKind[] = ['input', 'blueprint', 'ore', 'refine', 'buy', 'planetary', 'reaction', 'copy', 'manufacturing'];

export function buildPlanFlow(plan: ResolvedPlan, collapsed: ReadonlySet<number>, mix?: RefiningMix, blueprints = false): PlanFlow {
  const children = (node: PlanNode): PlanNode['materials'] =>
    node.method === 'build' && !collapsed.has(node.typeID) ? node.materials.filter((m) => m.quantity > 0 && plan.nodes.has(m.typeID)) : [];

  const visible = new Set<number>();
  const edges: FlowEdge[] = [];
  const walk = (typeID: number) => {
    if (visible.has(typeID)) return;
    const node = plan.nodes.get(typeID);
    if (!node) return;
    visible.add(typeID);
    for (const child of children(node)) {
      edges.push({ from: child.typeID, to: typeID, quantity: child.quantity });
      walk(child.typeID);
    }
  };
  for (const target of plan.targets) walk(target.typeID);

  // 图纸：每个要开工的物品一张，张数是任务要用的拷贝；原版和库里的算一张
  const products = new Map<number, PlanNode>();
  for (const typeID of blueprints ? [...visible] : []) {
    const node = plan.nodes.get(typeID)!;
    if (node.method !== 'build' || node.runs <= 0 || collapsed.has(typeID) || !node.recipe || !blueprintWays(node.recipe).length) continue;
    const key = blueprintKey(typeID);
    products.set(key, node);
    visible.add(key);
    edges.push({ from: key, to: typeID, quantity: node.bpcPurchase?.count ?? node.copying?.count ?? node.invention?.bpcCount ?? 1 });
  }

  // 成品就是图纸拷贝：它没有往下的组件，画出发明用的 T1 拷贝、数据核心和解码器
  const inputs = new Map<number, FlowInput['input']>();
  for (const { typeID } of plan.targets) {
    const node = plan.nodes.get(typeID);
    const use = node?.recipe?.kind === 'blueprint' ? node.invention : undefined;
    if (!use || !Number.isFinite(use.attempts)) continue;
    const copies = use.option.t1 === 'free' ? [] : [{ typeID: use.source.t1BlueprintTypeID, quantity: use.attempts, copy: { own: use.option.t1 === 'copy', cost: use.attempts * (use.option.t1 === 'copy' ? use.copyFee : (use.option.t1Price ?? Number.NaN)) } }];
    for (const part of [...copies, ...inventionMaterials(use)] as FlowInput['input'][]) {
      if (part.quantity <= 0) continue;
      const key = inputKey(part.typeID);
      const same = inputs.get(key);
      inputs.set(key, same ? { ...same, quantity: same.quantity + part.quantity, ...(same.copy && part.copy ? { copy: { own: same.copy.own && part.copy.own, cost: same.copy.cost + part.copy.cost } } : {}) } : part);
      visible.add(key);
      edges.push({ from: key, to: typeID, quantity: part.quantity });
    }
  }

  // 精炼：一种矿同时炼出好几种材料，所以只有一个精炼节点，连到每种用得上的材料
  const refined = mix?.ores.length ? [...mix.minerals.values()].filter((mineral) => mineral.used > 0 && visible.has(mineral.typeID)) : [];
  const ores = new Map((refined.length && !collapsed.has(REFINERY) ? mix!.ores : []).map((ore) => [oreKey(ore.typeID), ore]));
  if (refined.length) visible.add(REFINERY);
  for (const mineral of refined) edges.push({ from: REFINERY, to: mineral.typeID, quantity: mineral.used });
  for (const [key, ore] of ores) {
    visible.add(key);
    edges.push({ from: key, to: REFINERY, quantity: ore.quantity });
  }

  const uses = new Map<number, number>();
  for (const edge of edges) uses.set(edge.from, (uses.get(edge.from) ?? 0) + 1);

  // 离成品最远的步数：被多处用到的物品排在所有使用者的左边
  const steps = new Map<number, number>();
  const distance = (typeID: number): number => {
    const known = steps.get(typeID);
    if (known !== undefined) return known;
    const value = Math.max(0, ...edges.filter((edge) => edge.from === typeID).map((edge) => distance(edge.to) + 1));
    steps.set(typeID, value);
    return value;
  };
  for (const typeID of visible) distance(typeID);
  const lastColumn = Math.max(0, ...steps.values());

  const nodes: FlowCard[] = [...visible].map((typeID): FlowCard => {
    const column = lastColumn - (steps.get(typeID) ?? 0);
    const product = products.get(typeID);
    if (product) return { typeID, product, column, kind: 'blueprint', expandable: false, expanded: false, root: false, uses: 1 };
    const input = inputs.get(typeID);
    if (input) return { typeID, input, column, kind: 'input', expandable: false, expanded: false, root: false, uses: uses.get(typeID) ?? 0 };
    if (typeID < 0) {
      const refinery = typeID === REFINERY;
      return { typeID, ore: ores.get(typeID), column, kind: refinery ? 'refine' : 'ore', expandable: refinery, expanded: refinery && ores.size > 0, root: false, uses: uses.get(typeID) ?? 0 };
    }
    const node = plan.nodes.get(typeID)!;
    const expandedHere = node.method === 'build' && !collapsed.has(typeID);
    const buildable = node.method === 'build' && node.materials.some((m) => m.quantity > 0 && plan.nodes.has(m.typeID));
    return {
      typeID,
      node,
      column,
      // copy：成品是图纸拷贝；blueprint 留给画在产物左边的图纸
      kind: node.method !== 'build' || !node.recipe ? 'buy' : node.recipe.kind === 'blueprint' ? 'copy' : node.recipe.kind,
      expandable: buildable,
      expanded: expandedHere && buildable,
      root: !uses.has(typeID),
      uses: uses.get(typeID) ?? 0,
    };
  });

  const targetOrder = new Map(plan.targets.map((target, index) => [target.typeID, index]));
  const columns: FlowColumn[] = Array.from({ length: lastColumn + 1 }, (_, index) => ({
    index,
    nodes: nodes.filter((entry) => entry.column === index),
    kinds: [],
    hasTarget: false,
  }));

  // 最右列按目标顺序；其余列从右往左按“下游节点平均行号”排，减少交叉；同分的按配方里的先后
  const recipeOrder = new Map<number, number>();
  for (const edge of edges) if (!recipeOrder.has(edge.from)) recipeOrder.set(edge.from, recipeOrder.size);
  const rowOf = new Map<number, number>();
  const record = (col: FlowColumn) => col.nodes.forEach((entry, row) => rowOf.set(entry.typeID, row));
  const last = columns[columns.length - 1]!;
  last.nodes.sort((a, b) => (targetOrder.get(a.typeID) ?? 1e9) - (targetOrder.get(b.typeID) ?? 1e9) || a.typeID - b.typeID);
  record(last);
  for (let c = columns.length - 2; c >= 0; c--) {
    const col = columns[c]!;
    const score = (entry: FlowCard) => {
      const rows = edges.filter((edge) => edge.from === entry.typeID && rowOf.has(edge.to)).map((edge) => rowOf.get(edge.to)!);
      return rows.length ? rows.reduce((sum, row) => sum + row, 0) / rows.length : Infinity;
    };
    col.nodes = col.nodes
      .map((entry) => ({ entry, score: score(entry) }))
      .sort((a, b) => a.score - b.score || (recipeOrder.get(a.entry.typeID) ?? 0) - (recipeOrder.get(b.entry.typeID) ?? 0))
      .map((item) => item.entry);
    record(col);
  }
  for (const col of columns) {
    col.kinds = KIND_ORDER.filter((kind) => col.nodes.some((entry) => entry.kind === kind));
    col.hasTarget = col.nodes.some((entry) => entry.root);
  }
  return { columns: columns.filter((col) => col.nodes.length > 0), edges };
}

export interface FlowGeometry {
  cardWidth: number;
  /** 自己造的节点 */
  cardHeight: number;
  /** 能选来源、但现在是买的节点 */
  choiceHeight: number;
  /** 没有配方的叶子（只能买）用矮卡 */
  compactHeight: number;
  gapX: number;
  gapY: number;
  headerHeight: number;
}

export interface PlacedFlowEdge extends FlowEdge {
  path: string;
}

export interface PlanFlowLayout {
  width: number;
  height: number;
  nodes: Map<number, { x: number; y: number; h: number }>;
  edges: PlacedFlowEdge[];
}

/**
 * 一列卡片各自想要的中心位置 → 不重叠的上边缘：想要的位置冲突时，挨在一起的几张整体取平均。
 * 顺序不变，返回值与输入一一对应。
 */
export function stackCards(cards: readonly { center: number; height: number }[], gap: number): number[] {
  const groups: { top: number; height: number; tops: number[]; count: number }[] = [];
  for (const card of cards) {
    let group = { top: card.center - card.height / 2, height: card.height, tops: [0], count: 1 };
    let previous = groups[groups.length - 1];
    while (previous && previous.top + previous.height + gap > group.top) {
      groups.pop();
      const offset = previous.height + gap;
      const count = previous.count + group.count;
      group = {
        top: (previous.top * previous.count + (group.top - offset) * group.count) / count,
        height: offset + group.height,
        tops: [...previous.tops, ...group.tops.map((top) => top + offset)],
        count,
      };
      previous = groups[groups.length - 1];
    }
    groups.push(group);
  }
  return groups.flatMap((group) => group.tops.map((top) => group.top + top));
}

/** 材料围着用到它的节点排开，节点对着自己的材料；位置和连线由几何参数直接算出，不依赖 DOM 测量 */
/** choosable：没有配方、但也能选来源的物品（行星开发） */
export function layoutPlanFlow(flow: PlanFlow, geometry: FlowGeometry, choosable?: { has: (typeID: number) => boolean }): PlanFlowLayout {
  const { cardWidth, gapX, gapY, headerHeight } = geometry;
  const heightOf = (entry: FlowCard) =>
    entry.kind === 'input' ? geometry.compactHeight : !entry.node ? (entry.ore || entry.kind === 'blueprint' ? geometry.choiceHeight : geometry.cardHeight) : !entry.node.recipe ? (choosable?.has(entry.typeID) ? geometry.choiceHeight : geometry.compactHeight) : entry.node.method === 'build' ? geometry.cardHeight : geometry.choiceHeight;
  const centers = new Map<number, number>();
  const place = (col: FlowColumn, wanted: (typeID: number) => number[]) => {
    const cards = col.nodes.map((entry) => {
      const near = wanted(entry.typeID).flatMap((id) => centers.get(id) ?? []);
      const center = near.length ? near.reduce((sum, value) => sum + value, 0) / near.length : (centers.get(entry.typeID) ?? 0);
      return { center, height: heightOf(entry) };
    });
    stackCards(cards, gapY).forEach((top, index) => centers.set(col.nodes[index]!.typeID, top + cards[index]!.height / 2));
  };
  const consumers = (typeID: number) => flow.edges.filter((edge) => edge.from === typeID).map((edge) => edge.to);
  const inputs = (typeID: number) => flow.edges.filter((edge) => edge.to === typeID).map((edge) => edge.from);
  const leftward = [...flow.columns].reverse();
  for (const col of leftward) place(col, consumers);
  for (const col of flow.columns) place(col, inputs);
  for (const col of leftward.slice(1)) place(col, consumers);

  const all = flow.columns.flatMap((col) => col.nodes);
  const top = Math.min(...all.map((entry) => centers.get(entry.typeID)! - heightOf(entry) / 2), Infinity);
  const nodes = new Map<number, { x: number; y: number; h: number }>();
  let bottom = headerHeight;
  flow.columns.forEach((col, c) => {
    for (const entry of col.nodes) {
      const h = heightOf(entry);
      const y = Math.round(centers.get(entry.typeID)! - h / 2 - top + headerHeight);
      nodes.set(entry.typeID, { x: c * (cardWidth + gapX), y, h });
      bottom = Math.max(bottom, y + h);
    }
  });
  const columnOf = new Map<number, number>();
  const boxes: RouteBox[][] = flow.columns.map(() => []);
  flow.columns.forEach((col, c) =>
    col.nodes.forEach((entry) => {
      columnOf.set(entry.typeID, c);
      const placed = nodes.get(entry.typeID)!;
      boxes[c]!.push({ top: placed.y, bottom: placed.y + placed.h });
    }),
  );
  const route = { cardWidth, gapX, headerHeight, laneMargin: gapY };
  const edges: PlacedFlowEdge[] = flow.edges.flatMap((edge) => {
    const a = nodes.get(edge.from);
    const b = nodes.get(edge.to);
    if (!a || !b) return [];
    const path = routeEdge({ column: columnOf.get(edge.from)!, y: a.y + a.h / 2 }, { column: columnOf.get(edge.to)!, y: b.y + b.h / 2 }, boxes, route);
    return [{ ...edge, path }];
  });
  const count = Math.max(1, flow.columns.length);
  return { width: count * cardWidth + (count - 1) * gapX, height: bottom + gapY, nodes, edges };
}

/** 点选一个节点：它的全部上游（原料方向）和下游（成品方向）节点，含自己 */
export function relatedFlowNodes(edges: readonly FlowEdge[], typeID: number): Set<number> {
  const result = new Set<number>([typeID]);
  const walk = (step: (edge: FlowEdge) => [number, number]) => {
    const stack = [typeID];
    while (stack.length) {
      const current = stack.pop()!;
      for (const edge of edges) {
        const [here, other] = step(edge);
        if (here === current && !result.has(other)) {
          result.add(other);
          stack.push(other);
        }
      }
    }
  };
  walk((edge) => [edge.to, edge.from]);
  walk((edge) => [edge.from, edge.to]);
  return result;
}
