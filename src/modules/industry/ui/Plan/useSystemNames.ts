import { ref, watch } from 'vue';
import { getSystemRow, systemRowName, type SdeSystemSearchRow } from '@/core/industry';
import { useLanguageStore } from '@/core/settings/LanguageStore';

/** 星系名称，跟着界面语言；还没读到时是“…” */
export function useSystemNames(ids: () => number[]) {
  const language = useLanguageStore();
  const rows = ref(new Map<number, SdeSystemSearchRow>());
  watch(
    () => ids().join(),
    async () => {
      const missing = [...new Set(ids())].filter((id) => !rows.value.has(id));
      const found = await Promise.all(missing.map(async (id) => [id, await getSystemRow(id).catch(() => undefined)] as const));
      const next = new Map(rows.value);
      for (const [id, row] of found) if (row) next.set(id, row);
      rows.value = next;
    },
    { immediate: true },
  );
  return (id: number): string => {
    const row = rows.value.get(id);
    return row ? systemRowName(row, language.getShortLocale() ?? 'en') : '…';
  };
}
