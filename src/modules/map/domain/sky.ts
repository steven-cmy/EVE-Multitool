/**
 * 3D 的系内地图背景里的其他星系（纯函数）：真实坐标，从现在这个星系看出去，单位是光年。
 * 2D 只从正上方看，没有远处的方向，背景是空的。
 */
import type { MapSystem } from '@/shared/route/types';
import type { Spot } from './gateLines';
import { cameraAxes, dot, focalLength, subtract, type Vec3, type Viewport } from './orbit';

export interface SkyStar {
  id: number;
  name: string;
  /** 安全等级，写在名称后面 */
  security: string;
  color: string;
  region: string;
  /** 和系内坐标同一个朝向：+X 向西，+Y 向上 */
  at: Vec3;
  flat: Spot;
}

/** 从哪里看这些星系 */
export interface SkyView {
  /** 焦点 */
  at: Vec3;
  yaw: number;
  pitch: number;
  /** 离焦点多远；系内的远近和它比几乎是 0 */
  away: number;
}

/** 2D 换星系时，平面布局 1 光年画成多少像素 */
export const FLAT_SCALE = 60;

/** 有真实邻居的星系才有背景；虫洞、深渊没有平面布局的位置，也不画在别的星系的背景里 */
export function skyStars(
  systems: Iterable<MapSystem>,
  look: (system: MapSystem) => Pick<SkyStar, 'security' | 'color' | 'region'>,
): SkyStar[] {
  const stars: SkyStar[] = [];
  for (const system of systems) {
    const { id, name, position: p, flat } = system;
    if (flat) stars.push({ id, name, at: [-p[0], -p[1], p[2]], flat, ...look(system) });
  }
  return stars;
}

/** 画面上的位置和亮度，每颗三个数：x、y、0 到 1 的亮度。看不见的亮度是 0 */
export function placeSky(
  stars: readonly SkyStar[],
  view: Viewport,
  sky: SkyView,
  out = new Float32Array(stars.length * 3),
): Float32Array {
  const { away, yaw, pitch } = sky;
  const [cx, cy] = [view.width / 2, view.height / 2];
  const focal = focalLength(view);
  const { right, up, forward } = cameraAxes({ target: sky.at, distance: away, yaw, pitch });
  for (let i = 0; i < stars.length; i++) {
    const star = stars[i]!;
    const p = subtract(star.at, sky.at);
    const [side, rise, deep] = [dot(p, right), dot(p, up), dot(p, forward) + away];
    const [x, y] = [cx + (side * focal) / deep, cy - (rise * focal) / deep];
    const seen = deep > 0 && x > -4 && y > -4 && x < view.width + 4 && y < view.height + 4;
    out[i * 3] = x;
    out[i * 3 + 1] = y;
    // 离焦点远的暗一些，看得出前后；换星系时镜头退到很远，也按焦点算
    out[i * 3 + 2] = seen ? 1 / (1 + Math.hypot(side, rise, deep - away) / 50) : 0;
  }
  return out;
}

/** 离指针最近的一颗，`reach` 像素以内；没有时是 -1 */
export function nearestStar(places: Float32Array, x: number, y: number, reach: number): number {
  let best = -1;
  let least = reach * reach;
  for (let i = 0; i < places.length; i += 3) {
    if (!places[i + 2]) continue;
    const gap = (places[i]! - x) ** 2 + (places[i + 1]! - y) ** 2;
    if (gap > least) continue;
    least = gap;
    best = i / 3;
  }
  return best;
}
