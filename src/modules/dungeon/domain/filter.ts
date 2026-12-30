import type { LocationQuery, LocationQueryRaw } from 'vue-router';
import type { Localized } from '@/core/sde/types';
import type { Mission, Site } from './data';

export const LEVELS = [1, 2, 3, 4, 5] as const;

/** 站点和任务的筛选条件，只存在网址里；任务没有种类 */
export interface DungeonFilter {
  q: string;
  kind?: number;
  faction?: number;
  levels: number[];
}

const first = (value: LocationQuery[string]): string =>
  (Array.isArray(value) ? value[0] : value) ?? '';
const id = (value: LocationQuery[string]) =>
  Number(/^\d{1,9}$/.exec(first(value))?.[0]) || undefined;

export const parseFilter = (query: LocationQuery): DungeonFilter => ({
  q: first(query.q),
  kind: id(query.kind),
  faction: id(query.faction),
  levels: LEVELS.filter((level) => first(query.level).split(',').includes(String(level))),
});

export const filterQuery = ({ q, kind, faction, levels }: DungeonFilter): LocationQueryRaw => ({
  ...(q && { q }),
  ...(kind && { kind }),
  ...(faction && { faction }),
  ...(levels.length && { level: levels.join() }),
});

/** 界面语言的名称和英文名都认；几个词都要有，先后不限 */
const matcher = (q: string, lang: string) => {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return (name: Localized) => {
    if (!words.length) return true;
    const text = `${name[lang as keyof Localized] ?? ''} ${name.en ?? ''}`.toLowerCase();
    return words.every((word) => text.includes(word));
  };
};

export function filterRows<T extends Site | Mission>(
  rows: readonly T[],
  { q, kind, faction, levels }: DungeonFilter,
  lang: string,
): T[] {
  const named = matcher(q, lang);
  return rows.filter(
    (row) =>
      (!faction || row.factionID === faction) &&
      (!levels.length || levels.includes(row.level)) &&
      (!kind || !('kind' in row) || row.kind === kind) &&
      named(row.name),
  );
}

/** 名称相同的排在一起，再按难度、编号 */
export const sortByName = <T extends Site | Mission>(
  rows: readonly T[],
  nameOf: (row: T) => string,
  lang: string,
): T[] => {
  const { compare } = new Intl.Collator(lang, { numeric: true });
  return rows
    .map((row) => ({ row, name: nameOf(row) }))
    .sort((a, b) => compare(a.name, b.name) || a.row.level - b.row.level || a.row.id - b.row.id)
    .map(({ row }) => row);
};
