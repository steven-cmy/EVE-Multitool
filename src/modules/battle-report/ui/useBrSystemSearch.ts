import { ref, computed } from 'vue';
import { type SdeSystemSearchRow, searchSystems, systemRowName } from '@/core/industry';
import { useBrBase } from '@/modules/battle-report/ui/useBrBase';
import { useBrNames } from '@/modules/battle-report/ui/useBrNames';

export type BrSystemSearchDeps = Pick<
  ReturnType<typeof useBrBase>,
  'systemIDs' | 'systemRows' | 'lang'
> &
  Pick<ReturnType<typeof useBrNames>, 'systemName'>;

export function useBrSystemSearch(deps: BrSystemSearchDeps) {
  const { systemIDs, systemRows, lang, systemName } = deps;
  // 星系搜索
  const systemSearchRows = ref<SdeSystemSearchRow[]>([]);
  const systemLoading = ref(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onSystemSearch = (query: string) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      if (!query.trim()) return;
      systemLoading.value = true;
      try {
        systemSearchRows.value = await searchSystems(query.trim());
      } finally {
        systemLoading.value = false;
      }
    }, 200);
  };
  const systemOptions = computed(() => {
    const list = [...systemSearchRows.value];
    for (const id of systemIDs.value) {
      const chosen = systemRows.value.get(id);
      if (chosen && !list.some((row) => row[0] === chosen[0])) list.unshift(chosen);
    }
    return list.map((row) => ({
      value: row[0],
      label: `${systemRowName(row, lang.value)} (${row[4].toFixed(2)})`,
    }));
  });

  const systemList = (ids: number[]) => ids.map((id) => systemName(id)).join(' → ');
  return { systemSearchRows, systemLoading, onSystemSearch, systemOptions, systemList };
}
