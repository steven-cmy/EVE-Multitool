/**
 * 换到另一处：原来的画面朝反方向滑出去，目标从那个方向滑进来，远近只差一点。
 * 滑多远按画面算，不按真实距离。星系内地图换星系、副本地图换房间共用。
 */
import { add, type Camera, cameraAxes, focalLength, scale, subtract } from './camera';

type Spot = readonly [number, number];
type View = { width: number; height: number };

/** 画面上的位置都从画面中间量，x 向右、y 向下（像素） */
export interface Slide {
  /** 原来的滑到哪里 */
  out: Spot;
  /** 目标从哪里开始 */
  from: Spot;
  /** 目标原来就在画面上，是背景里的一颗：从那里渐渐显出来 */
  dot: boolean;
}

export interface SlidePose {
  /** 原来的画面；`soft`：后面两边虚化了几成 */
  old: { at: Spot; scale: number; level: number; soft: number };
  /** 目标：`zoom` 是离它的远近乘多少 */
  next: { at: Spot; zoom: number; level: number };
}

export const clamp = (value: number) => Math.min(1, Math.max(0, value));
export const smooth = (t: number) => t * t * (3 - 2 * t);
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/**
 * `toward`：目标在画面上的哪个方向，没有方向时不能滑；`dot`：它原来在画面上的哪里，看不见时没有。
 * 滑动的距离是画面在这个方向上的整个长度，所以走到一半时两边各看得见一半
 */
export function planSlide(toward: Spot, { width, height }: View, dot?: Spot): Slide | undefined {
  const long = Math.hypot(...toward);
  if (!long) return undefined;
  const [x, y] = [toward[0] / long, toward[1] / long];
  const span = Math.min(width / Math.abs(x || 1e-9), height / Math.abs(y || 1e-9));
  return { out: [-x * span, -y * span], from: dot ?? [x * span, y * span], dot: !!dot };
}

/** `t`：过了全程的几成 */
export function slidePose({ out, from, dot }: Slide, t: number): SlidePose {
  const k = smooth(clamp(t));
  return {
    old: {
      at: [out[0] * k, out[1] * k],
      scale: mix(1, 0.9, k),
      level: 1 - smooth(clamp((k - 0.4) / 0.5)),
      soft: clamp(k / 0.1),
    },
    next: {
      at: [from[0] * (1 - k), from[1] * (1 - k)],
      zoom: mix(1.35, 1, k),
      level: dot ? smooth(clamp((k - 0.05) / 0.45)) : 1,
    },
  };
}

/** 镜头挪到这一步该在的位置：目标在画面上挪开，远近差一点 */
export function slidCamera(camera: Camera, { at, zoom }: SlidePose['next'], view: View): Camera {
  const away = { ...camera, distance: camera.distance * zoom };
  const { right, up } = cameraAxes(away);
  const k = away.distance / focalLength(view);
  const shift = add(scale(right, at[0] * k), scale(up, -at[1] * k));
  return { ...away, target: subtract(away.target, shift) };
}

/** 虚化占画面的几成 */
const SOFT = 0.4;
/** 出发时的画面；`soft` 是滑开时落在后面的那两边渐隐的 */
export interface Ghost {
  full: HTMLCanvasElement;
  soft: HTMLCanvasElement;
}
/** 留下现在的画面 */
export function ghostOf(canvas: HTMLCanvasElement, { out: [dx, dy] }: Slide): Ghost {
  const { width, height } = canvas;
  const copy = (from: HTMLCanvasElement) => {
    const next = document.createElement('canvas');
    next.width = width;
    next.height = height;
    next.getContext('2d')!.drawImage(from, 0, 0);
    return next;
  };
  const full = copy(canvas);
  const soft = copy(full);
  const c = soft.getContext('2d')!;
  c.globalCompositeOperation = 'destination-out';
  for (const [ax, ay, bx, by] of [
    [dx > 0 ? 0 : width, 0, dx > 0 ? width * SOFT : width * (1 - SOFT), 0],
    [0, dy > 0 ? 0 : height, 0, dy > 0 ? height * SOFT : height * (1 - SOFT)],
  ] as const) {
    const fade = c.createLinearGradient(ax, ay, bx, by);
    fade.addColorStop(0, '#000000');
    fade.addColorStop(1, '#00000000');
    c.fillStyle = fade;
    c.fillRect(0, 0, width, height);
  }
  return { full, soft };
}

/** 出发时的画面滑出去 */
export function drawGhost(
  c: CanvasRenderingContext2D,
  { full, soft }: Ghost,
  { at, scale: size, level, soft: share }: SlidePose['old'],
  { width, height }: View,
) {
  if (!level) return;
  const [wide, high] = [width * size, height * size];
  const [left, top] = [(width - wide) / 2 + at[0], (height - high) / 2 + at[1]];
  c.globalAlpha = level;
  c.drawImage(soft, left, top, wide, high);
  if (share < 1) {
    c.globalAlpha = level * (1 - share);
    c.drawImage(full, left, top, wide, high);
  }
  c.globalAlpha = 1;
}
