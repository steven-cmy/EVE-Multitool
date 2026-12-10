<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { getImageUrl } from '@/core/images';

const props = defineProps<{ typeid: number; size?: number }>();

const failed = ref(false);

const src = computed(() => {
  try {
    return getImageUrl({
      category: 'types',
      id: props.typeid,
      variation: 'render',
      size: props.size ?? 512,
    });
  } catch {
    return '';
  }
});

watch(
  () => props.typeid,
  () => {
    failed.value = false;
  },
);
</script>

<template>
  <img v-if="src && !failed" :src="src" :alt="$t('types.renderAlt', { id: typeid })" loading="lazy" @error="failed = true" />
  <span v-else class="eve-render-fallback">◇</span>
</template>

<style scoped>
img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  filter: drop-shadow(0 0 40px rgba(120, 200, 255, 0.25));
}

.eve-render-fallback {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  color: var(--line-strong);
  font-size: 6.857rem;
}
</style>
