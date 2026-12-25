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
      <dd class="num">{{ count }}</dd>
    </dl>
    <LoreText v-if="text" :text="text" />
    <div>
      <n-button size="tiny" @click="emit('area', area)">{{ $t('map.local.focus') }}</n-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Universe } from '@/shared/route/universe';
import { loadLandmarks, loadRegionDescription } from '../domain/landmarks';
import AreaLink, { type MapArea } from './AreaLink.vue';
import LoreText from './LoreText.vue';

/** 选中整个星域或星座时的信息 */
const props = defineProps<{ area: MapArea; universe: Universe; lang: string }>();
const emit = defineEmits<{ area: [area: MapArea] }>();

const regionID = computed(() => props.universe.constellations.get(props.area.id)?.regionID);
const name = computed(() => {
  const { kind, id } = props.area;
  const { regions, constellations } = props.universe;
  return (kind === 'region' ? regions.get(id) : constellations.get(id)?.name) ?? String(id);
});
const count = computed(
  () =>
    [...props.universe.systems.values()].filter(
      (system) => system[`${props.area.kind}ID`] === props.area.id,
    ).length,
);

const text = ref('');
watch(
  [() => props.area, () => props.lang],
  async ([{ kind, id }, lang], _, onCleanup) => {
    let stale = false;
    onCleanup(() => (stale = true));
    text.value = '';
    // 取不到时不显示简介
    const found = await (
      kind === 'region'
        ? loadRegionDescription(id, lang)
        : loadLandmarks(lang).then((all) => all.find((l) => l.constellationID === id)?.text)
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
dt {
  color: var(--muted);
}
</style>
