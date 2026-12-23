<template>
  <div class="load-bar">
    <div class="load-head">
      <span>{{ label }}</span>
      <span class="num" :class="{ over }">
        {{ number(used) }} / {{ number(total) }} {{ unit }} ({{ number(percent, 1) }}%)
      </span>
    </div>
    <div class="load-track">
      <div class="load-fill" :class="{ over }" :style="{ width: `${Math.min(percent, 100)}%` }" />
    </div>
    <p v-if="over" class="load-over">
      {{ $t('starbase.load.over', { amount: `${number(used - total)} ${unit}` }) }}
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useStarbase } from './useStarbase';

const props = defineProps<{ label: string; used: number; total: number; unit: string }>();
const { number } = useStarbase();
const percent = computed(() => (props.total > 0 ? (props.used / props.total) * 100 : 0));
const over = computed(() => props.used > props.total);
</script>

<style scoped>
.load-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: var(--s2);
}
.load-track {
  height: 6px;
  margin-top: var(--s2);
  background: var(--panel-inset);
  border: 1px solid var(--line-soft);
}
.load-fill {
  height: 100%;
  background: var(--accent);
}
.load-fill.over {
  background: var(--danger);
}
.over,
.load-over {
  color: var(--danger);
}
.load-over {
  margin: var(--s1) 0 0;
  font-size: var(--t-sm);
}
</style>
