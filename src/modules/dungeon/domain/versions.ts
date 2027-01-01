import type { Localized } from '@/core/sde/types';
import type { DungeonList, Mission, Site } from './data';

/** 站点就是副本自己；任务另有编号，几个任务可以用同一个副本 */
export const dungeonOf = (row: Site | Mission): number =>
  'dungeonID' in row ? row.dungeonID : row.id;

/** 和同名的其他版本的区别 */
export type Feature =
  /** wiki 的标题，或者只有这一版才有的建筑、星门 */
  | { kind: 'mark'; mark: string | Localized }
  /** 房间、炮台、箱子的数量 */
  | { kind: 'counts' }
  /** 看得见的都一样，按清单的先后写第几个 */
  | { kind: 'same'; number: number };
export interface Version<T extends Site | Mission = Site | Mission> {
  row: T;
  /** 势力和等级已经分得出来时没有 */
  feature?: Feature;
}

/** 游戏里叫同一个名字的几个副本，按清单的先后，包括 `self`；只有一个时是空的 */
export function versionsOf<T extends Site | Mission>(
  { marks }: Pick<DungeonList, 'marks'>,
  rows: readonly T[],
  self: T,
): Version<T>[] {
  // 同一个副本只算一次，用它自己的那一条
  const group = new Map([[dungeonOf(self), self]]);
  for (const row of rows)
    if (row.name.en === self.name.en && !group.has(dungeonOf(row))) group.set(dungeonOf(row), row);
  if (group.size < 2) return [];
  const same = [...group.values()].sort((a, b) => rows.indexOf(a) - rows.indexOf(b));
  const only = (keyOf: (row: T) => string, row: T) =>
    same.every((other) => other === row || keyOf(other) !== keyOf(row));
  const countsOf = ({ counts }: T) => [counts.rooms, counts.sentries, counts.boxes].join();
  const aboutOf = ({ factionID, level }: T) => [factionID, level].join();
  return same.map((row, i) => {
    const mark = marks.get(`${dungeonOf(row)} ${row.name.en}`);
    if (mark) return { row, feature: { kind: 'mark', mark } };
    if (row.counts.rooms && only(countsOf, row)) return { row, feature: { kind: 'counts' } };
    return only(aboutOf, row) ? { row } : { row, feature: { kind: 'same', number: i + 1 } };
  });
}
