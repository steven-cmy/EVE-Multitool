<template>
  <DungeonShell section="sites" :list="list" :error="error" @retry="load">
    <DungeonFilters
      :filter="filter"
      :kinds="kinds"
      :factions="factions"
      :level-label="$t('dungeon.filter.level')"
      :total="$t('dungeon.total.sites', { count: text.number(found.length) })"
    />
    <n-data-table
      size="small"
      virtual-scroll
      :columns="columns"
      :data="found"
      :row-key="(row: Site) => row.id"
      :max-height="560"
      :min-row-height="40"
      :scroll-x="1120"
    />
  </DungeonShell>
</template>

<script setup lang="ts">
import { computed, h } from 'vue';
import type { DataTableColumns } from 'naive-ui';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import EntityLink from '@/shared/entity/EntityLink.vue';
import type { Site } from '../domain/data';
import DungeonFilters from './DungeonFilters.vue';
import DungeonShell from './DungeonShell.vue';
import { countColumns } from './countColumns';
import { useDungeonFilter } from './useDungeonFilter';
import { useDungeons, useDungeonText } from './useDungeons';

const { t } = useI18n();
const { list, error, load } = useDungeons();
const text = useDungeonText(() => list.value);
const { filter, found, factions } = useDungeonFilter(() => list.value?.sites ?? [], text);

const kinds = computed(() =>
  [...new Set(list.value?.sites.map(({ kind }) => kind))]
    .map((kind) => ({ value: kind, label: text.siteKind(kind) }))
    .sort((a, b) => a.label.localeCompare(b.label, text.lang.value)),
);
const columns = computed<DataTableColumns<Site>>(() => [
  {
    key: 'name',
    title: t('dungeon.column.name'),
    minWidth: 260,
    render: (row) =>
      h(RouterLink, { to: { name: 'dungeon', params: { id: row.id } } }, () =>
        text.official(row.name),
      ),
  },
  {
    key: 'kind',
    title: t('dungeon.filter.kind'),
    width: 170,
    ellipsis: { tooltip: true },
    render: (row) => text.siteKind(row.kind),
  },
  {
    key: 'faction',
    title: t('dungeon.filter.faction'),
    width: 170,
    render: (row) => (row.factionID ? h(EntityLink, { kind: 'faction', id: row.factionID }) : '—'),
  },
  { key: 'level', title: t('dungeon.filter.level'), width: 100, render: text.difficulty },
  ...countColumns<Site>(t),
]);
</script>
