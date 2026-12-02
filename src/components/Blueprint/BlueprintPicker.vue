<script setup lang="ts">
import { useBlueprintTable } from '@/composables/useBlueprintTable';
import TypePicker from '@/components/Type/TypePicker.vue';
import type { BlueprintActivity } from '@/api/sde/types';
import type { SdeSearchRow } from '@/api/sde';

/** 蓝图选择器：只列有指定活动的蓝图（过滤在搜索上限之后，所以把上限调大）；选中后由调用方显示当前蓝图，这里始终是搜索框 */
const props = defineProps<{ activity: BlueprintActivity }>();
const emit = defineEmits<{ select: [value: number] }>();
const { has } = useBlueprintTable();
const filter = (row: SdeSearchRow) => has(row[0], props.activity);
</script>

<template>
  <TypePicker
    :value="null"
    :filter="filter"
    :limit="400"
    :placeholder="$t('blueprint.picker.placeholder')"
    @update:value="(v: number | null) => v && emit('select', v)"
  />
</template>
