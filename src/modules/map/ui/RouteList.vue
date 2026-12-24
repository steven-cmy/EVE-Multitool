<template>
  <div>
    <n-checkbox v-if="hidden" v-model:checked="expanded" size="small">{{
      $t('map.route.showAll')
    }}</n-checkbox>
    <ol class="route">
      <li v-for="row in lines" :key="row.key" :class="{ gap: !row.system }">
        <template v-if="row.system">
          <span class="num muted">{{ row.index }}</span>
          <SecurityTag :security="row.system.security" />
          <button type="button" :class="{ stop: row.stop }" @click="emit('select', row.system.id)">
            {{ row.system.name }}
          </button>
          <span class="muted">{{ regions.get(row.system.regionID) }}</span>
        </template>
        <span v-else class="muted">{{ $t('map.route.between', { count: row.count }) }}</span>
      </li>
    </ol>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { MapSystem } from '@/shared/route/types';
import { foldRoute } from '../domain/foldRoute';
import SecurityTag from './SecurityTag.vue';

/** 默认只列起点、途经点、终点；中间经过的星系折叠成一行 */
const props = defineProps<{
  systems: MapSystem[];
  stops: readonly number[];
  regions: ReadonlyMap<number, string>;
}>();
const emit = defineEmits<{ select: [id: number] }>();

const expanded = ref(false);
const folded = computed(() => foldRoute(props.systems, props.stops));
const hidden = computed(() => folded.value.some((row) => !row.system));
const lines = computed(() =>
  expanded.value ? foldRoute(props.systems, props.stops, true) : folded.value,
);
</script>

<style scoped>
.route {
  list-style: none;
  padding: 0;
  margin: var(--s2) 0 0;
}
.route li {
  display: flex;
  gap: var(--s2);
  align-items: baseline;
  padding: 2px 0;
}
.route li.gap {
  padding-left: var(--s4);
  font-size: var(--t-sm);
}
.route button {
  background: none;
  border: 0;
  color: inherit;
  cursor: pointer;
  padding: 0;
}
.route button.stop {
  font-weight: 600;
}
.muted {
  color: var(--muted);
}
</style>
