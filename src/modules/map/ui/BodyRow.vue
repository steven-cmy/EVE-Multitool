<template>
  <button
    type="button"
    class="body-row"
    :class="{ active }"
    :aria-pressed="active"
    @click="emit('select', body.id)"
  >
    <span class="kind muted">{{ $t(`map.local.kind.${body.kind}`) }}</span>
    <span class="name">{{ body.name }}</span>
    <span v-if="count" class="count muted" aria-hidden="true">{{ count }}</span>
    <span class="num muted">{{ formatDistance(meters, locale) }}</span>
  </button>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { formatDistance } from '@/shared/orbit/camera';
import type { SystemBody } from '../domain/systemBodies';

/** 实体列表里的一行 */
defineProps<{
  body: SystemBody;
  /** 到测距起点多少米 */
  meters: number;
  active: boolean;
  /** 有几颗卫星 */
  count?: number;
}>();
const emit = defineEmits<{ select: [id: number] }>();
const { locale } = useI18n();
</script>

<style scoped>
.body-row {
  display: flex;
  flex: 1;
  gap: var(--s2);
  min-width: 0;
  align-items: baseline;
  padding: var(--s1) var(--s2) var(--s1) 0;
  background: none;
  border: 0;
  color: inherit;
  cursor: pointer;
  text-align: left;
}
.body-row:hover,
.body-row.active {
  background: var(--panel-2);
}
.kind {
  flex: 0 0 5.5em;
  font-size: var(--t-sm);
}
.name {
  flex: 1;
  min-width: 0;
}
.count {
  font-size: var(--t-sm);
}
.num {
  white-space: nowrap;
}
.muted {
  color: var(--muted);
}
</style>
