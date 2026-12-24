<script setup lang="ts">
import { useBlueprintTable } from '@/modules/industry/store/useBlueprintTable';
import TypePicker from '@/shared/type/TypePicker.vue';
import type { BlueprintActivity } from '@/core/sde/types';
import type { SdeSearchRow } from '@/core/sde';
import { isRelicGroup } from '@/modules/industry/domain/jobs/reverse/entry';

/** 蓝图选择器：只列有指定活动的蓝图（过滤在搜索上限之后，所以把上限调大）；选中后由调用方显示当前蓝图，这里始终是搜索框 */
const props = defineProps<{
  activity: BlueprintActivity;
  /** 发明与逆向工程共用 invention 活动：遗物（T3）只给逆向工程，普通蓝图只给发明 */
  relics?: 'only' | 'exclude';
}>();
const emit = defineEmits<{ select: [value: number] }>();
const { has } = useBlueprintTable();
const filter = (row: SdeSearchRow) =>
  has(row[0], props.activity) &&
  (props.relics === undefined || (props.relics === 'only') === isRelicGroup(row[3]));
</script>

<template>
  <TypePicker
    :value="null"
    :filter="filter"
    :limit="400"
    :variation="activity === 'invention' && relics !== 'only' ? 'bpc' : undefined"
    :placeholder="$t('blueprint.picker.placeholder')"
    @update:value="(v: number | null) => v && emit('select', v)"
  />
</template>
