<template>
  <RouterLink :to="to" class="market-group-row">
    <span class="market-group-icon" aria-hidden="true">
      <img
        v-if="iconUrl && !failed"
        :src="iconUrl"
        alt=""
        width="32"
        height="32"
        loading="lazy"
        @error="failed = true"
      />
      <n-icon v-else size="20"><Package /></n-icon>
    </span>
    <span class="market-group-text">
      <span class="market-group-name">{{ name }}</span>
      <span class="market-group-desc">{{ description }}</span>
    </span>
    <span v-if="count !== undefined" class="market-group-count num">{{ count }}</span>
  </RouterLink>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Package } from '@vicons/tabler';
import type { RouteLocationRaw } from 'vue-router';
import { getImageUrl } from '@/api/eis';

const props = defineProps<{
  to: RouteLocationRaw;
  name: string;
  description?: string;
  count?: number;
  /** 用这个物品的图标代表分组；没有或加载失败时显示通用图标 */
  iconTypeId?: number;
}>();

const failed = ref(false);
watch(() => props.iconTypeId, () => (failed.value = false));

const iconUrl = computed(() =>
  props.iconTypeId
    ? getImageUrl({ id: props.iconTypeId, category: 'types', variation: 'icon', size: 32 })
    : undefined,
);
</script>

<style scoped>
.market-group-row {
  display: flex;
  align-items: center;
  gap: var(--s4);
  padding: var(--s3) var(--s4);
  border: 1px solid var(--line-soft);
  background: var(--panel-inset);
  color: var(--text);
  text-decoration: none;
}

.market-group-row:hover {
  border-color: var(--accent);
  background: var(--row-hover);
}

.market-group-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: 1px solid var(--line-soft);
  background: var(--panel-sub);
  color: var(--accent);
  overflow: hidden;
}

.market-group-icon img {
  display: block;
  width: 100%;
  height: 100%;
}

.market-group-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.market-group-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.market-group-desc {
  color: var(--muted);
  font-size: var(--t-xs);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.market-group-count {
  color: var(--muted);
  font-size: var(--t-sm);
}
</style>
