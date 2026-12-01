<template>
  <span class="type-label">
    <img v-if="icon" :src="icon" alt="" loading="lazy" class="type-label-icon" />
    <span>{{ name }}</span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { getImageUrl } from '@/api/eis';

/** 表格里的物品名：前面带游戏内图标 */
const props = defineProps<{
  typeId: number;
  name: string;
}>();

const icon = computed(() => {
  try {
    return getImageUrl({ id: props.typeId, category: 'types', variation: 'icon', size: 64 });
  } catch {
    return '';
  }
});
</script>

<style scoped>
.type-label {
  display: inline-flex;
  align-items: center;
  gap: var(--s3);
}

.type-label-icon {
  width: 24px;
  height: 24px;
  flex: none;
}
</style>
