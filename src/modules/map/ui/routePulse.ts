/** 路线上移动的光点（纯函数）：把路线当成一条折线，按走过的长度取位置 */
export type RoutePoint = readonly [number, number, number];

export interface RoutePath {
  points: readonly RoutePoint[];
  /** 从起点到每个点走过的长度 */
  lengths: readonly number[];
  total: number;
}

export function routePath(points: readonly RoutePoint[]): RoutePath {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    lengths.push(lengths[i - 1]! + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
  }
  return { points, lengths, total: lengths[lengths.length - 1]! };
}

/** 走过 distance 时在第几段上 */
export function segmentAt({ lengths }: RoutePath, distance: number): number {
  let [low, high] = [0, lengths.length - 1];
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (lengths[middle]! <= distance) low = middle;
    else high = middle;
  }
  return low;
}

export function pointAt(path: RoutePath, distance: number): RoutePoint {
  const { points, lengths } = path;
  const low = segmentAt(path, distance);
  const high = low + 1;
  const [a, b] = [points[low]!, points[high]!];
  const span = lengths[high]! - lengths[low]!;
  const t = span ? Math.min(1, Math.max(0, (distance - lengths[low]!) / span)) : 0;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** 每个光点拖着这么多个渐暗的点 */
export const TAIL = 14;
const TAIL_SECONDS = 0.16;

/** 走完全程几秒：跳数越多越久，但不拖沓 */
export const lapSeconds = (hops: number): number => Math.min(5, Math.max(1.2, 0.6 + hops * 0.12));
/** 长路线上同时有几个光点 */
export const pulseCount = (hops: number): number => Math.min(4, Math.max(1, Math.ceil(hops / 12)));

/** 某一时刻所有点离起点多远、多亮（0–1）；还没出发的尾巴亮度为 0 */
export function pulseDots(path: RoutePath, seconds: number): { distance: number; light: number }[] {
  const hops = path.points.length - 1;
  const lap = lapSeconds(hops);
  const count = pulseCount(hops);
  const out: { distance: number; light: number }[] = [];
  for (let pulse = 0; pulse < count; pulse++) {
    const head = (seconds / lap + pulse / count) % 1;
    for (let i = 0; i < TAIL; i++) {
      const at = head - (i / TAIL) * (TAIL_SECONDS / lap);
      out.push({
        distance: Math.max(0, at) * path.total,
        light: at < 0 ? 0 : (1 - i / TAIL) ** 1.6,
      });
    }
  }
  return out;
}
