/**
 * PI 流程图布局（纯函数）：把 `planChain` 的结果摆成“从左到右”的流程图，
 * 原材料（P0）在最左，目标产物在最右；每个物品一个节点，同一物品被多处用到时多条连线汇入。
 *
 * 只画真正有需求的节点：选了“买”的物品不再往上游展开，它上游那些没有别处需求的物品每小时用量为 0，不画。
 * 连线的流量 = 下游配方每小时周期数 × 这个输入的数量；数量口径与 `planChain` 完全一致，这里不重新计算。
 */
import { routeEdge, type RouteBox } from '@/shared/flowRoute';
import type { Plan, PlanNode } from './chain';

export interface FlowEdge {
  /** 输入物品（线的左端） */
  from: number;
  /** 使用它的产物（线的右端） */
  to: number;
  /** 每小时流量 */
  perHour: number;
}

export interface FlowColumn {
  tier: number;
  /** 本列从上到下的物品 */
  nodes: PlanNode[];
}

export interface Flow {
  /** 从左到右：层级从低到高，只含有节点的层级 */
  columns: FlowColumn[];
  edges: FlowEdge[];
}

const EPS = 1e-9;

export function buildFlow(plan: Plan): Flow {
  const live = plan.nodes.filter((node) => node.perHour > EPS);
  const present = new Set(live.map((node) => node.typeID));

  const edges: FlowEdge[] = [];
  for (const node of live) {
    if (node.mode !== 'make' || !node.schematic) continue;
    for (const part of node.schematic.inputs) {
      if (!present.has(part.typeID)) continue;
      edges.push({ from: part.typeID, to: node.typeID, perHour: node.cyclesPerHour * part.quantity });
    }
  }

  const tiers = [...new Set(live.map((node) => node.tier))].sort((a, b) => a - b);
  const columns: FlowColumn[] = tiers.map((tier) => ({
    tier,
    nodes: live.filter((node) => node.tier === tier).sort((a, b) => a.typeID - b.typeID),
  }));

  // 从右往左按“下游节点的平均行号”排序，减少连线交叉；右端列保持 typeID 顺序
  const rowOf = new Map<number, number>();
  const record = (column: FlowColumn) => column.nodes.forEach((node, index) => rowOf.set(node.typeID, index));
  if (columns.length > 0) record(columns[columns.length - 1]!);
  for (let c = columns.length - 2; c >= 0; c--) {
    const column = columns[c]!;
    const score = (node: PlanNode) => {
      const rows = edges.filter((edge) => edge.from === node.typeID && rowOf.has(edge.to)).map((edge) => rowOf.get(edge.to)!);
      return rows.length ? rows.reduce((sum, row) => sum + row, 0) / rows.length : Infinity;
    };
    column.nodes = column.nodes
      .map((node) => ({ node, score: score(node) }))
      .sort((a, b) => a.score - b.score || a.node.typeID - b.node.typeID)
      .map((entry) => entry.node);
    record(column);
  }
  return { columns, edges };
}

export interface FlowGeometry {
  cardWidth: number;
  cardHeight: number;
  gapX: number;
  gapY: number;
  /** 列标题占的高度 */
  headerHeight: number;
}

export interface PlacedNode {
  typeID: number;
  x: number;
  y: number;
}

export interface PlacedEdge extends FlowEdge {
  /** SVG 三次贝塞尔路径，从输入卡右边缘到产物卡左边缘 */
  path: string;
}

export interface FlowLayout {
  width: number;
  height: number;
  nodes: Map<number, PlacedNode>;
  edges: PlacedEdge[];
}

/** 每列在竖直方向上居中，节点位置和连线都由几何参数直接算出，不依赖 DOM 测量 */
export function layoutFlow(flow: Flow, geometry: FlowGeometry): FlowLayout {
  const { cardWidth, cardHeight, gapX, gapY, headerHeight } = geometry;
  const rows = Math.max(1, ...flow.columns.map((column) => column.nodes.length));
  const innerHeight = rows * cardHeight + (rows - 1) * gapY;
  const nodes = new Map<number, PlacedNode>();
  flow.columns.forEach((column, c) => {
    const used = column.nodes.length * cardHeight + (column.nodes.length - 1) * gapY;
    const top = headerHeight + (innerHeight - used) / 2;
    column.nodes.forEach((node, r) => {
      nodes.set(node.typeID, { typeID: node.typeID, x: c * (cardWidth + gapX), y: top + r * (cardHeight + gapY) });
    });
  });
  const columnOf = new Map<number, number>();
  const boxes: RouteBox[][] = flow.columns.map(() => []);
  flow.columns.forEach((column, c) =>
    column.nodes.forEach((node) => {
      columnOf.set(node.typeID, c);
      const placed = nodes.get(node.typeID)!;
      boxes[c]!.push({ top: placed.y, bottom: placed.y + cardHeight });
    }),
  );
  const route = { cardWidth, gapX, headerHeight, laneMargin: gapY };
  const edges: PlacedEdge[] = flow.edges.flatMap((edge) => {
    const a = nodes.get(edge.from);
    const b = nodes.get(edge.to);
    if (!a || !b) return [];
    const path = routeEdge({ column: columnOf.get(edge.from)!, y: a.y + cardHeight / 2 }, { column: columnOf.get(edge.to)!, y: b.y + cardHeight / 2 }, boxes, route);
    return [{ ...edge, path }];
  });
  const columnsCount = Math.max(1, flow.columns.length);
  return {
    width: columnsCount * cardWidth + (columnsCount - 1) * gapX,
    height: headerHeight + innerHeight + gapY,
    nodes,
    edges,
  };
}

/** 点选一个节点：它的全部上游（原料方向）和下游（产物方向）节点，含自己 */
export function relatedNodes(edges: readonly FlowEdge[], typeID: number): Set<number> {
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
  walk((edge) => [edge.to, edge.from]); // 往原料方向
  walk((edge) => [edge.from, edge.to]); // 往产物方向
  return result;
}
