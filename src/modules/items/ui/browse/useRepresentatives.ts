import { shallowRef, watch, type Ref } from 'vue';
import { getRepresentativeTypes, type RepresentativeTypes } from '@/core/sde';

/**
 * 分组图标用的代表物品，也用来判断分组是不是空的；显示未发布物品时把它们也算进去。
 * 图标是锦上添花：加载失败时保持原样，不影响列表。
 */
export function useRepresentatives(showUnpublished: Ref<boolean>) {
  const representatives = shallowRef<RepresentativeTypes>();
  watch(
    showUnpublished,
    async (include) => {
      try {
        const value = await getRepresentativeTypes(include);
        if (include === showUnpublished.value) representatives.value = value;
      } catch (error) {
        console.warn('[sde] representative types failed:', error);
      }
    },
    { immediate: true },
  );
  return representatives;
}
