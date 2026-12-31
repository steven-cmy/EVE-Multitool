/**
 * 从一个星系移到另一个星系（纯函数）。原来的画面朝反方向滑出去，目标从那个方向滑进来，远近只差一点；
 * 滑多远按画面算，不按星系之间的真实距离。背景里的星系按真实坐标从旁边经过。
 */
import type { Spot } from './gateLines';
import { add, length, scale, subtract, type Vec3 } from '@/shared/orbit/camera';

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

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const smooth = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** 远的久一些，最多 1 秒 */
export const journeyMs = (lightYears: number): number =>
  700 + Math.min(300, 60 * Math.log2(1 + lightYears));

/**
 * `toward`：目标在画面上的哪个方向，没有方向时不能滑；`dot`：它原来在画面上的哪里，看不见时没有。
 * 滑动的距离是画面在这个方向上的整个长度，所以走到一半时两边各看得见一半
 */
export function planSlide(
  toward: Spot,
  { width, height }: { width: number; height: number },
  dot?: Spot,
): Slide | undefined {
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

/** 途中只经过这么远（光年）的星系：再远就快得看不清方向 */
const PASSING = 8;

/** 途中从哪里看背景里的星系，画多浓。离得远的：只走两头各一小段，中间淡掉 */
export function skyOnWay(from: Vec3, to: Vec3, t: number): { at: Vec3; level: number } {
  const k = smooth(clamp(t));
  const way = subtract(to, from);
  const long = length(way);
  if (long <= PASSING) return { at: add(from, scale(way, k)), level: 1 };
  const step = scale(way, PASSING / long);
  const at = k < 0.5 ? add(from, scale(step, k)) : add(to, scale(step, k - 1));
  return { at, level: clamp(Math.abs(k - 0.5) * 6) };
}

/** 途中经过星图平面布局上的哪里 */
export function flatOnWay(from: Spot, to: Spot, t: number): Spot {
  const k = smooth(clamp(t));
  return [mix(from[0], to[0], k), mix(from[1], to[1], k)];
}

/** 连线从一个方向转到另一个方向：沿着最短的弧，长度也跟着变 */
export function swing(start: Vec3, from: Vec3, to: Vec3, k: number): Vec3 {
  const [a, b] = [subtract(from, start), subtract(to, start)];
  const [la, lb] = [length(a), length(b)];
  if (!la || !lb || k >= 1) return to;
  const [u, w] = [scale(a, 1 / la), scale(b, 1 / lb)];
  const angle = Math.acos(Math.min(1, Math.max(-1, u[0] * w[0] + u[1] * w[1] + u[2] * w[2])));
  const sin = Math.sin(angle);
  // 几乎同向或正好相反时没有唯一的弧
  const [p, q] =
    sin > 1e-4 ? [Math.sin((1 - k) * angle) / sin, Math.sin(k * angle) / sin] : [1 - k, k];
  const long = mix(la, lb, k);
  return [0, 1, 2].map((i) => start[i]! + (u[i]! * p + w[i]! * q) * long) as unknown as Vec3;
}
