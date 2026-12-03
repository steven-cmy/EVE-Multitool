/**
 * 流程图连线路由（纯几何）：相邻两列之间用一条平滑曲线；跨越多列的连线不再直穿中间的卡片，
 * 而是在每个中间列选一条“卡片之间的空隙”（或列的上 / 下方）横穿过去，列间的空隙里用 S 形曲线换道。
 */
export interface RouteBox {
  top: number;
  bottom: number;
}

export interface RouteEnd {
  column: number;
  /** 连线端点的纵坐标 */
  y: number;
}

export interface RouteGeometry {
  cardWidth: number;
  gapX: number;
  /** 列标题占的高度：横穿用的车道不会放进标题区 */
  headerHeight: number;
  /** 舞台底部再留出的空间，给列底下方的车道 */
  laneMargin: number;
}

const f = (value: number) => Math.round(value * 100) / 100;

/** 某一列里可横穿的车道纵坐标：卡片之间的空隙中线，以及列上方 / 下方（上方要放得下标题） */
export function columnLanes(boxes: readonly RouteBox[], geometry: Pick<RouteGeometry, 'headerHeight' | 'laneMargin'>): number[] {
  if (boxes.length === 0) return [geometry.headerHeight + geometry.laneMargin];
  const sorted = [...boxes].sort((a, b) => a.top - b.top);
  const half = geometry.laneMargin / 2;
  const lanes: number[] = [];
  if (sorted[0]!.top - half >= geometry.headerHeight + half) lanes.push(sorted[0]!.top - half);
  for (let i = 0; i + 1 < sorted.length; i++) lanes.push((sorted[i]!.bottom + sorted[i + 1]!.top) / 2);
  lanes.push(sorted[sorted.length - 1]!.bottom + half);
  return lanes;
}

export function routeEdge(from: RouteEnd, to: RouteEnd, columnBoxes: readonly (readonly RouteBox[])[], geometry: RouteGeometry): string {
  const step = geometry.cardWidth + geometry.gapX;
  const x1 = from.column * step + geometry.cardWidth;
  const x2 = to.column * step;
  const span = to.column - from.column;
  if (span <= 1) {
    const bend = Math.max(24, (x2 - x1) / 2);
    return `M${f(x1)} ${f(from.y)} C${f(x1 + bend)} ${f(from.y)} ${f(x2 - bend)} ${f(to.y)} ${f(x2)} ${f(to.y)}`;
  }
  // 每个中间列选离“起终点连线”最近的车道
  const levels: number[] = [];
  for (let c = from.column + 1; c < to.column; c++) {
    const target = from.y + ((to.y - from.y) * (c - from.column)) / span;
    const lanes = columnLanes(columnBoxes[c] ?? [], geometry);
    levels.push(lanes.reduce((best, lane) => (Math.abs(lane - target) < Math.abs(best - target) ? lane : best)));
  }
  const ys = [from.y, ...levels, to.y];
  let d = `M${f(x1)} ${f(from.y)}`;
  for (let i = 0; i < ys.length - 1; i++) {
    const c = from.column + i; // 本段在第 c 列右侧的空隙里
    const gapStart = c * step + geometry.cardWidth;
    const gapEnd = (c + 1) * step;
    const mid = (gapStart + gapEnd) / 2;
    d += ` C${f(mid)} ${f(ys[i]!)} ${f(mid)} ${f(ys[i + 1]!)} ${f(gapEnd)} ${f(ys[i + 1]!)}`;
    if (i < ys.length - 2) d += ` L${f(gapEnd + geometry.cardWidth)} ${f(ys[i + 1]!)}`;
  }
  return d;
}
