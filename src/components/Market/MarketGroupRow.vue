<template>
  <RouterLink :to="to" class="market-group-row">
    <span class="market-group-icon" aria-hidden="true">
      <n-icon size="20"><Package /></n-icon>
    </span>
    <span class="market-group-text">
      <span class="market-group-name">{{ name }}</span>
      <span class="market-group-desc">{{ description }}</span>
    </span>
    <span v-if="count !== undefined" class="market-group-count num">{{ count }}</span>
  </RouterLink>
</template>

<script setup lang="ts">
import { Package } from '@vicons/tabler';
import type { RouteLocationRaw } from 'vue-router';

defineProps<{
  to: RouteLocationRaw;
  name: string;
  description?: string;
  count?: number;
}>();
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
