<template>
  <n-select
    ref="box"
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
    @update:value="choose"
  />
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { SelectInst } from 'naive-ui';
import { searchSystems } from '@/core/sde/industry';
import { filterByName } from '@/shared/names/filterByName';
import { displaySecurity } from '@/shared/route/security';
import type { MapSystem } from '@/shared/route/types';
import type { Landmark } from '../domain/landmarks';

const props = defineProps<{
  value?: number | number[] | null;
  systems: ReadonlyMap<number, MapSystem>;
  placeholder: string;
  /** 也能搜到的地标；选中时发出 `landmark` */
  landmarks?: readonly Landmark[];
  multiple?: boolean;
}>();
const emit = defineEmits<{ 'update:value': [value: never]; landmark: [id: number] }>();

const box = ref<SelectInst>();
defineExpose({ focus: () => box.value?.focusInput() });

// 地标在选项里用负数，和星系 ID 分开
const choose = (next: unknown) => {
  if (typeof next === 'number' && next < 0) emit('landmark', -next);
  else emit('update:value', (next ?? undefined) as never);
};

const found = ref<number[]>([]);
const foundLandmarks = ref<Landmark[]>([]);
let latest = 0;
const search = async (query: string) => {
  const ticket = ++latest;
  const rows = await searchSystems(query, 20);
  if (ticket !== latest) return;
  found.value = rows.map((row) => row[0]);
  const text = query.trim().toLowerCase();
  foundLandmarks.value = text
    ? (props.landmarks ?? []).filter((l) => filterByName(text, { label: l.name }))
    : [];
};

const options = computed(() => {
  const chosen = Array.isArray(props.value) ? props.value : props.value ? [props.value] : [];
  const systems = [...new Set([...chosen, ...found.value])].flatMap((id) => {
    const system = props.systems.get(id);
    return system
      ? [{ value: id, label: `${system.name} (${displaySecurity(system.security).toFixed(1)})` }]
      : [];
  });
  return [...systems, ...foundLandmarks.value.map((l) => ({ value: -l.id, label: l.name }))];
});
</script>
