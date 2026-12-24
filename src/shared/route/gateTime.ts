/**
 * 路上要多久（纯函数），星图和生产计划的物流共用，同一条路线两边算出来一样。
 *
 * - 过门：每个星系从进来的星门跃迁到出去的星门，按两座星门的真实距离算；加上对齐，和每道门的通过时间。
 * - 跳跃：每跳的通过时间，加上下一跳之前必须干等的冷却。过门的时候冷却照常在走，不重复算。
 * - 都是估算：路上不停、不出事；从哪里出发、停在哪里不知道，头尾两段跃迁按平均距离。
 *   跳跃落地后去下一个起跳点的时间没有计入。
 *
 * 跃迁分加速、巡航、减速三段，对齐时间 = −ln(0.25) × 惯性系数 × 质量 ÷ 10^6（EVE University：Warp time calculation、Acceleration）。
 */
import type { GateDistance } from '@/core/sde/gatePositions';
import { jumpTimers, type JumpTimer } from './jumpCost';

const AU = 149_597_870_700;
/** 不知道距离时一次跃迁按多远算：SDE 里同星系星门两两距离的中位数约 24 AU */
export const AVERAGE_WARP_AU = 24;
/** 通过时间：过一次星门、或跳跃一次要几秒，用户可以改 */
export const DEFAULT_PASS_SECONDS = 5;

/** 算路上时间要用的船 */
export interface Flight {
  /** 对齐时间，秒 */
  align: number;
  /** 跃迁速度，AU/s */
  warp: number;
  /** 最大速度，m/s */
  speed: number;
}

export const alignSeconds = (ship: { mass: number; agility: number }): number =>
  -Math.log(0.25) * ship.agility * ship.mass * 1e-6;

export interface FlightSkills {
  /** 飞船操控学 */
  command: number;
  /** 规避操作 */
  evasive: number;
  /** 高级飞船操控学；只对旗舰尺寸的船有用 */
  advanced: number;
  /** 战略货舰对应的种族货舰技能；别的船填 0 */
  freighter: number;
}
/** 算上技能的惯性系数 */
export const skilledAgility = (agility: number, skills: FlightSkills): number =>
  agility *
  (1 - 0.02 * skills.command) *
  (1 - 0.05 * skills.evasive) *
  (1 - 0.05 * skills.advanced) *
  (1 - 0.05 * skills.freighter);

export function warpSeconds(distanceAu: number, warp: number, speed: number): number {
  if (distanceAu <= 0) return 0;
  const accel = warp;
  const decel = Math.min(warp / 3, 2);
  const exit = Math.min(100, speed / 2);
  const distance = distanceAu * AU;
  const top = warp * AU;
  const slowing = top / decel;
  if (distance < AU + slowing) {
    // 短途到不了最高速度
    const peak = (distance * accel * decel) / (accel + decel);
    return Math.max(0, Math.log(peak / accel) / accel + Math.log(peak / exit) / decel);
  }
  return Math.log(AU) / accel + Math.log(top / exit) / decel + (distance - AU - slowing) / top;
}

/**
 * 一段过门路线要跃迁几次、各多远（AU）。
 * before：起点是从哪个星系过门进来的；last：这是全程最后一段，要多一次跃迁到目的地。
 */
export function gateWarps(
  route: readonly number[],
  distance: GateDistance | undefined,
  { before, last = true }: { before?: number; last?: boolean } = {},
): number[] {
  if (route.length < 2) return [];
  const warps = route.slice(1).map((next, index) => {
    const came = index ? route[index - 1] : before;
    if (came === next) return 0;
    return (came && distance?.(route[index]!, came, next)) ?? AVERAGE_WARP_AU;
  });
  return last ? [...warps, AVERAGE_WARP_AU] : warps;
}

const cruise = (flight: Flight, warps: readonly number[]): number =>
  warps.reduce(
    (sum, au) => sum + (au > 0 ? flight.align + warpSeconds(au, flight.warp, flight.speed) : 0),
    0,
  );

/** 过门段：gates 道门，warps 是途中每一次跃迁，pass 是通过时间 */
export const gateSeconds = (
  flight: Flight,
  gates: number,
  warps: readonly number[],
  pass = DEFAULT_PASS_SECONDS,
): number => cruise(flight, warps) + gates * pass;

export type TimedLeg =
  | { kind: 'gate'; gates: number; warps: readonly number[] }
  | { kind: 'jump'; lightYears: readonly number[] };

export interface LegTime {
  /** 过门，或跳跃的通过时间，秒 */
  travel: number;
  /** 这一段的跳跃之后还要干等的冷却，秒；中间过门用掉的已经减去 */
  wait: number;
  /** 跳跃段每一跳的冷却和疲劳 */
  timers: JumpTimer[];
}
export interface RouteTime {
  legs: LegTime[];
  /** 过门段合计，秒；没有船的数据时是 NaN */
  gate: number;
  /** 跳跃的通过时间合计，秒 */
  jump: number;
  wait: number;
  total: number;
  /** 到达时还剩的疲劳，分钟 */
  fatigue: number;
}

/** 全程的时间。没有 flight 时过门段是 NaN，冷却按过门不花时间算 */
export function routeTime(
  legs: readonly TimedLeg[],
  flight: Flight | undefined,
  { multiplier = 1, pass = DEFAULT_PASS_SECONDS }: { multiplier?: number; pass?: number } = {},
): RouteTime {
  const gateOf = (leg: TimedLeg) =>
    leg.kind === 'gate'
      ? flight
        ? gateSeconds(flight, leg.gates, leg.warps, pass)
        : Number.NaN
      : 0;
  const hops: number[] = [];
  /** 每一跳之后、下一跳之前过门用掉几分钟 */
  const busy: number[] = [];
  for (const leg of legs) {
    if (leg.kind === 'jump') {
      for (const ly of leg.lightYears) {
        hops.push(ly);
        busy.push(0);
      }
    } else if (busy.length) {
      busy[busy.length - 1]! += (gateOf(leg) || 0) / 60;
    }
  }
  const timers = jumpTimers(hops, multiplier, busy);
  let at = 0;
  const times = legs.map((leg): LegTime => {
    if (leg.kind === 'gate') return { travel: gateOf(leg), wait: 0, timers: [] };
    const mine = timers.slice(at, at + leg.lightYears.length);
    // 最后一跳之后不用等
    const wait = mine.reduce(
      (sum, timer, index) => sum + (at + index < timers.length - 1 ? timer.wait * 60 : 0),
      0,
    );
    at += leg.lightYears.length;
    return { travel: leg.lightYears.length * pass, wait, timers: mine };
  });
  const sum = (kind: TimedLeg['kind']) =>
    times.reduce((total, time, index) => total + (legs[index]!.kind === kind ? time.travel : 0), 0);
  const [gate, jump, wait] = [sum('gate'), sum('jump'), times.reduce((s, t) => s + t.wait, 0)];
  const fatigue = timers.length
    ? Math.max(0, timers[timers.length - 1]!.fatigue - busy[busy.length - 1]!)
    : 0;
  return { legs: times, gate, jump, wait, total: gate + jump + wait, fatigue };
}
