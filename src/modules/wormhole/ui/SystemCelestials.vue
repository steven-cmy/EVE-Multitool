<template>
  <section>
    <h3>{{ $t('wormhole.celestials.title') }}</h3>
    <p v-if="failed" role="alert" class="muted">
      {{ $t('wormhole.celestials.failed') }}
      <n-button size="tiny" @click="load">{{ $t('wormhole.retry') }}</n-button>
    </p>
    <n-skeleton v-else-if="!rows" text :repeat="4" />
    <div v-else class="wh-scroll">
      <table>
        <thead>
          <tr>
            <th scope="col">{{ $t('wormhole.celestials.name') }}</th>
            <th scope="col">{{ $t('wormhole.celestials.type') }}</th>
            <th scope="col" class="right">{{ $t('wormhole.celestials.distance') }}</th>
            <th scope="col" class="right">{{ $t('wormhole.celestials.moons') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.id">
            <td>{{ row.index ? toRoman(row.index) : $t('wormhole.celestials.star') }}</td>
            <td>
              <TypeLabel
                v-if="row.index"
                :type-id="row.typeID"
                :name="pickLocale(row.type, lang) || String(row.typeID)"
              />
              <!-- 恒星没有图标，只写名称 -->
              <template v-else>{{ pickLocale(row.type, lang) }}</template>
            </td>
            <td class="num right">{{ row.index ? `${number(row.au, 1)} AU` : '—' }}</td>
            <td class="num right">{{ row.index ? row.moons : '—' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue';
import { toRoman } from '@/core/sde/celestials';
import { pickLocale } from '@/core/sde/locale';
import { getSdeRecord, getSolarSystem, getType } from '@/core/sde/queries';
import type { Localized } from '@/core/sde/types';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import type { WormholeSystem } from '../domain/data';
import { useWormholes } from './useWormholes';

const props = defineProps<{ system: WormholeSystem }>();
const { lang, number } = useWormholes();

const METERS_PER_AU = 149_597_870_700;

interface Row {
  id: number;
  /** 第几颗行星；0 是恒星 */
  index: number;
  typeID: number;
  type?: Localized;
  au: number;
  moons: number;
}

const rows = shallowRef<Row[]>();
const failed = ref(false);

const load = async () => {
  failed.value = false;
  try {
    const record = await getSolarSystem(props.system.id);
    const planets = await Promise.all(
      (record?.planetIDs ?? []).map((id) => getSdeRecord('mapPlanets', id)),
    );
    const bodies: Row[] = planets
      .flatMap((planet) => planet ?? [])
      .map((planet) => ({
        id: planet.planetID,
        index: planet.celestialIndex,
        typeID: planet.typeID ?? 0,
        // 轨道是以恒星为圆心的正圆，用坐标算；SDE 的 orbitRadius 不可靠，和星系内地图会对不上
        au: Math.hypot(planet.position.x, planet.position.y, planet.position.z) / METERS_PER_AU,
        moons: planet.moonIDs?.length ?? 0,
      }));
    bodies.push({ id: 0, index: 0, typeID: props.system.starTypeID, au: 0, moons: 0 });
    const typeIDs = [...new Set(bodies.map((row) => row.typeID))];
    const types = await Promise.all(typeIDs.map((id) => getType(id)));
    const names = new Map(types.map((type, i) => [typeIDs[i]!, type?.name]));
    rows.value = bodies
      .map((row) => ({ ...row, type: names.get(row.typeID) }))
      .sort((a, b) => a.index - b.index);
  } catch {
    failed.value = true;
  }
};
onMounted(load);
</script>

<style scoped>
h3,
p {
  margin: 0;
}
h3 {
  font-size: var(--t-base);
}
.wh-scroll {
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
}
th,
td {
  padding: var(--s2) var(--s4);
  text-align: left;
  border-bottom: 1px solid var(--line-soft);
}
th {
  color: var(--muted);
  font-weight: 400;
}
.right {
  text-align: right;
}
</style>
