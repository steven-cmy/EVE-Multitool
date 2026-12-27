<template>
  <div class="area" data-test="area">
    <h2>{{ name }}</h2>
    <dl>
      <template v-if="area.kind === 'constellation'">
        <dt>{{ $t('map.detail.region') }}</dt>
        <dd>
          <AreaLink
            v-if="regionID"
            :area="{ kind: 'region', id: regionID }"
            :deep="false"
            :leave="false"
            @open="(next) => emit('area', next)"
            >{{ universe.regions.get(regionID) ?? regionID }}</AreaLink
          >
        </dd>
      </template>
      <dt>{{ $t('map.group.system') }}</dt>
      <dd class="num">{{ members.length }}</dd>
    </dl>
    <LoreText v-if="text" :text="text" />
    <h3>
      {{ $t(area.kind === 'region' ? 'map.group.constellation' : 'map.group.system') }}
    </h3>
    <ul data-test="area-members">
      <li v-for="row in inside" :key="row.id">
        <button type="button" @click="open(row.id)">
          {{ row.name }} <SecurityTag v-if="row.security !== undefined" :security="row.security" />
        </button>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Universe } from '@/shared/route/universe';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { loadLandmarks, loadRegionDescription } from '../domain/landmarks';
import AreaLink, { type MapArea } from './AreaLink.vue';
import LoreText from './LoreText.vue';
import SecurityTag from './SecurityTag.vue';

/** 选中整个星域或星座时的信息 */
const props = defineProps<{
  area: MapArea;
  universe: Universe;
  /** 官方名称用的语言 */
  lang: string;
}>();
const langStore = useLanguageStore();
const emit = defineEmits<{ area: [area: MapArea]; select: [id: number] }>();

const regionID = computed(() => props.universe.constellations.get(props.area.id)?.regionID);
const name = computed(() => {
  const { kind, id } = props.area;
  const { regions, constellations } = props.universe;
  return (kind === 'region' ? regions.get(id) : constellations.get(id)?.name) ?? String(id);
});
const members = computed(() =>
  [...props.universe.systems.values()].filter(
    (system) => system[`${props.area.kind}ID`] === props.area.id,
  ),
);
/** 星域里的星座，或星座里的星系 */
const inside = computed<{ id: number; name: string; security?: number }[]>(() => {
  const rows =
    props.area.kind === 'constellation'
      ? members.value.map(({ id, name, security }) => ({ id, name, security }))
      : [...new Set(members.value.map((system) => system.constellationID))].map((id) => ({
          id,
          name: props.universe.constellations.get(id)?.name ?? String(id),
        }));
  return rows.sort((a, b) => a.name.localeCompare(b.name, props.lang));
});
const open = (id: number) =>
  props.area.kind === 'region' ? emit('area', { kind: 'constellation', id }) : emit('select', id);

const text = ref('');
watch(
  [() => props.area, () => langStore.getShortLocale() ?? 'en'],
  async ([{ kind, id }, lang], _, onCleanup) => {
    let stale = false;
    onCleanup(() => (stale = true));
    text.value = '';
    // 取不到时不显示简介
    const found = await (
      kind === 'region'
        ? loadRegionDescription(id, lang)
        : loadLandmarks(lang, lang).then((all) => all.find((l) => l.constellationID === id)?.text)
    ).catch(() => '');
    if (!stale) text.value = found ?? '';
  },
  { immediate: true },
);
</script>

<style scoped>
.area {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
.area h2,
.area dl,
.area dd {
  margin: 0;
}
dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: var(--s1) var(--s3);
}
ul {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
  margin: 0;
  padding: 0;
  list-style: none;
}
li button {
  padding: 2px 8px;
  color: inherit;
  background: var(--panel-2);
  border: 1px solid var(--line);
  border-radius: 4px;
  cursor: pointer;
}
dt {
  color: var(--muted);
}
</style>
