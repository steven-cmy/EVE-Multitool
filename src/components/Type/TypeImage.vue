<script setup lang="ts">
import { computed } from 'vue';
import { getImageUrl } from '@/core/images';

const { typeid } = defineProps({
  typeid: {
    type: Number,
    required: true,
  },
  alt: String,
});

const FALLBACK = `${import.meta.env.BASE_URL}images/0_64.png`;

// typeID 0 等非正数会让 getImageUrl 抛错（/type/0 是 SDE 里的 #System）；回退到占位图
const icon = computed(() => {
  try {
    return getImageUrl({ id: typeid, variation: 'icon', category: 'types' });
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
