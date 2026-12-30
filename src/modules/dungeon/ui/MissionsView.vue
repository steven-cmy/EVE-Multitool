<template>
  <DungeonShell section="missions" :list="list" :error="error" @retry="load">
    <DungeonFilters
      :filter="filter"
      :factions="factions"
      :level-label="$t('dungeon.column.missionLevel')"
      :total="$t('dungeon.total.missions', { count: text.number(found.length) })"
    />
    <n-data-table
      size="small"
      virtual-scroll
      :columns="columns"
      :data="found"
      :row-key="(row: Mission) => row.id"
      :max-height="560"
      :min-row-height="40"
      :scroll-x="1330"
    />
  </DungeonShell>
</template>

<script setup lang="ts">
import { computed, h } from 'vue';
import type { DataTableColumns } from 'naive-ui';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import EntityLink from '@/shared/entity/EntityLink.vue';
import type { Goods, Mission } from '../domain/data';
import DungeonFilters from './DungeonFilters.vue';
import DungeonShell from './DungeonShell.vue';
import GoodsLabel from './GoodsLabel.vue';
import { countColumns } from './countColumns';
import { useDungeonFilter } from './useDungeonFilter';
import { useDungeons, useDungeonText } from './useDungeons';

const { t } = useI18n();
const { list, error, load } = useDungeons();
const text = useDungeonText(() => list.value);
const { filter, found, factions } = useDungeonFilter(() => list.value?.missions ?? [], text);

const goods = (value?: Goods & { minutes?: number }) =>
  value ? h(GoodsLabel, { goods: value, minutes: value.minutes }) : '—';
const columns = computed<DataTableColumns<Mission>>(() => [
  {
    key: 'name',
    title: t('dungeon.column.mission'),
    minWidth: 240,
    render: (row) =>
      h(
        RouterLink,
        { to: { name: 'dungeon', params: { id: row.dungeonID }, query: { mission: row.id } } },
        () => text.official(row.name),
      ),
  },
  {
    key: 'level',
    title: t('dungeon.column.missionLevel'),
    width: 70,
    render: text.difficulty,
  },
  {
    key: 'faction',
    title: t('dungeon.filter.faction'),
    width: 140,
    render: (row) => (row.factionID ? h(EntityLink, { kind: 'faction', id: row.factionID }) : '—'),
  },
  {
    key: 'item',
    title: t('dungeon.column.item'),
    width: 190,
    render: ({ item }) => goods(item),
  },
  {
    key: 'reward',
    title: t('dungeon.column.reward'),
    width: 140,
    render: ({ reward }) => goods(reward),
  },
  {
    key: 'bonus',
    title: t('dungeon.column.bonus'),
    width: 130,
    render: ({ bonus }) => goods(bonus),
  },
  ...countColumns<Mission>(t),
]);
</script>
