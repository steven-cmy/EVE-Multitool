/**
 * 系内地图背景里的其他星系（纯函数）。3D 里是真实坐标，从现在这个星系看出去；
 * 2D 里是二维星图的平面布局，比例固定，以现在这个星系为中心。单位是光年。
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
  /** 焦点：真实坐标，和平面布局里的位置 */
  at: Vec3;
  flat: Spot;
  yaw: number;
  pitch: number;
  /** 离焦点多远；系内的远近和它比几乎是 0 */
  away: number;
  /** 平面布局 1 光年画成多少像素 */
  scale: number;
  /** 0 是真实坐标的透视，1 是平面布局，中间从一种移到另一种 */
  mix: number;
}

/** 平面布局平时的比例：相邻的星系隔 40 像素上下，和实体分得开 */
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
  const { mix, away, scale, yaw, pitch } = sky;
  const [cx, cy] = [view.width / 2, view.height / 2];
  const focal = focalLength(view);
  const { right, up, forward } = cameraAxes({ target: sky.at, distance: away, yaw, pitch });
  // 不在镜头前面的，从这么远的画面外移进来
  const outside = Math.hypot(cx, cy) * 1.5;
  for (let i = 0; i < stars.length; i++) {
    const star = stars[i]!;
    let [x, y, shine] = [0, 0, 0];
    if (mix < 1) {
      const p = subtract(star.at, sky.at);
      const [side, rise, deep] = [dot(p, right), dot(p, up), dot(p, forward) + away];
      const long = Math.hypot(side, rise);
      const spread = deep > 0 ? (long * focal) / deep : Infinity;
      if (spread < outside || mix > 0) {
        const k = long ? Math.min(spread, outside) / long : 0;
        [x, y] = [side * k, -rise * k];
        // 离焦点远的暗一些，看得出前后；换星系时镜头退到很远，也按焦点算
        shine = 1 / (1 + Math.hypot(long, deep - away) / 50);
      }
    }
    if (mix > 0) {
      const [dx, dy] = [star.flat[0] - sky.flat[0], star.flat[1] - sky.flat[1]];
      x += (dx * scale - x) * mix;
      y += (-dy * scale - y) * mix;
      shine += (1 / (1 + Math.hypot(dx, dy) / 50) - shine) * mix;
    }
    x += cx;
    y += cy;
    const seen = x > -4 && y > -4 && x < view.width + 4 && y < view.height + 4;
    out[i * 3] = x;
    out[i * 3 + 1] = y;
    out[i * 3 + 2] = seen ? shine : 0;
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
