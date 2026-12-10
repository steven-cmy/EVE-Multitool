import { computed, onMounted, ref } from 'vue';
import { getSearchRowMap, searchRowName, type SdeSearchRow } from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';

/** 物品名查询（用搜索索引一次读完，不逐个请求）；索引没读到前返回 typeID 文本 */
export function useTypeNames() {
  const lang = computed(() => useLanguageStore().getShortLocale() ?? 'en');
  const rows = ref<Map<number, SdeSearchRow>>(new Map());
  const error = ref<string>();
  onMounted(async () => {
    try {
      rows.value = await getSearchRowMap();
    } catch (e) {
      error.value = (e as Error).message;
    }
  });
  const nameOf = (typeID: number): string => {
    const row = rows.value.get(typeID);
    return row ? searchRowName(row, lang.value) : String(typeID);
  };
  const rowOf = (typeID: number) => rows.value.get(typeID);
  return { nameOf, rowOf, error, ready: computed(() => rows.value.size > 0) };
}
