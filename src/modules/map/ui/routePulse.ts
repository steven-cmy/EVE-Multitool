/** 路线上移动的亮光（纯函数）：把路线当成一条折线，按走过的长度取位置 */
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

/** 每段亮光从头到尾分成这么多截，逐截变暗 */
export const TAIL = 10;
const TAIL_SECONDS = 0.3;

/** 走完全程几秒：跳数越多越久，但不拖沓 */
export const lapSeconds = (hops: number): number => Math.min(5, Math.max(1.2, 0.6 + hops * 0.12));
/** 长路线上同时有几段亮光 */
export const pulseCount = (hops: number): number => Math.min(4, Math.max(1, Math.ceil(hops / 12)));

/** 线上变亮的一截：从离起点 from 到 to，两端各多亮（0–1）；不跨过拐点 */
export interface Glow {
  segment: number;
  from: number;
  to: number;
  fromLight: number;
  toLight: number;
}

/** 最多同时有几截，用来一次分配好缓冲区 */
export const maxGlows = (hops: number): number => pulseCount(hops) * (TAIL + hops);

/** 某一时刻线上变亮的各截；头最亮，往后渐暗 */
export function pulseGlows(path: RoutePath, seconds: number): Glow[] {
  const hops = path.points.length - 1;
  const lap = lapSeconds(hops);
  const count = pulseCount(hops);
  const tail = (TAIL_SECONDS / lap) * path.total;
  const out: Glow[] = [];
  for (let pulse = 0; pulse < count; pulse++) {
    const head = ((seconds / lap + pulse / count) % 1) * path.total;
    const end = Math.max(0, head - tail);
    const light = (at: number) => Math.max(0, 1 - (head - at) / tail) ** 1.6;
    const cuts = [
      ...Array.from({ length: TAIL + 1 }, (_, i) => head - (i / TAIL) * tail),
      ...path.lengths,
    ]
      .filter((at) => at > end && at < head)
      .concat(end, head)
      .sort((a, b) => a - b);
    for (let i = 1; i < cuts.length; i++) {
      const [from, to] = [cuts[i - 1]!, cuts[i]!];
      if (to - from < path.total * 1e-9) continue;
      out.push({
        segment: segmentAt(path, (from + to) / 2),
        from,
        to,
        fromLight: light(from),
        toLight: light(to),
      });
    }
  }
  return out;
}
