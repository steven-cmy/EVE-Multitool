/** 飞行滑杆：一根管停靠、航速和跃迁三种状态。位置从 0 到 100 */
import type { Flight } from './ModelScene';

/** 航速占这一段，左边是停靠，右边是跃迁 */
export const CRUISE = [5, 95] as const;
/** 两头各有阻力：拖过中间才吸进去；吸住以后要拖出更远才放开 */
const DOCK = { enter: 2.5, leave: 4 };
const WARP = { enter: 97.5, leave: 96 };
/** 方向键一次走多少航速，翻页键走多少 */
const STEP = 0.05;
const PAGE = 0.2;

/** 这件模型有没有停靠、跃迁 */
export interface FlightEnds {
  docks: boolean;
  warps: boolean;
}

const share = (at: number): number => {
  const [from, to] = CRUISE;
  return Math.min(1, Math.max(0, Number(((at - from) / (to - from)).toFixed(3))));
};

export const placeOf = (flight: Flight): number =>
  flight === 'docked' ? 0 : flight === 'warp' ? 100 : CRUISE[0] + (CRUISE[1] - CRUISE[0]) * flight;

/** 拖到 `at` 时是哪种状态；没过阻力的停在两头 */
export function dragFlight(from: Flight, at: number, { docks, warps }: FlightEnds): Flight {
  if (docks && at < (from === 'docked' ? DOCK.leave : DOCK.enter)) return 'docked';
  if (warps && at > (from === 'warp' ? WARP.leave : WARP.enter)) return 'warp';
  return share(at);
}

/** 键盘。按住不放时停在两头，松开再按一下才进停靠或跃迁；不管的键返回 undefined */
export function keyFlight(
  from: Flight,
  key: string,
  held: boolean,
  { docks, warps }: FlightEnds,
): Flight | undefined {
  const by = {
    ArrowRight: STEP,
    ArrowUp: STEP,
    PageUp: PAGE,
    End: 1,
    ArrowLeft: -STEP,
    ArrowDown: -STEP,
    PageDown: -PAGE,
    Home: -1,
  }[key];
  if (by === undefined) return undefined;
  if (from === 'docked') return by > 0 && !held ? 0 : from;
  if (from === 'warp') return by < 0 && !held ? 1 : from;
  if (by > 0 && from === 1) return warps && !held ? 'warp' : from;
  if (by < 0 && from === 0) return docks && !held ? 'docked' : from;
  return Math.min(1, Math.max(0, Number((from + by).toFixed(3))));
}
