<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { loadSystemPlanets } from '@/modules/pi/domain/systemsLoader';
import { getSystemRow, searchSystems, systemRowName } from '@/core/sde/industry';
import { loadGateGraph } from '@/core/sde/gates';
import { loadSystemPositions } from '@/core/sde/positions';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { jumpsFrom } from '@/core/sde/gateRoute';
import type { PiGraph } from '@/shared/planetary/graph';
import { PLANET_KEYS, planetRepresentativeTypeID, producibleFrom, type PlanetKey } from '@/shared/planetary/planets';
import { piSetup } from '@/shared/planetary/setup';
import { presentKeys, sumCounts, systemsWithinJumps, systemsWithinLy } from '@/modules/pi/domain/systems';
import { keepOnBack } from '@/shared/back/pageMemory';

const props = defineProps<{
  graph: PiGraph;
  nameOf: (typeID: number) => string;
  /** 技能允许的殖民地数 */
  maxColonies: number;
  /** 遥感范围（光年） */
  rangeLy: number;
  /** 打开时直接载入这个星系的行星 */
  load?: number;
}>();
const emit = defineEmits<{ (e: 'open', typeID: number): void; (e: 'loaded'): void }>();
const i18n = useI18n();
const setup = piSetup();
const lang = computed(() => useLanguageStore().getNameLang());

const systemOptions = ref<{ value: number; label: string }[]>([]);
const systemLabel = ref('');
const loadError = ref<string>();
const loading = ref(false);
const summary = ref<{ systems: number; uncolonizable: number }>();

const search = async (query: string) => {
  if (!query.trim()) return;
  try {
    const rows = await searchSystems(query, 20);
    systemOptions.value = rows.map((row) => ({ value: row[0], label: systemRowName(row, lang.value) }));
  } catch (e) {
    loadError.value = (e as Error).message;
  }
};
watch(
  [() => setup.systemId, lang],
  async ([id]) => {
    if (!id) return;
    const row = await getSystemRow(id).catch(() => undefined);
    if (row) {
      systemLabel.value = systemRowName(row, lang.value);
      if (!systemOptions.value.some((option) => option.value === id)) {
        systemOptions.value = [{ value: id, label: systemLabel.value }];
      }
    }
  },
  { immediate: true },
);

/** 把星系（及范围内的星系）的行星数量载入手填数量 */
const loadFromSystem = async () => {
  if (!setup.systemId) return;
  loading.value = true;
  loadError.value = undefined;
  try {
    const index = await loadSystemPlanets();
    let ids: number[] = [setup.systemId];
    if (setup.rangeValue > 0) {
      if (setup.rangeKind === 'jumps') {
        ids = systemsWithinJumps(jumpsFrom(await loadGateGraph(), setup.systemId), setup.rangeValue);
      } else {
        ids = systemsWithinLy(await loadSystemPositions(), setup.systemId, setup.rangeValue);
      }
    }
    const counts = sumCounts(index, ids);
    setup.planetCounts = { ...counts };
    summary.value = {
      systems: ids.length,
      uncolonizable: ids.reduce((sum, id) => sum + (index.uncolonizable.get(id) ?? 0), 0),
    };
  } catch (e) {
    loadError.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
};

watch(
  () => props.load,
  async (id) => {
    if (!id) return;
    await loadFromSystem();
    emit('loaded');
  },
  { immediate: true },
);

const owned = computed(() => presentKeys(setup.planetCounts));
const results = computed(() => producibleFrom(props.graph, owned.value));
const onlyPossible = ref(true);
keepOnBack('pi.onlyPossible', onlyPossible);
const shown = computed(() => results.value.filter((row) => !onlyPossible.value || row.possible));
const setCount = (key: PlanetKey, value: number | null) => {
  setup.planetCounts = { ...setup.planetCounts, [key]: Math.max(0, Math.floor(value ?? 0)) };
};
const planetName = (key: PlanetKey) => i18n.t(`pi.planet.${key}`);
const clear = () => {
  setup.planetCounts = Object.fromEntries(PLANET_KEYS.map((key) => [key, 0])) as Record<PlanetKey, number>;
  summary.value = undefined;
};
</script>

<template>
  <section class="pi-planets">
    <p class="pi-note">{{ $t('pi.planets.intro') }}</p>
    <div class="pi-sys">
      <label class="pi-field pi-field-wide">
        <span>{{ $t('pi.planets.system') }}</span>
        <n-select
          :value="setup.systemId ?? null"
          :options="systemOptions"
          :placeholder="$t('pi.planets.systemPlaceholder')"
          size="small"
          filterable
          remote
          clearable
          @search="search"
          @update:value="(value: number | null) => (setup.systemId = value ?? undefined)"
        />
      </label>
      <label class="pi-field">
        <span>{{ $t('pi.planets.rangeKind') }}</span>
        <n-radio-group v-model:value="setup.rangeKind" size="small">
          <n-radio-button value="jumps">{{ $t('pi.planets.jumps') }}</n-radio-button>
          <n-radio-button value="ly">{{ $t('pi.planets.ly') }}</n-radio-button>
        </n-radio-group>
      </label>
      <label class="pi-field">
        <span>{{ $t(setup.rangeKind === 'jumps' ? 'pi.planets.rangeJumps' : 'pi.planets.rangeLy') }}</span>
        <n-input-number v-model:value="setup.rangeValue" :min="0" :max="setup.rangeKind === 'jumps' ? 10 : 20" :precision="setup.rangeKind === 'jumps' ? 0 : 1" size="small" />
      </label>
      <n-button size="small" type="primary" :disabled="!setup.systemId" :loading="loading" @click="loadFromSystem">
        {{ $t('pi.planets.load') }}
      </n-button>
    </div>
    <p v-if="setup.rangeKind === 'ly' && rangeLy > 0" class="pi-note">
      <n-button size="tiny" @click="setup.rangeValue = rangeLy">{{ $t('pi.planets.useRemote', { ly: rangeLy }) }}</n-button>
    </p>
    <p v-if="setup.rangeKind === 'jumps' && setup.rangeValue > 0" class="pi-note">{{ $t('pi.planets.gateNote') }}</p>
    <n-alert v-if="loadError" type="error" :title="$t('types.loadFailed')">{{ loadError }}</n-alert>
    <p v-if="summary" class="pi-note">
      {{ $t('pi.planets.summary', { systems: summary.systems, skipped: summary.uncolonizable }) }}
    </p>

    <div class="pi-counts">
      <label v-for="key in PLANET_KEYS" :key="key" class="pi-field">
        <span class="pi-planet"><TypeLabel :type-id="planetRepresentativeTypeID(key)" :name="planetName(key)" :link="false" /></span>
        <n-input-number
          :value="setup.planetCounts[key]"
          :min="0"
          :max="999"
          :precision="0"
          size="small"
          @update:value="(value: number | null) => setCount(key, value)"
        />
      </label>
      <n-button size="small" @click="clear">{{ $t('pi.planets.clear') }}</n-button>
    </div>
    <p class="pi-note">{{ $t('pi.planets.colonyLimit', { count: maxColonies }) }}</p>

    <n-checkbox v-model:checked="onlyPossible">{{ $t('pi.planets.onlyPossible') }}</n-checkbox>
    <div class="pi-table-wrap">
      <table class="pi-table">
        <thead>
          <tr>
            <th>{{ $t('pi.recipe.item') }}</th>
            <th>{{ $t('pi.recipe.tier') }}</th>
            <th>{{ $t('pi.planets.minPlanets') }}</th>
            <th>{{ $t('pi.planets.single') }}</th>
            <th>{{ $t('pi.planets.fits') }}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in shown" :key="row.typeID">
            <td><TypeLabel :type-id="row.typeID" :name="nameOf(row.typeID)" /></td>
            <td>P{{ row.tier }}</td>
            <td>{{ row.minPlanets ?? '—' }}</td>
            <td>{{ row.singlePlanet.map(planetName).join(', ') || '—' }}</td>
            <td>
              <n-tag v-if="!row.possible" size="small" :bordered="false">{{ $t('pi.planets.no') }}</n-tag>
              <n-tag v-else-if="(row.minPlanets ?? 0) <= maxColonies" size="small" type="success" :bordered="false">
                {{ $t('pi.planets.yes') }}
              </n-tag>
              <n-tag v-else size="small" type="warning" :bordered="false">{{ $t('pi.planets.overLimit') }}</n-tag>
            </td>
            <td><n-button size="tiny" @click="emit('open', row.typeID)">{{ $t('pi.planets.plan') }}</n-button></td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="pi-note">
      {{ $t('pi.planets.noteShort') }}
      <HelpHint :label="$t('help.about')">{{ $t('pi.planets.note') }}</HelpHint>
    </p>
  </section>
</template>

<style scoped>
.pi-planets {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  min-width: 0;
}
.pi-sys {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3) var(--s4);
  align-items: flex-end;
}
.pi-counts {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: var(--s3);
  align-items: end;
}
.pi-field {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
  min-width: 140px;
}
.pi-field-wide {
  flex: 1 1 260px;
}
.pi-planet {
  display: inline-flex;
}
.pi-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}
.pi-table-wrap {
  overflow-x: auto;
  max-width: 100%;
}
.pi-table {
  border-collapse: collapse;
  width: 100%;
  min-width: 620px;
  font-size: var(--t-sm);
}
.pi-table th,
.pi-table td {
  padding: var(--s2) var(--s3);
  text-align: left;
  border-bottom: 1px solid var(--line);
  white-space: nowrap;
}
</style>
