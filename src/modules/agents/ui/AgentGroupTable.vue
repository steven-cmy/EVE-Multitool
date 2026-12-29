<template>
  <n-data-table
    size="small"
    virtual-scroll
    :columns="columns"
    :data="sorted"
    :row-key="(row: AgentGroup) => row.key"
    :max-height="560"
    :min-row-height="46"
    :scroll-x="1090"
    @update:sorter="onSort"
  />
</template>

<script setup lang="ts">
import { computed, h } from 'vue';
import type { DataTableColumns } from 'naive-ui';
import { NButton } from 'naive-ui';
import { useI18n } from 'vue-i18n';
import EntityLink from '@/shared/entity/EntityLink.vue';
import { sortRows, type AgentGroup } from '../domain/filter';
import AgentMark from './AgentMark.vue';
import AgentPlace from './AgentPlace.vue';
import { useTableSort } from './useTableSort';

/** 按空间站或星系合并；默认按数量从多到少，一样多的近的在前 */
const props = defineProps<{
  rows: readonly AgentGroup[];
  jumps?: ReadonlyMap<number, number>;
  sending: boolean;
}>();
const emit = defineEmits<{ open: [group: AgentGroup]; send: [target: number] }>();
const { t } = useI18n();
const { sort, onSort, sortable } = useTableSort('count', 'descend');

/** 军团最多写几个 */
const SHOWN = 3;
const jumpsTo = (row: AgentGroup) => props.jumps?.get(row.systemID);
const sorted = computed(() => {
  const { key, order } = sort.value;
  const near = sortRows(props.rows, jumpsTo);
  return sortRows(near, key === 'jumps' ? jumpsTo : (row) => row.count, order === 'descend');
});

const columns = computed<DataTableColumns<AgentGroup>>(() => [
  {
    key: 'place',
    title: t('agents.column.place'),
    minWidth: 290,
    render: (row) =>
      h(AgentPlace, { systemId: row.systemID, stationId: row.stationID, site: row.site }),
  },
  {
    key: 'count',
    title: t('agents.column.count'),
    width: 95,
    ...sortable('count'),
    render: (row) =>
      h(NButton, { text: true, type: 'primary', onClick: () => emit('open', row) }, () =>
        String(row.count),
      ),
  },
  {
    key: 'levels',
    title: t('agents.filter.level'),
    width: 210,
    render: (row) =>
      row.levels.map(([level, count]) => `${t('agents.level', { level })} ×${count}`).join(' · '),
  },
  {
    key: 'marks',
    title: t('agents.filter.kind'),
    width: 125,
    render: (row) =>
      h(
        'span',
        { class: 'agent-marks' },
        row.marks.map((mark) => h(AgentMark, { key: mark, mark })),
      ),
  },
  {
    key: 'corporations',
    title: t('agents.filter.corporation'),
    width: 220,
    render: (row) => [
      ...row.corporations
        .slice(0, SHOWN)
        .flatMap((id, index) => [
          index ? ' · ' : null,
          h(EntityLink, { key: id, kind: 'corporation', id }),
        ]),
      row.corporations.length > SHOWN ? ` +${row.corporations.length - SHOWN}` : null,
    ],
  },
  {
    key: 'jumps',
    title: t('agents.column.jumps'),
    width: 85,
    ...sortable('jumps'),
    render: (row) => jumpsTo(row) ?? '—',
  },
  {
    key: 'send',
    title: '',
    width: 130,
    render: (row) =>
      h(
        NButton,
        {
          size: 'tiny',
          disabled: props.sending,
          onClick: () => emit('send', row.stationID ?? row.systemID),
        },
        () => t('waypoint.setDestination'),
      ),
  },
]);
</script>

<style scoped>
:deep(.agent-marks) {
  display: inline-flex;
  gap: var(--s2);
}
</style>
