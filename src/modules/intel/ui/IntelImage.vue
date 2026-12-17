<script setup lang="ts">
import { computed } from 'vue';
import { getImageUrl, type CATEGORY } from '@/core/images';

const props = defineProps<{ category: CATEGORY; id: number; size?: number }>();
const px = computed(() => props.size ?? 24);
const src = computed(() =>
  getImageUrl({
    category: props.category,
    id: props.id,
    size: [32, 64, 128, 256].find((size) => size >= px.value * 2) ?? 256,
  }),
);
</script>

<template>
  <img :src="src" :width="px" :height="px" alt="" loading="lazy" class="intel-img" />
</template>

<style scoped>
.intel-img {
  flex: none;
  border-radius: 2px;
  vertical-align: middle;
}
</style>
