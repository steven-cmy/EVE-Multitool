<template>
  <ul class="miner-breakdown">
    <li v-for="line in lines" :key="line.label">
      <span class="miner-name">{{ line.label }}</span>
      <span>{{ Math.round(line.m3PerHour).toLocaleString() }} m³</span>
      <span>{{ $t('mining.table.unitsPerHour') }} {{ Math.round(line.unitsPerHour).toLocaleString() }}</span>
      <PriceText :value="line.iskPerHour > 0 ? line.iskPerHour : undefined" />
    </li>
  </ul>
</template>

<script setup lang="ts">
import type { PropType } from 'vue';
import PriceText from '@/components/Price/PriceText.vue';

defineProps({
  lines: {
    type: Array as PropType<{ label: string; m3PerHour: number; unitsPerHour: number; iskPerHour: number }[]>,
    required: true,
  },
});
</script>

<style scoped>
.miner-breakdown {
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--t-sm);
}
.miner-breakdown li {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s4);
}
.miner-name {
  min-width: 14em;
}
</style>
