import { shallowRef, watch } from 'vue';
import { pickLocale } from '@/core/sde/locale';
import { getGroup } from '@/core/sde/queries';
import { useLanguageStore } from '@/core/settings/LanguageStore';

/** 按 SDE 分组写船型的名称；还没取到或取不到的先没有 */
export function useGroupNames(ids: () => readonly number[]) {
  const langStore = useLanguageStore();
  const names = shallowRef<ReadonlyMap<number, string>>(new Map());
  watch(
    [() => [...new Set(ids())].sort((a, b) => a - b).join(), () => langStore.getShortLocale()],
    async ([key, lang], _, onCleanup) => {
      let stale = false;
      onCleanup(() => (stale = true));
      const found = await Promise.all(
        key
          .split(',')
          .filter(Boolean)
          .map(async (id) => {
            const group = await getGroup(Number(id)).catch(() => undefined);
            return [Number(id), pickLocale(group?.name, lang)] as const;
          }),
      );
      if (!stale) names.value = new Map(found.filter(([, name]) => name));
    },
    { immediate: true },
  );
  return names;
}
