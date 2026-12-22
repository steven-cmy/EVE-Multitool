import { computed, onMounted, ref, shallowRef } from 'vue';
import { listCategories, listGroupsByCategory, pickLocale, type SdeGroup } from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';

/** SDE 的全部物品组和分类名（一次读完，按当前语言显示） */
export function useGroups() {
  const language = useLanguageStore();
  const lang = computed(() => language.getShortLocale() ?? 'en');
  const groups = shallowRef<SdeGroup[]>([]);
  const categories = shallowRef(new Map<number, Parameters<typeof pickLocale>[0]>());
  const failed = ref(false);
  const byID = computed(() => new Map(groups.value.map((group) => [group.groupID, group])));

  async function load() {
    failed.value = false;
    try {
      const rows = await listCategories();
      const lists = await Promise.all(rows.map((row) => listGroupsByCategory(row.categoryID)));
      categories.value = new Map(rows.map((row) => [row.categoryID, row.name]));
      groups.value = lists.flat();
    } catch (error) {
      console.warn('[overview] could not load item groups:', error);
      failed.value = true;
    }
  }
  onMounted(load);

  return {
    groups,
    failed,
    load,
    groupName: (id: number) => pickLocale(byID.value.get(id)?.name, lang.value) || `#${id}`,
    /** 搜索同时认英文名 */
    groupSearch: (id: number) =>
      `${pickLocale(byID.value.get(id)?.name, lang.value)} ${byID.value.get(id)?.name.en ?? ''} ${id}`.toLowerCase(),
    categoryName: (id: number) => pickLocale(categories.value.get(id), lang.value),
  };
}

export type Groups = ReturnType<typeof useGroups>;
