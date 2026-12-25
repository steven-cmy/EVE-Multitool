<script setup lang="ts">
import { computed, inject, type PropType } from 'vue';
import { getImageUrl } from '@/core/images';
import { BLUEPRINT_ICON, type TypeVariation } from './blueprintIcon';

const { typeid, variation } = defineProps({
  typeid: {
    type: Number,
    required: true,
  },
  alt: String,
  /** 蓝图用原版还是拷贝的图标 */
  variation: String as PropType<TypeVariation>,
});
const blueprintIcon = inject(BLUEPRINT_ICON, undefined);

const FALLBACK = `${import.meta.env.BASE_URL}images/0_64.png`;

// typeID 0 等非正数会让 getImageUrl 抛错（/type/0 是 SDE 里的 #System）；回退到占位图
const icon = computed(() => {
  try {
    return getImageUrl({ id: typeid, variation: variation ?? blueprintIcon?.(typeid) ?? 'icon', category: 'types' });
  } catch {
    return FALLBACK;
  }
});
</script>
<template>
  <n-image
    :src="icon"
    :fallback-src="FALLBACK"
    preview-disabled
    :alt="alt ?? $t('types.iconAlt', { id: typeid })"
  />
</template>
