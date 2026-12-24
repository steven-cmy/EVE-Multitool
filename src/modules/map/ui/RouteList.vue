<template>
  <ol class="route">
    <li v-for="(row, index) in rows" :key="`${index}-${row.system.id}`">
      <span class="num muted">{{ index }}</span>
      <SecurityTag :security="row.system.security" />
      <button type="button" @click="emit('select', row.system.id)">{{ row.system.name }}</button>
      <span class="muted">{{ regions.get(row.system.regionID) }}</span>
      <span v-if="row.distance !== undefined" class="num">{{
        $t('map.jump.ly', { ly: row.distance.toFixed(2) })
      }}</span>
    </li>
  </ol>
</template>

<script setup lang="ts">
import type { MapSystem } from '@/shared/route/types';
import SecurityTag from './SecurityTag.vue';

defineProps<{
  rows: { system: MapSystem; distance?: number }[];
  regions: ReadonlyMap<number, string>;
}>();
const emit = defineEmits<{ select: [id: number] }>();
</script>

<style scoped>
.route {
  list-style: none;
  padding: 0;
  margin: 0;
  max-height: 45vh;
  overflow-y: auto;
}
.route li {
  display: flex;
  gap: var(--s2);
  align-items: baseline;
  padding: 2px 0;
}
.route button {
  background: none;
  border: 0;
  color: inherit;
  cursor: pointer;
  padding: 0;
}
.muted {
  color: var(--muted);
}
</style>
