<template>
  <div class="editor">
    <n-select
      v-model:value="scope"
      :options="scopeOptions"
      size="small"
      :aria-label="$t('overview.columns.scope')"
    />
    <p class="hint">{{ $t('overview.columns.hint') }}</p>
    <n-checkbox v-if="tab" :checked="own" @update:checked="setOwn">{{
      $t('overview.columns.own')
    }}</n-checkbox>
    <SortableRows v-if="!tab || own" :items="order" @move="reorder">
      <template #default="{ item: column }">
        <n-checkbox
          :checked="shown.includes(column)"
          @update:checked="(on: boolean) => toggle(column, on)"
          >{{
            te(`overview.column.${column}`) ? $t(`overview.column.${column}`) : column
          }}</n-checkbox
        >
      </template>
    </SortableRows>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { fullOrder, move } from '@/modules/overview/domain/edit';
import { plainText } from '@/modules/overview/domain/preview';
import { COLUMNS, type OverviewProfile } from '@/modules/overview/domain/profile';
import SortableRows from './SortableRows.vue';
import type { Edit } from './useEditor';

const props = defineProps<{ profile: OverviewProfile; active: number; edit: Edit }>();
const { t, te } = useI18n();

/** -1 = 全局，其余是标签页序号。默认打开正在预览的标签页，改了马上看得到 */
const scope = ref(props.active);
watch(
  () => props.active,
  (index) => {
    if (scope.value >= 0) scope.value = index;
  },
);
const scopeOptions = computed(() => [
  { value: -1, label: t('overview.columns.global') },
  ...props.profile.tabs.map((item, index) => ({
    value: index,
    label: t('overview.columns.tab', { name: plainText(item.name) || index + 1 }),
  })),
]);
const tab = computed(() => props.profile.tabs[scope.value]);
const own = computed(() => tab.value?.columns !== undefined);
const shown = computed(() => tab.value?.columns ?? props.profile.columns);
const order = computed(() =>
  fullOrder(tab.value?.columnOrder ?? props.profile.columnOrder, COLUMNS),
);

function setOwn(on: boolean) {
  const columns = [...shown.value];
  const columnOrder = [...order.value];
  props.edit((draft) => {
    const target = draft.tabs[scope.value]!;
    if (on) Object.assign(target, { columns, columnOrder });
    else {
      delete target.columns;
      delete target.columnOrder;
    }
  });
}
function reorder(from: number, to: number) {
  const next = move(order.value, from, to);
  props.edit((draft) => {
    const target = draft.tabs[scope.value];
    if (target) target.columnOrder = next;
    else draft.columnOrder = next;
  });
}
function toggle(column: string, on: boolean) {
  const next = shown.value.filter((item) => item !== column);
  if (on) next.push(column);
  props.edit((draft) => {
    const target = draft.tabs[scope.value];
    if (target) target.columns = next;
    else draft.columns = next;
  });
}
</script>

<style scoped>
.editor {
  display: grid;
  gap: var(--s4);
}
.hint {
  margin: 0;
  color: var(--muted);
  font-size: var(--t-sm);
}
</style>
