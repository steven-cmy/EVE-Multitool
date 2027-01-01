<template>
  <WormholeShell section="systems" :loading="!data" :error="error" @retry="load">
    <div class="wh-filters">
      <n-input
        :value="filter.q"
        size="small"
        clearable
        class="wh-search"
        :placeholder="$t('wormhole.filter.search')"
        :input-props="{ 'aria-label': $t('wormhole.filter.search') }"
        @update:value="(q: string) => update({ q })"
      />
      <ToggleChips
        :label="$t('wormhole.filter.class')"
        :options="classOptions"
        :selected="filter.classes"
        @toggle="(id) => update({ classes: flip(filter.classes, id) })"
      />
      <ToggleChips
        :label="$t('wormhole.filter.statics')"
        :options="targetOptions"
        :selected="filter.targets"
        @toggle="(id) => update({ targets: flip(filter.targets, id) })"
      />
      <ToggleChips
        :label="$t('wormhole.filter.effect')"
        :options="effectOptions"
        :selected="filter.effect ? [filter.effect] : []"
        @toggle="(key) => update({ effect: filter.effect === key ? undefined : key })"
      />
      <ToggleChips
        :label="$t('wormhole.filter.planets')"
        :options="planetOptions"
        :selected="filter.planets"
        @toggle="(id) => update({ planets: flip(filter.planets, id) })"
      />
      <ToggleChips
        :label="$t('wormhole.filter.shattered')"
        :options="shatteredOptions"
        :selected="filter.shattered === undefined ? [] : [filter.shattered ? 'yes' : 'no']"
        @toggle="toggleShattered"
      />
    </div>
    <div class="wh-count">
      <span role="status">{{
        $t('wormhole.count', { count: rows.length, total: data?.systems.length ?? 0 })
      }}</span>
      <n-button v-if="Object.keys(filterQuery(filter)).length" size="tiny" @click="reset">{{
        $t('wormhole.filter.reset')
      }}</n-button>
    </div>
    <n-data-table
      size="small"
      virtual-scroll
      :columns="columns"
      :data="rows"
      :row-key="(row: WormholeSystem) => row.id"
      :max-height="560"
      :min-row-height="37"
      :scroll-x="920"
    />
    <p class="wh-note muted">
      {{ $t('wormhole.sourcesShort', { date: data?.staticsDate }) }}
      <a href="https://bitbucket.org/daimian/tripwire" target="_blank" rel="noopener noreferrer"
        >Tripwire</a
      >
      <HelpHint :label="$t('help.sources')">{{ $t('wormhole.sources') }}</HelpHint>
    </p>
  </WormholeShell>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, h } from 'vue';
import type { DataTableColumns } from 'naive-ui';
import { useI18n } from 'vue-i18n';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { classColor, STATIC_TARGETS, SYSTEM_CLASSES } from '../domain/classes';
import { EFFECT_KEYS, type WormholeSystem } from '../domain/data';
import {
  filterQuery,
  filterSystems,
  parseFilter,
  PLANET_TYPES,
  type SystemFilter,
} from '../domain/filter';
import ClassTag from './ClassTag.vue';
import CodeLink from './CodeLink.vue';
import ToggleChips from '@/shared/ui/ToggleChips.vue';
import WormholeShell from './WormholeShell.vue';
import { usePlanetNames } from './usePlanetNames';
import { useWormholes } from './useWormholes';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const { data, error, load, lang, systemName, termName, className } = useWormholes();
const planetName = usePlanetNames(() => lang.value);

/** 筛选条件只存在网址里，方便分享和后退 */
const filter = computed(() => parseFilter(route.query));
const update = (patch: Partial<SystemFilter>) =>
  void router.replace({ query: filterQuery({ ...filter.value, ...patch }) });
const reset = () => void router.replace({ query: {} });
const flip = (list: number[], id: number) =>
  list.includes(id) ? list.filter((other) => other !== id) : [...list, id];
const toggleShattered = (value: 'yes' | 'no') => {
  const next = value === 'yes';
  update({ shattered: filter.value.shattered === next ? undefined : next });
};

const rows = computed(() => (data.value ? filterSystems(data.value.systems, filter.value) : []));

const classChips = (ids: readonly number[]) =>
  ids.map((id) => ({ value: id, label: className(id), color: classColor(id) }));
const classOptions = computed(() => classChips(SYSTEM_CLASSES));
const targetOptions = computed(() => classChips(STATIC_TARGETS));
const effectOptions = computed(() =>
  (['none', ...EFFECT_KEYS] as const).map((key) => ({
    value: key,
    label: key === 'none' ? t('wormhole.effect.none') : termName(key),
  })),
);
const planetOptions = computed(() =>
  PLANET_TYPES.map((id) => ({ value: id as number, label: planetName(id) })),
);
const shatteredOptions = computed(() => [
  { value: 'yes' as const, label: t('wormhole.filter.yes') },
  { value: 'no' as const, label: t('wormhole.filter.no') },
]);

const byText = (pick: (row: WormholeSystem) => string) => (a: WormholeSystem, b: WormholeSystem) =>
  pick(a).localeCompare(pick(b), 'en');
const planetTotal = (row: WormholeSystem) =>
  [...row.planets.values()].reduce((sum, count) => sum + count, 0);

const columns = computed<DataTableColumns<WormholeSystem>>(() => [
  {
    key: 'name',
    title: t('wormhole.column.system'),
    width: 120,
    sorter: byText((row) => row.name),
    render: (row) =>
      h(RouterLink, { to: { name: 'wormhole-system', params: { system: row.name } } }, () =>
        systemName(row),
      ),
  },
  {
    key: 'class',
    title: t('wormhole.column.class'),
    width: 105,
    sorter: (a, b) => a.classID - b.classID,
    render: (row) => [
      h(ClassTag, { id: row.classID }),
      row.shattered ? h('span', { class: 'wh-shattered' }, t('wormhole.shattered')) : null,
    ],
  },
  {
    key: 'statics',
    title: t('wormhole.column.statics'),
    width: 195,
    render: (row) =>
      h(
        'span',
        { class: 'wh-codes' },
        row.statics.map((type) => h(CodeLink, { key: type.code, type })),
      ),
  },
  {
    key: 'effect',
    title: t('wormhole.column.effect'),
    width: 120,
    sorter: byText((row) => row.effect?.key ?? ''),
    render: (row) => (row.effect ? termName(row.effect.key) : '—'),
  },
  {
    key: 'planets',
    title: t('wormhole.column.planets'),
    minWidth: 190,
    sorter: (a, b) => planetTotal(a) - planetTotal(b),
    render: (row) =>
      PLANET_TYPES.filter((id) => row.planets.has(id))
        .map((id) => `${planetName(id)} ${row.planets.get(id)}`)
        .join(' · '),
  },
  {
    key: 'constellation',
    title: t('wormhole.column.constellation'),
    width: 190,
    sorter: byText((row) => row.constellation),
    render: (row) => `${row.region} › ${row.constellation}`,
  },
]);
</script>

<style scoped>
.wh-filters {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
.wh-search {
  max-width: 420px;
}
.wh-count {
  display: flex;
  align-items: center;
  gap: var(--s4);
}
.wh-note {
  margin: 0;
  font-size: var(--t-sm);
}
:deep(.wh-codes) {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s5);
}
:deep(.wh-shattered) {
  margin-left: var(--s3);
  color: var(--muted);
  font-size: var(--t-xs);
}
</style>
