/**
 * 星系内地图上放大后的恒星、行星和卫星：带花纹的球。
 * 球由 CPU 算成像素存着，视角没变就不重算；转动时先画粗的，停下来再画细的，手机也跟得上。
 */
import { ATMOSPHERES, Surface, type SurfaceKey } from '../domain/bodySurface';
import type { Vec3 } from '../domain/orbit';
import { AIR, rasterSphere } from '../domain/sphereRaster';

export interface Pose {
  right: Vec3;
  up: Vec3;
  /** 朝向观察者 */
  toward: Vec3;
}

const SMALL = 128;
const LARGE = 512;
/** 半径（像素）超过它才用大花纹 */
const LARGE_FROM = 30;
/** 每帧最多花多久算花纹 */
const WORK_MS = 8;
const FINE_PIXELS = 700_000;
const COARSE_PIXELS = 90_000;
const COARSE_LEAST = 12_000;
/** 转动时画球希望不超过这个时间 */
const COARSE_MS = 6;
const KEEP_SURFACES = 40;

interface Picture {
  canvas: HTMLCanvasElement;
  key: string;
  fine: boolean;
  surface: Surface;
  frame: number;
}

const rgb = (color: string): [number, number, number] => [
  parseInt(color.slice(1, 3), 16),
  parseInt(color.slice(3, 5), 16),
  parseInt(color.slice(5, 7), 16),
];

export class BodyPainter {
  private surfaces = new Map<string, Surface>();
  private pictures = new Map<number, Picture>();
  private wanted = new Set<Surface>();
  private frame = 0;
  private coarsePixels = COARSE_PIXELS;
  private moving = false;
  private spent = 0;
  private drawnCoarse = 0;
  private context!: CanvasRenderingContext2D;
  private view = { width: 1, height: 1 };
  private pose!: Pose;

  /** 每帧开头调用 */
  begin(
    context: CanvasRenderingContext2D,
    view: { width: number; height: number },
    pose: Pose,
    moving: boolean,
  ) {
    Object.assign(this, { context, view, pose, moving });
    this.frame++;
    this.spent = 0;
    this.drawnCoarse = 0;
    this.wanted.clear();
  }

  /** 每帧结尾调用。`again`：花纹还没算完，下一帧接着画；`coarse`：有粗的，停下来后要重画一次 */
  end(): { again: boolean; coarse: boolean } {
    if (this.moving && this.spent) {
      const factor = Math.min(1.5, Math.max(0.5, COARSE_MS / Math.max(this.spent, 0.1)));
      this.coarsePixels = Math.min(
        COARSE_PIXELS,
        Math.max(COARSE_LEAST, this.coarsePixels * factor),
      );
    }
    for (const [id, picture] of this.pictures) {
      if (picture.frame !== this.frame) this.pictures.delete(id);
    }
    const until = performance.now() + WORK_MS;
    const overtime = () => performance.now() > until;
    // 小的先算，先有得看
    const queue = [...this.wanted].sort((a, b) => a.width - b.width);
    for (const surface of queue) {
      if (overtime()) break;
      surface.work(overtime);
    }
    for (const [key, surface] of this.surfaces) {
      if (this.surfaces.size <= KEEP_SURFACES) break;
      if (!this.wanted.has(surface)) this.surfaces.delete(key);
    }
    return { again: queue.length > 0, coarse: this.drawnCoarse > 0 };
  }

  /** 取花纹；没算完时先给小的，都没有就返回 undefined */
  private surface(id: number, key: SurfaceKey, radius: number): Surface | undefined {
    let best: Surface | undefined;
    for (const width of radius >= LARGE_FROM ? [SMALL, LARGE] : [SMALL]) {
      const name = `${key}:${id}:${width}`;
      let surface = this.surfaces.get(name);
      // 重新放到最后，最久没用的先丢
      if (surface) this.surfaces.delete(name);
      else surface = new Surface(key, id, width);
      this.surfaces.set(name, surface);
      if (surface.ready) best = surface;
      else this.wanted.add(surface);
    }
    return best;
  }

  /**
   * 画一颗球。花纹还没算好时返回 false，由调用方先画单色的。
   * `light`：恒星的方向；没有就是自己发光，染成 `color`
   */
  sphere(
    id: number,
    key: SurfaceKey,
    x: number,
    y: number,
    radius: number,
    light: Vec3 | undefined,
    color?: string,
  ): boolean {
    const surface = this.surface(id, key, radius);
    if (!surface) return false;
    // 只算画面里看得见的那一块
    const air = ATMOSPHERES[key];
    const reach = radius * (air ? 1 + AIR : 1) + 1;
    const [left, top] = [Math.max(0, x - reach), Math.max(0, y - reach)];
    const wide = Math.min(this.view.width, x + reach) - left;
    const high = Math.min(this.view.height, y + reach) - top;
    if (wide <= 0 || high <= 0) return true;
    const { right, up, toward } = this.pose;
    const [cx, cy] = [x - left, y - top];
    const pose = [cx, cy, wide, high, radius].map((v) => v.toFixed(1));
    const turn = [...right, ...up, ...(light ?? [])].map((v) => v.toFixed(4));
    const stamp = [...pose, ...turn, color].join();
    let picture = this.pictures.get(id);
    const same = picture?.key === stamp && picture.surface === surface;
    if (!picture || !same || (!picture.fine && !this.moving)) {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const budget = this.moving ? this.coarsePixels : FINE_PIXELS;
      const scale = Math.min(ratio, Math.sqrt(budget / (wide * high)));
      const width = Math.max(1, Math.ceil(wide * scale));
      const height = Math.max(1, Math.ceil(high * scale));
      const canvas = picture?.canvas ?? document.createElement('canvas');
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      const target = canvas.getContext('2d')!;
      const start = performance.now();
      const image = target.createImageData(width, height);
      const tint = color ? (rgb(color).map((v) => v / 200) as unknown as Vec3) : undefined;
      rasterSphere(image.data, surface, {
        width,
        height,
        x: cx * scale,
        y: cy * scale,
        radius: radius * scale,
        right,
        up,
        toward,
        light,
        tint,
        air: air ? rgb(air) : undefined,
      });
      target.putImageData(image, 0, 0);
      this.spent += performance.now() - start;
      picture = { canvas, key: stamp, fine: scale === ratio || !this.moving, surface, frame: 0 };
      this.pictures.set(id, picture);
    }
    if (!picture.fine) this.drawnCoarse++;
    picture.frame = this.frame;
    this.context.drawImage(picture.canvas, left, top, wide, high);
    return true;
  }
}
