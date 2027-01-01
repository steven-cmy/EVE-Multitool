<template>
  <n-data-table
    size="small"
    virtual-scroll
    :columns="columns"
    :data="sorted"
    :row-key="(row: Agent) => row.id"
    :max-height="560"
    :min-row-height="46"
    :scroll-x="accessOf ? 1290 : 1110"
    @update:sorter="onSort"
  />
</template>

<script setup lang="ts">
import { computed, h } from 'vue';
import type { DataTableColumns } from 'naive-ui';
import { NButton } from 'naive-ui';
import { useI18n } from 'vue-i18n';
import { pickLocale } from '@/core/sde/locale';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import EntityLink from '@/shared/entity/EntityLink.vue';
import type { AgentAccess } from '@/shared/standing/agentAccess';
import type { Agent, AgentData } from '../domain/data';
import { sortRows } from '../domain/filter';
import AgentAccessText from './AgentAccessText.vue';
import AgentFields from './AgentFields.vue';
import AgentMark from './AgentMark.vue';
import AgentPlace from './AgentPlace.vue';
import { useAgentText } from './useAgentText';
import { useTableSort } from './useTableSort';

/** 逐个列出的代理人；默认按跳数从近到远，同样远的等级高的在前 */
const props = defineProps<{
  rows: readonly Agent[];
  divisions: AgentData['divisions'];
  jumps?: ReadonlyMap<number, number>;
  /** 没有授权时不给，也就没有这一列 */
  accessOf?: (agent: Agent) => AgentAccess | undefined;
  sending: boolean;
}>();
const emit = defineEmits<{ send: [target: number] }>();
const { t } = useI18n();
const language = useLanguageStore();
const { kindName, kindHint } = useAgentText();
const { sort, onSort, sortable } = useTableSort('jumps', 'ascend');

const jumpsTo = (row: Agent) => props.jumps?.get(row.systemID);
/** 还差多少声望；声望太低不给任务的排在差得最多的后面 */
const shortBy = (row: Agent) => {
  const access = props.accessOf?.(row);
  return access && (access.gap ?? Number.MAX_VALUE);
};
const VALUES: Record<string, (row: Agent) => number | undefined> = {
  level: (row) => row.level,
  jumps: jumpsTo,
  access: shortBy,
};
const base = computed(() =>
  sortRows(
    sortRows(props.rows, (row) => row.level, true),
    jumpsTo,
  ),
);
const sorted = computed(() => {
  const { key, order } = sort.value;
  if (key === 'jumps' && order === 'ascend') return base.value;
  return sortRows(base.value, VALUES[key] ?? jumpsTo, order === 'descend');
});

const small = (children: Parameters<typeof h>[2]) => h('div', { class: 'agent-small' }, children);

const columns = computed<DataTableColumns<Agent>>(() => {
  const { accessOf } = props;
  return [
    {
      key: 'name',
      title: t('agents.title'),
      width: 220,
      render: (row) => [
        h('span', { class: 'agent-name' }, [
          row.name,
          ...row.marks.map((mark) => h(AgentMark, { key: mark, mark })),
        ]),
        row.fields.length ? h(AgentFields, { fields: row.fields }) : null,
      ],
    },
    {
      key: 'level',
      title: t('agents.filter.level'),
      width: 85,
      ...sortable('level'),
      render: (row) => row.level,
    },
    {
      key: 'division',
      title: t('agents.filter.division'),
      width: 140,
      render: (row) => [
        pickLocale(props.divisions.get(row.divisionID), language.getNameLang()),
        row.kind === 'basic'
          ? null
          : h('div', { class: 'agent-small', title: kindHint(row.kind) }, kindName(row.kind)),
      ],
    },
    {
      key: 'corporation',
      title: t('agents.filter.corporation'),
      width: 190,
      render: (row) => [
        h(EntityLink, { kind: 'corporation', id: row.corporationID }),
        row.factionID ? small([h(EntityLink, { kind: 'faction', id: row.factionID })]) : null,
      ],
    },
    {
      key: 'place',
      title: t('agents.column.place'),
      minWidth: 270,
      render: (row) =>
        h(AgentPlace, { systemId: row.systemID, stationId: row.stationID, site: row.site }),
    },
    {
      key: 'jumps',
      title: t('agents.column.jumps'),
      width: 85,
      ...sortable('jumps'),
      render: (row) => jumpsTo(row) ?? '—',
    },
    ...(accessOf
      ? [
          {
            key: 'access',
            title: t('agents.column.access'),
            width: 180,
            ...sortable('access'),
            render: (row: Agent) => h(AgentAccessText, { agent: row, access: accessOf(row) }),
          },
        ]
      : []),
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
  ];
});
</script>

<style scoped>
:deep(.agent-name) {
  display: inline-flex;
  align-items: center;
  gap: var(--s2);
}
:deep(.agent-small) {
  color: var(--muted);
  font-size: var(--t-xs);
}
</style>
