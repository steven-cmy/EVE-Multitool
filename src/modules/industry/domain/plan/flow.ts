/**
 * 计划页流程图布局（纯函数）：把合并后的计划摆成“从左到右”的图，
 * 最左是采购的原料与自产叶子，最右是目标成品；同一物品只有一个节点，多处用到就多条连线汇入。
 *
 * 列 = 可见子图里的“离叶子最远的步数”：没有展开上游的节点（买、没配方、自产、已折叠）在第 0 列，
 * 造出来的节点 = 1 + 它所有输入里最大的列；没有被任何节点使用的成品统一放在最右列。
 * 折叠沿用树的语义：折叠一个节点，它只有这条路径可达的上游就从图里隐藏。
 * 数量口径不在这里算：连线数量直接取自 `resolvePlan` 的节点材料。
 */
import { routeEdge, type RouteBox } from '@/shared/flowRoute';
import type { PlanNode, ResolvedPlan } from './resolve';

export type FlowKind = 'buy' | 'reaction' | 'manufacturing';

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
  nodes: FlowNode[];
  /** 本列出现的类别，按 buy → reaction → manufacturing 排 */
  kinds: FlowKind[];
  /** 本列含成品 */
  hasTarget: boolean;
}

export interface PlanFlow {
  columns: FlowColumn[];
  edges: FlowEdge[];
}

const KIND_ORDER: FlowKind[] = ['buy', 'reaction', 'manufacturing'];

export function buildPlanFlow(plan: ResolvedPlan, collapsed: ReadonlySet<number>): PlanFlow {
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

  const column = new Map<number, number>();
  const level = (typeID: number): number => {
    const known = column.get(typeID);
    if (known !== undefined) return known;
    const inputs = edges.filter((edge) => edge.to === typeID);
    const value = inputs.length === 0 ? 0 : 1 + Math.max(...inputs.map((edge) => level(edge.from)));
    column.set(typeID, value);
    return value;
  };
  for (const typeID of visible) level(typeID);

  const consumed = new Set(edges.map((edge) => edge.from));
  const lastColumn = Math.max(0, ...column.values());
  // 成品统一放最右列（成品列不会因为某个成品层数少而偏左）
  for (const typeID of visible) if (!consumed.has(typeID) && (column.get(typeID) ?? 0) > 0) column.set(typeID, lastColumn);

  const nodes: FlowNode[] = [...visible].map((typeID) => {
    const node = plan.nodes.get(typeID)!;
    const expandedHere = node.method === 'build' && !collapsed.has(typeID);
    const buildable = node.method === 'build' && node.materials.some((m) => m.quantity > 0 && plan.nodes.has(m.typeID));
    return {
      typeID,
      node,
      column: column.get(typeID) ?? 0,
      kind: node.method === 'build' && node.recipe ? node.recipe.kind : 'buy',
      expandable: buildable,
      expanded: expandedHere && buildable,
      root: !consumed.has(typeID),
    };
  });

  const targetOrder = new Map(plan.targets.map((target, index) => [target.typeID, index]));
  const columns: FlowColumn[] = Array.from({ length: lastColumn + 1 }, (_, index) => ({
    index,
    nodes: nodes.filter((entry) => entry.column === index),
    kinds: [],
    hasTarget: false,
  }));

  // 最右列按目标顺序；其余列从右往左按“下游节点平均行号”排，减少交叉
  const rowOf = new Map<number, number>();
  const record = (col: FlowColumn) => col.nodes.forEach((entry, row) => rowOf.set(entry.typeID, row));
  const last = columns[columns.length - 1]!;
  last.nodes.sort((a, b) => (targetOrder.get(a.typeID) ?? 1e9) - (targetOrder.get(b.typeID) ?? 1e9) || a.typeID - b.typeID);
  record(last);
  for (let c = columns.length - 2; c >= 0; c--) {
    const col = columns[c]!;
    const score = (entry: FlowNode) => {
      const rows = edges.filter((edge) => edge.from === entry.typeID && rowOf.has(edge.to)).map((edge) => rowOf.get(edge.to)!);
      return rows.length ? rows.reduce((sum, row) => sum + row, 0) / rows.length : Infinity;
    };
    col.nodes = col.nodes
      .map((entry) => ({ entry, score: score(entry) }))
      .sort((a, b) => a.score - b.score || (targetOrder.get(a.entry.typeID) ?? 1e9) - (targetOrder.get(b.entry.typeID) ?? 1e9) || a.entry.typeID - b.entry.typeID)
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
  cardHeight: number;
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

/** 每列竖直居中；位置和连线由几何参数直接算出，不依赖 DOM 测量 */
export function layoutPlanFlow(flow: PlanFlow, geometry: FlowGeometry): PlanFlowLayout {
  const { cardWidth, gapX, gapY, headerHeight } = geometry;
  const heightOf = (entry: FlowNode) => (entry.node.recipe ? geometry.cardHeight : geometry.compactHeight);
  const columnHeight = (col: FlowColumn) => col.nodes.reduce((sum, entry) => sum + heightOf(entry), 0) + Math.max(0, col.nodes.length - 1) * gapY;
  const inner = Math.max(geometry.cardHeight, ...flow.columns.map(columnHeight));
  const nodes = new Map<number, { x: number; y: number; h: number }>();
  flow.columns.forEach((col, c) => {
    let y = headerHeight + (inner - columnHeight(col)) / 2;
    for (const entry of col.nodes) {
      const h = heightOf(entry);
      nodes.set(entry.typeID, { x: c * (cardWidth + gapX), y, h });
      y += h + gapY;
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
  return { width: count * cardWidth + (count - 1) * gapX, height: headerHeight + inner + gapY, nodes, edges };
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
