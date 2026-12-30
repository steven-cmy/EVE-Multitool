import type { SiteWave } from '@/modules/fitting';
import type { Group } from './spawns';

/** 一间里能单独勾选的一份：第几波、炮台、后来的增援、没写第几波的 */
export interface Slot {
  key: SiteWave;
  groups: Group[];
}
/** 一间（或 wiki 写的、对不上的一间）里的怪，按波次分好 */
export interface Place {
  key: string;
  room?: number;
  place?: string;
  slots: Slot[];
}
/** 几份同时在场 */
export type Stack = readonly SiteWave[];

export const MODES = ['each', 'pairs', 'all', 'pick'] as const;
export type Mode = (typeof MODES)[number];

const ORDER = { sentries: -1, later: 1e6, unknown: 1e6 + 1 };
const rank = (key: SiteWave) => (typeof key === 'number' ? key : ORDER[key]);

/** 客户端已经摆着的炮台，wiki 又写了一遍的不重复算 */
function withoutPlaced(groups: readonly Group[]): Group[] {
  const placed = new Set(
    groups
      .filter(({ sentries }) => sentries)
      .flatMap(({ rats }) => rats.flatMap(({ kinds }) => kinds.map(({ id }) => id))),
  );
  return groups.flatMap((group) => {
    if (group.sentries) return [group];
    const rats = group.rats.filter(({ kinds }) => !kinds.some(({ id }) => placed.has(id)));
    return rats.length ? [rats.length === group.rats.length ? group : { ...group, rats }] : [];
  });
}

/** 写“第 2 到 4 波”的每一波都有；“以后都是”的到写了的最后一波为止 */
function wavesOf({ sentries, wave, until, later }: Group, last: number): SiteWave[] {
  if (sentries) return ['sentries'];
  if (wave === undefined) return [later ? 'later' : 'unknown'];
  const end = Math.max(wave, Math.min(until ?? wave, last));
  return Array.from({ length: end - wave + 1 }, (_, i) => wave + i);
}

export function placesOf(groups: readonly Group[]): Place[] {
  const found = new Map<string, Group[]>();
  for (const group of groups) {
    const key = `${group.room ?? group.place ?? '?'}`;
    found.set(key, [...(found.get(key) ?? []), group]);
  }
  return [...found]
    .map(([key, all]): Place => {
      const mine = withoutPlaced(all);
      const last = Math.max(
        0,
        ...mine.flatMap(({ wave, until }) => [wave ?? 0, until === Infinity ? 0 : (until ?? 0)]),
      );
      const slots = new Map<SiteWave, Group[]>();
      for (const group of mine)
        for (const wave of wavesOf(group, last))
          slots.set(wave, [...(slots.get(wave) ?? []), group]);
      return {
        key,
        room: all[0]!.room,
        place: all[0]!.place,
        slots: [...slots]
          .map(([wave, list]) => ({ key: wave, groups: list }))
          .sort((a, b) => rank(a.key) - rank(b.key)),
      };
    })
    .sort((a, b) => (a.room ?? Infinity) - (b.room ?? Infinity) || 0);
}

const wavesIn = ({ slots }: Place) =>
  slots.flatMap(({ key }) => (typeof key === 'number' ? [key] : []));
const everything = ({ slots }: Place): Stack => slots.map(({ key }) => key);
/** 炮台一直在，和最早的那几波算在一起 */
const withSentries = (place: Place, keys: Stack): Stack =>
  place.slots[0]?.key === 'sentries' && keys[0] === wavesIn(place)[0]
    ? ['sentries', ...keys]
    : keys;

/** 只缺波次时只能整间一起算 */
export function modesOf(place: Place): Mode[] {
  const waves = wavesIn(place).length;
  if (!waves) return ['all'];
  if (waves > 1) return [...MODES];
  return place.slots.length > 1 ? ['each', 'all', 'pick'] : ['each'];
}

/** 每种叠加默认算哪几份 */
export function stacksOf(place: Place, mode: Mode, picked: Stack = []): Stack[] {
  const waves = wavesIn(place);
  if (mode === 'all') return [everything(place)];
  if (mode === 'pick') {
    const keys = everything(place).filter((key) => picked.includes(key));
    return keys.length ? [keys] : [];
  }
  if (mode === 'pairs')
    return waves.slice(1).map((wave, i) => withSentries(place, [waves[i]!, wave]));
  return [
    ...waves.map((wave) => withSentries(place, [wave])),
    ...everything(place)
      .filter((key) => key === 'later' || key === 'unknown')
      .map((key) => [key]),
  ];
}

/** 从第一波开始一波一波往上叠；用来找最多能叠到第几波 */
export const climb = (place: Place): Stack[] => {
  const waves = wavesIn(place);
  return waves.length > 1 ? waves.map((_, i) => withSentries(place, waves.slice(0, i + 1))) : [];
};

/** 正好是整间的写成 all */
export const isWhole = (place: Place, stack: Stack) =>
  place.slots.length > 1 && stack.length === place.slots.length;
