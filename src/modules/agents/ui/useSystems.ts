import { computed, shallowRef } from 'vue';
import { loadSystemsIndex, systemRowName } from '@/core/sde/industry';
import type { SdeSystemSearchRow } from '@/core/sde/types';
import { useLanguageStore } from '@/core/settings/LanguageStore';

const rows = shallowRef<ReadonlyMap<number, SdeSystemSearchRow>>(new Map());

/** 星系的名字和安全等级；读不到时名字先写编号 */
export function useSystems() {
  const language = useLanguageStore();
  const lang = computed(() => language.getNameLang());
  if (!rows.value.size) {
    loadSystemsIndex()
      .then(({ systems }) => (rows.value = new Map(systems.map((row) => [row[0], row]))))
      .catch(() => undefined);
  }
  const systemName = (id: number, inLang = lang.value): string => {
    const row = rows.value.get(id);
    return row ? systemRowName(row, inLang) : String(id);
  };
  const securityOf = (id: number): number | undefined => rows.value.get(id)?.[4];
  return { systemName, securityOf };
}
