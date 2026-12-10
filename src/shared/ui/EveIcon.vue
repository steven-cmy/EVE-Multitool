<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Component } from 'vue';
import { getImageUrl } from '@/core/images';

/** 游戏内物品图标；没有指定物品或加载失败时用兜底图标 */
const props = defineProps<{
  typeId?: number;
  fallback: Component;
  size: number;
}>();

const failed = ref(false);
watch(() => props.typeId, () => (failed.value = false));

const src = computed(() => {
  if (!props.typeId) return undefined;
  try {
    return getImageUrl({ category: 'types', id: props.typeId, variation: 'icon', size: 64 });
  } catch {
    return undefined;
  }
});
</script>

<template>
  <img
    v-if="src && !failed"
    :src="src"
    :width="size"
    :height="size"
    alt=""
    aria-hidden="true"
    loading="lazy"
    class="eve-icon"
    @error="failed = true"
  />
  <n-icon v-else :component="fallback" :size="size" aria-hidden="true" />
</template>

<style scoped>
.eve-icon {
  display: block;
  object-fit: contain;
}
</style>
