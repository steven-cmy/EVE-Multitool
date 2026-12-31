import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { npcEntityName } from '@/core/sde/npcNames';
import type { Mission, Site } from '../domain/data';
import { filterRows, parseFilter, sortByName } from '../domain/filter';
import type { useDungeonText } from './useDungeons';

/** 按网址里的条件筛出来的行，和势力的选项 */
export function useDungeonFilter<T extends Site | Mission>(
  rows: () => readonly T[],
  { lang, official }: Pick<ReturnType<typeof useDungeonText>, 'lang' | 'official'>,
) {
  const route = useRoute();
  const filter = computed(() => parseFilter(route.query));
  /** 排序只看名称，筛选时不用重排 */
  const sorted = computed(() => sortByName(rows(), (row) => official(row.name), lang.value));
  const found = computed(() => filterRows(sorted.value, filter.value, lang.value));
  const factions = computed(() =>
    [...new Set(rows().map(({ factionID }) => factionID))]
      .filter((id) => id > 0)
      .map((id) => ({ value: id, label: npcEntityName(id, lang.value) ?? String(id) }))
      .sort((a, b) => a.label.localeCompare(b.label, lang.value)),
  );
  return { filter, found, factions };
}
