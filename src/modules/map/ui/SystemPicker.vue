<template>
  <n-select
    :value="value ?? (multiple ? [] : null)"
    :multiple="multiple"
    :options="options"
    :placeholder="placeholder"
    :aria-label="placeholder"
    filterable
    remote
    clearable
    size="small"
    @search="search"
    @update:value="(next: never) => emit('update:value', next ?? (undefined as never))"
  />
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { searchSystems } from '@/core/sde/industry';
import { displaySecurity } from '@/shared/route/security';
import type { MapSystem } from '@/shared/route/types';

const props = defineProps<{
  value?: number | number[] | null;
  systems: ReadonlyMap<number, MapSystem>;
  placeholder: string;
  multiple?: boolean;
}>();
const emit = defineEmits<{ 'update:value': [value: never] }>();

const found = ref<number[]>([]);
let latest = 0;
const search = async (query: string) => {
  const ticket = ++latest;
  const rows = await searchSystems(query, 20);
  if (ticket === latest) found.value = rows.map((row) => row[0]);
};

const options = computed(() => {
  const chosen = Array.isArray(props.value) ? props.value : props.value ? [props.value] : [];
  return [...new Set([...chosen, ...found.value])].flatMap((id) => {
    const system = props.systems.get(id);
    return system
      ? [{ value: id, label: `${system.name} (${displaySecurity(system.security).toFixed(1)})` }]
      : [];
  });
});
</script>
