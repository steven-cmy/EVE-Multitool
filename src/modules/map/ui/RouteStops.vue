<template>
  <SystemPicker
    :value="from"
    :systems="systems"
    :placeholder="$t('map.plan.from')"
    @update:value="(v) => emit('from', v)"
  />
  <SystemPicker
    :value="via"
    multiple
    :systems="systems"
    :placeholder="$t('map.plan.via')"
    @update:value="(v) => emit('via', v ?? [])"
  />
  <SystemPicker
    :value="to"
    :systems="systems"
    :placeholder="$t('map.plan.to')"
    @update:value="(v) => emit('to', v)"
  />
  <SystemPicker
    :value="avoid"
    multiple
    :systems="systems"
    :placeholder="$t('map.plan.avoid')"
    @update:value="(v) => emit('avoid', v ?? [])"
  />
</template>

<script setup lang="ts">
import type { MapSystem } from '@/shared/route/types';
import SystemPicker from './SystemPicker.vue';

/** 起点、途经点、终点、避开的星系：路线和跳跃共用同一组 */
defineProps<{
  systems: ReadonlyMap<number, MapSystem>;
  from?: number;
  to?: number;
  via: number[];
  avoid: number[];
}>();
const emit = defineEmits<{
  from: [id: number | undefined];
  to: [id: number | undefined];
  via: [ids: number[]];
  avoid: [ids: number[]];
}>();
</script>
