/**
 * 从一个星系移到另一个星系的镜头（纯函数）：拉远，朝目标平移，再靠近。
 * 位置用光年，和背景里的星系同一套；离焦点的远近用米，和系内地图一样。
 */
import type { Spot } from './gateLines';
import { length, scale, subtract, type Vec3 } from './orbit';
import { FLAT_SCALE } from './sky';

/** 镜头对着哪里：真实坐标，和平面布局里的位置 */
export interface Place {
  at: Vec3;
  flat: Spot;
}

export interface JourneyPose extends Place {
  /** 离焦点多远（米） */
  distance: number;
  /** 平面布局 1 光年画成多少像素 */
  scale: number;
}

export interface JourneyPath {
  from: JourneyPose;
  to: Place;
  /** 拉到最远时 */
  peak: Pick<JourneyPose, 'distance' | 'scale'>;
  ms: number;
}

/** 各段占全程的几成；平移和拉远、靠近都重叠一点，中间不停顿 */
const OUT = 0.42;
const PAN = [0.2, 0.7] as const;
/** 最早什么时候开始靠近。目标的数据没到就停在最远处等 */
export const LAND_FROM = 0.55;
const LAND = 1 - LAND_FROM;
/** 平移到这时已经到了目标上方 */
export const PAN_DONE = PAN[1];

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const smooth = (t: number) => t * t * (3 - 2 * t);
/** 看得见星系的那一头慢一些：距离跨四个数量级，一半以上的路程里画面上只有圆点 */
const leave = (t: number) => 1 - smooth((1 - t) ** 0.7);
const arrive = (t: number) => smooth(t ** 0.7);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const mixLog = (a: number, b: number, k: number) => a * (b / a) ** k;

/** 远的久一些，最多 1 秒 */
export const journeyMs = (lightYears: number): number =>
  700 + Math.min(300, 60 * Math.log2(1 + lightYears));

/** `focal`：焦距；`short`：画面较短的一边；`lightYear`：1 光年是多少米 */
export function planJourney(
  from: JourneyPose,
  to: Place,
  { focal, short, lightYear }: { focal: number; short: number; lightYear: number },
): JourneyPath {
  // 平移的这一段在最远处占画面的三成
  const room = short * 0.3;
  const long = length(subtract(to.at, from.at));
  const flat = Math.hypot(to.flat[0] - from.flat[0], to.flat[1] - from.flat[1]);
  return {
    from,
    to,
    peak: {
      distance: (Math.max(long, 0.5) * lightYear * focal) / room,
      scale: Math.min(FLAT_SCALE, room / Math.max(flat, 1e-3)),
    },
    ms: journeyMs(long),
  };
}

/** `t`：出发后过了全程的几成；`landing`：开始靠近后过了几成，停在多远 */
export function journeyPose(
  { from, to, peak }: JourneyPath,
  t: number,
  landing?: { t: number; distance: number },
): JourneyPose {
  const out = leave(clamp(t / OUT));
  const pan = smooth(clamp((t - PAN[0]) / (PAN[1] - PAN[0])));
  const distance = mixLog(from.distance, peak.distance, out);
  const size = mixLog(from.scale, peak.scale, out);
  const near = landing ? arrive(clamp(landing.t / LAND)) : 0;
  const away = landing ? mixLog(distance, landing.distance, near) : distance;
  // 还近的时候少移一些：画面上移得一样快，出发的和要到的星系不会一下子甩出画面
  const zoom = Math.min(1, away / peak.distance);
  const real = landing ? 1 - (1 - pan) * zoom : pan * zoom;
  return {
    at: [0, 1, 2].map((i) => mix(from.at[i]!, to.at[i]!, real)) as unknown as Vec3,
    flat: [mix(from.flat[0], to.flat[0], pan), mix(from.flat[1], to.flat[1], pan)],
    distance: away,
    scale: mixLog(size, FLAT_SCALE, near),
  };
}

export const landed = (t: number): boolean => t >= LAND;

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
