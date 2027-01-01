/**
 * 从一个星系移到另一个星系（纯函数）：用多久、背景里的星系怎么按真实坐标从旁边经过、连线怎么转过去。
 * 两边的画面怎么滑在 src/shared/orbit/slide.ts。
 */
import type { Spot } from './gateLines';
import { clamp, mix, smooth } from '@/shared/orbit/slide';
import { add, length, scale, subtract, type Vec3 } from '@/shared/orbit/camera';

/** 远的久一些，最多 1 秒 */
export const journeyMs = (lightYears: number): number =>
  700 + Math.min(300, 60 * Math.log2(1 + lightYears));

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
