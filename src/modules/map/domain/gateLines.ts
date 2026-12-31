/** 星系里面的连线：指向哪里、路线怎么经过这个星系（纯函数） */
import { METERS_PER_LIGHT_YEAR } from '@/core/sde/distance';
import type { LegKind } from '@/shared/route/legKinds';
import type { MapMode, MapSystem } from '@/shared/route/types';
import { length, scale, subtract, type Vec3 } from '@/shared/orbit/camera';

/** 从星门往目的地的方向，很远的一点；二维布局里没有位置时是空的 */
export function farPoint(
  gate: Vec3,
  here: MapSystem,
  there: MapSystem,
  mode: MapMode,
): Vec3 | undefined {
  const k = METERS_PER_LIGHT_YEAR;
  // 两套坐标绕南北轴差半圈：X、Y 都取负号，和游戏里的星图一样
  if (mode === '2d') {
    const [a, b] = [here.flat, there.flat];
    if (!a || !b) return undefined;
    // 和星门同高，画出来就和二维星图上的连线同一个方向
    return [gate[0] - (b[0] - a[0]) * k, gate[1], gate[2] + (b[1] - a[1]) * k];
  }
  const [a, b] = [here.position, there.position];
  return [-(b[0] - a[0]) * k, -(b[1] - a[1]) * k, (b[2] - a[2]) * k];
}

/** 星门转到正对目的地：模型的 +Z 指向 `far`，尽量保持正立。四元数，x、y、z、w */
export function gateTurn(gate: Vec3, far: Vec3): readonly [number, number, number, number] {
  const away = subtract(far, gate);
  const z = scale(away, 1 / (length(away) || 1));
  // 上方向和 z 叉乘；正对着上或下时随便取一个
  const level = Math.hypot(z[2], z[0]);
  const x: Vec3 = level < 1e-3 ? [1, 0, 0] : [z[2] / level, 0, -z[0] / level];
  const y: Vec3 = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  // 旋转矩阵 → 四元数：从最大的那个分量算起
  const four = [
    1 + x[0] - y[1] - z[2],
    1 - x[0] + y[1] - z[2],
    1 - x[0] - y[1] + z[2],
    1 + x[0] + y[1] + z[2],
  ];
  const most = four.indexOf(Math.max(...four));
  const s = 2 * Math.sqrt(four[most]!);
  const [a, b, c] = [y[2] - z[1], z[0] - x[2], x[1] - y[0]].map((v) => v / s) as [
    number,
    number,
    number,
  ];
  const [d, e, f] = [x[1] + y[0], z[0] + x[2], y[2] + z[1]].map((v) => v / s) as [
    number,
    number,
    number,
  ];
  const own = s / 4;
  if (most === 0) return [own, d, e, a];
  if (most === 1) return [d, own, f, b];
  if (most === 2) return [e, f, own, c];
  return [a, b, c, own];
}

export type Spot = readonly [number, number];
export type Box = readonly [left: number, top: number, right: number, bottom: number];

/** 从 a 往 b 走，走出这个框的地方；b 在框里就是 b */
export function exitPoint([ax, ay]: Spot, [bx, by]: Spot, [left, top, right, bottom]: Box): Spot {
  let t = 1;
  const [dx, dy] = [bx - ax, by - ay];
  if (dx > 0) t = Math.min(t, (right - ax) / dx);
  if (dx < 0) t = Math.min(t, (left - ax) / dx);
  if (dy > 0) t = Math.min(t, (bottom - ay) / dy);
  if (dy < 0) t = Math.min(t, (top - ay) / dy);
  t = Math.max(0, t);
  return [ax + dx * t, ay + dy * t];
}

/** 离指针 6 像素以内最近的一条；差不到 1 像素时（几条线从同一处出来），取起点离指针近的 */
export function nearestLine(
  at: Spot,
  lines: readonly { from: Spot; end: Spot }[],
): number | undefined {
  let best: { index: number; gap: number; start: number } | undefined;
  lines.forEach(({ from, end }, index) => {
    const [dx, dy] = [end[0] - from[0], end[1] - from[1]];
    const long = dx * dx + dy * dy;
    const k = long
      ? Math.max(0, Math.min(1, ((at[0] - from[0]) * dx + (at[1] - from[1]) * dy) / long))
      : 0;
    const gap = Math.hypot(at[0] - from[0] - dx * k, at[1] - from[1] - dy * k);
    if (gap > 6) return;
    const start = Math.hypot(at[0] - from[0], at[1] - from[1]);
    const closer = !best || gap < best.gap - 1 || (gap < best.gap + 1 && start < best.start);
    if (closer) best = { index, gap, start };
  });
  return best?.index;
}

// ---------- 路线 ----------

/** 过星门、跳跃，或者走跳桥 */
export type HopKind = LegKind | 'bridge';

/** 图上画的路线，星图和星系里面共用 */
export interface RouteLine {
  nodes: readonly number[];
  /** 第 i 个到下一个怎么走、什么颜色 */
  kinds: readonly HopKind[];
  colors: readonly string[];
  /** 导航时的下一段：亮光只在这一段上 */
  next?: number;
}

/** 路线进来或出去的一段；`system` 是另一头的星系 */
export interface Hop {
  system: number;
  kind: HopKind;
  color: string;
}

/** 路线经过这个星系一次 */
export interface Pass {
  in?: Hop;
  out?: Hop;
  /** 亮光走哪几段；空的没有亮光 */
  light?: 'in' | 'out' | 'both';
  /** 导航时现在要走的一段在这里 */
  now?: 'in' | 'out';
}

/** 一条连线的名字：怎么走，另一头是哪个星系 */
export const lineKey = ({ kind, system }: Pick<Hop, 'kind' | 'system'>): string =>
  `${kind}:${system}`;

export function hopsIn({ nodes, kinds, colors, next }: RouteLine, inside: number): Pass[] {
  const hop = (leg: number, system: number | undefined): Hop | undefined =>
    system === undefined || !kinds[leg]
      ? undefined
      : { system, kind: kinds[leg], color: colors[leg]! };
  return nodes.flatMap((id, n) => {
    if (id !== inside) return [];
    const now = next === n ? 'out' : next === n - 1 ? 'in' : undefined;
    const pass: Pass = {
      in: hop(n - 1, nodes[n - 1]),
      out: hop(n, nodes[n + 1]),
      light: next === undefined ? 'both' : now,
      now,
    };
    return pass.in || pass.out ? [pass] : [];
  });
}

/** 进出是两座不同的门：两座门之间也画一条线 */
export const joined = ({ in: a, out: b }: Pass): boolean =>
  a?.kind === 'gate' && b?.kind === 'gate' && a.system !== b.system;

/** 亮光经过的点：连线在画布边上的一头，或者它的起点（星门，跳跃和跳桥是恒星） */
export interface LightStop {
  line: string;
  edge: boolean;
}
export interface LightPath {
  stops: LightStop[];
  /** 每两个点之间：沿着连线、两座门之间，或者只算长度不画 */
  segments: { along: 'line' | 'join' | 'hidden'; color: string; dashed: boolean }[];
}

/** 亮光走的折线 */
export function lightPath(pass: Pass): LightPath | undefined {
  const { in: a, out: b, light } = pass;
  if (!light) return undefined;
  const path: LightPath = { stops: [], segments: [] };
  const along = (hop: Hop) =>
    path.segments.push({ along: 'line', color: hop.color, dashed: hop.kind !== 'gate' });
  if (a) {
    if (light !== 'out') {
      path.stops.push({ line: lineKey(a), edge: true });
      along(a);
    }
    path.stops.push({ line: lineKey(a), edge: false });
  }
  if (b && light !== 'in') {
    const origin = (hop: Hop) => (hop.kind === 'gate' ? hop.system : 'star');
    if (!a || origin(a) !== origin(b)) {
      if (a) {
        path.segments.push({
          along: joined(pass) ? 'join' : 'hidden',
          color: b.color,
          dashed: false,
        });
      }
      path.stops.push({ line: lineKey(b), edge: false });
    }
    path.stops.push({ line: lineKey(b), edge: true });
    along(b);
  }
  return path.segments.length ? path : undefined;
}
