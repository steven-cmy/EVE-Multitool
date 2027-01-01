import type { Room, Spawn } from './data';
import type { Group } from './spawns';

/**
 * 一处刷怪点的怪什么时候刷：
 * initial 一开始就在；numbered 第几波到第几波；later 触发后才刷，不知道第几波；
 * unclear 怪本身不用触发，摆放物却要等或要触发，攻略里两种说法都有。
 */
export type When =
  { kind: 'initial' | 'later' | 'unclear' } | { kind: 'numbered'; from: number; to: number };

/** 客户端里这一间的怪全是触发后才刷的：进场时没有怪，wiki 说的初始波其实是第 1 波 */
export const startsEmpty = ({ spawns }: Pick<Room, 'spawns'>): boolean =>
  spawns.length > 0 &&
  spawns.every(({ entries }) => entries && !entries.initial && !entries.unclear && entries.later);

/** wiki 写的这一间最后一波；没有写、写“以后都是”时是 0 */
function lastWave(groups: readonly Group[]): number {
  const last = Math.max(0, ...groups.map(({ wave, until }) => until ?? wave ?? 0));
  return Number.isFinite(last) ? last : 0;
}

/**
 * 编号只在两种情况下写：客户端的备注里写了；或者这一间只有一处后来才刷怪，wiki 又写了有几波，
 * 那几波只能都刷在这里。其余的不猜。`groups` 是整个副本的（buildPlan）。
 */
export function whenOf(spawn: Spawn, room: Room, groups: readonly Group[]): When[] {
  const { entries } = spawn;
  if (!entries) return [];
  const found: When[] = [];
  if (entries.initial) found.push({ kind: 'initial' });
  if (entries.later) found.push(...laterOf(spawn, room, groups));
  if (entries.unclear) found.push({ kind: 'unclear' });
  return found;
}

function laterOf({ entries, waves = [] }: Spawn, room: Room, groups: readonly Group[]): When[] {
  const count = entries!.later;
  if (waves.length) {
    const noted: Extract<When, { kind: 'numbered' }>[] = [];
    for (const wave of waves) {
      const last = noted[noted.length - 1];
      // 连着的合成一段
      if (last && last.to + 1 === wave) last.to = wave;
      else noted.push({ kind: 'numbered', from: wave, to: wave });
    }
    return waves.length < count ? [...noted, { kind: 'later' }] : noted;
  }
  const mine = groups.filter(
    (group) =>
      group.room === room.index &&
      !group.sentries &&
      group.rats.some(({ friend, size }) => !friend && size !== 'sentry'),
  );
  const last = lastWave(mine);
  const alone = room.spawns.filter((spot) => spot.entries?.later).length === 1;
  /** 客户端说一开始就有怪，wiki 却没有写初始波：两边的编号对不上 */
  const disagree =
    room.spawns.some((spot) => spot.entries?.initial) && !mine.some(({ wave }) => wave === 0);
  return last && alone && !disagree && count >= last
    ? [{ kind: 'numbered', from: 1, to: last }]
    : [{ kind: 'later' }];
}
