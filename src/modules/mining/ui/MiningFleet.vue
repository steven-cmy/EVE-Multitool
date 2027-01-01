<template>
  <div class="fleet">
    <div class="fleet-bar">
      <n-radio-group v-if="fleet.miners.length > 1" v-model:value="activeId" size="small">
        <n-radio-button v-for="(miner, index) in fleet.miners" :key="miner.id" :value="miner.id">
          {{ labelOf(miner.id, index) }}
        </n-radio-button>
      </n-radio-group>
      <n-button size="small" @click="activeId = addMiner(fleet)">+ {{ $t('mining.fleet.add') }}</n-button>
      <n-popconfirm v-if="fleet.miners.length > 1" @positive-click="remove">
        <template #trigger>
          <n-button size="small" quaternary type="error">{{ $t('mining.fleet.remove') }}</n-button>
        </template>
        {{ $t('mining.fleet.removeConfirm', { name: activeLabel }) }}
      </n-popconfirm>
    </div>

    <template v-for="miner in fleet.miners" :key="miner.id">
      <HarvestCalculator
        v-if="kind === 'gas'"
        v-show="miner.id === activeId"
        :miner="miner.setup"
        @update:rate="(value: HarvestRate | undefined) => setGasRate(miner.id, value)"
      />
      <MiningSetup
        v-else
        v-show="miner.id === activeId"
        :miner="miner.setup"
        :kind="kind"
        @update:rate="(value: MiningRate | undefined) => setOreRate(miner.id, value)"
      />
    </template>

    <section v-if="fleet.miners.length > 1 && rows.length > 0" class="fleet-summary">
      <h2>{{ $t('mining.fleet.title') }}</h2>
      <div class="fleet-scroll">
        <table>
          <thead>
            <tr>
              <th>{{ $t('mining.fleet.miner') }}</th>
              <th>{{ $t('mining.setup.ship') }}</th>
              <th>{{ $t('mining.setup.module') }}</th>
              <th>{{ $t('mining.setup.cycle') }}</th>
              <th>{{ $t(kind === 'gas' ? 'harvest.setup.m3PerHour' : 'mining.setup.m3PerHour') }}</th>
              <th v-if="kind !== 'gas'">{{ $t('mining.setup.effective') }}</th>
              <th>{{ $t('mining.fleet.hold') }}</th>
              <th>{{ $t('mining.setup.holdFill') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.id">
              <td>{{ row.label }}</td>
              <td>{{ row.info.ship }}</td>
              <td>{{ row.info.module }} × {{ row.info.count }}</td>
              <td>{{ row.info.cycleSeconds.toFixed(2) }} s</td>
              <td>{{ volume(row.info.m3PerHour) }}</td>
              <td v-if="kind !== 'gas'">{{ volume(row.info.effectiveM3PerHour) }}</td>
              <td>{{ volume(row.info.holdCapacity) }}</td>
              <td>{{ row.info.holdFillSeconds === undefined ? '—' : formatJobDuration(row.info.holdFillSeconds) }}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <th colspan="4">{{ $t('mining.fleet.total') }}</th>
              <th>{{ volume(totals.m3PerHour) }}</th>
              <th v-if="kind !== 'gas'">{{ volume(totals.effectiveM3PerHour) }}</th>
              <th>{{ volume(totals.holdCapacity) }}</th>
              <th></th>
            </tr>
          </tfoot>
        </table>
      </div>
      <p class="fleet-note">
      {{ $t('mining.fleet.noteShort') }}
      <HelpHint :label="$t('help.about')">{{ $t('mining.fleet.note') }}</HelpHint>
    </p>
    </section>
  </div>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, ref, shallowRef, watch, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import HarvestCalculator from '@/modules/mining/ui/harvest/HarvestCalculator.vue';
import { formatJobDuration } from '@/modules/industry';
import MiningSetup from '@/modules/mining/ui/MiningSetup.vue';
import {
  LEAD_ID,
  addMiner,
  combineGasRates,
  combineOreRates,
  fleetTotals,
  removeMiner,
  sharedFleet,
  type FleetGasRate,
  type FleetOreRate,
  type HarvestRate,
  type MinerInfo,
  type MiningRate,
} from '@/modules/mining/domain/fleet';
import { keepOnBack } from '@/shared/back/pageMemory';

const props = defineProps({
  kind: { type: String as PropType<'ore' | 'ice' | 'gas'>, required: true },
});
const oreRate = defineModel<FleetOreRate | undefined>('rate');
const gasRate = defineModel<FleetGasRate | undefined>('gasRate');

const i18n = useI18n();
const fleet = sharedFleet();
const activeId = ref(LEAD_ID);
keepOnBack('mining.miner', activeId);

const oreRates = shallowRef(new Map<string, MiningRate>());
const gasRates = shallowRef(new Map<string, HarvestRate>());
const withRate = <T,>(rates: Map<string, T>, id: string, value: T | undefined) => {
  const next = new Map(rates);
  if (value) next.set(id, value);
  else next.delete(id);
  return next;
};
const setOreRate = (id: string, value: MiningRate | undefined) =>
  (oreRates.value = withRate(oreRates.value, id, value));
const setGasRate = (id: string, value: HarvestRate | undefined) =>
  (gasRates.value = withRate(gasRates.value, id, value));

const infoOf = (id: string): MinerInfo | undefined =>
  (props.kind === 'gas' ? gasRates.value.get(id) : oreRates.value.get(id))?.info;
const labelOf = (id: string, index: number) => {
  const number = i18n.t('mining.fleet.minerN', { n: index + 1 });
  const character = infoOf(id)?.character;
  return character ? `${number} · ${character}` : number;
};
const activeLabel = computed(() => {
  const index = fleet.miners.findIndex((miner) => miner.id === activeId.value);
  return labelOf(activeId.value, Math.max(0, index));
});
const remove = () => {
  activeId.value = removeMiner(fleet, activeId.value);
};

const rows = computed(() =>
  fleet.miners.flatMap((miner, index) => {
    const info = infoOf(miner.id);
    return info ? [{ id: miner.id, label: labelOf(miner.id, index), info }] : [];
  }),
);
const totals = computed(() => fleetTotals(rows.value.map((row) => row.info)));
const volume = (value: number | undefined) =>
  value === undefined ? '—' : `${Math.round(value).toLocaleString()} m³`;

const labelled = <T,>(rates: Map<string, T>) =>
  fleet.miners.flatMap((miner, index) => {
    const rate = rates.get(miner.id);
    return rate ? [{ label: labelOf(miner.id, index), rate }] : [];
  });

watch(
  () => combineOreRates(labelled(oreRates.value), fleet.miners[0]!.setup.haulCapacity),
  (value) => (oreRate.value = value),
  { immediate: true },
);
watch(
  () => combineGasRates(labelled(gasRates.value)),
  (value) => (gasRate.value = value),
  { immediate: true },
);
</script>

<style scoped>
.fleet {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
.fleet-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--s2);
}
.fleet-summary h2 {
  margin: 0 0 var(--s2);
  font-size: var(--t-md);
}
.fleet-scroll {
  overflow-x: auto;
}
.fleet-summary table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--t-sm);
  white-space: nowrap;
}
.fleet-summary th,
.fleet-summary td {
  padding: var(--s1) var(--s3) var(--s1) 0;
  text-align: start;
}
.fleet-summary thead th {
  color: var(--muted);
  font-weight: normal;
}
.fleet-note {
  margin: var(--s2) 0 0;
  font-size: var(--t-sm);
  color: var(--muted);
}
</style>
