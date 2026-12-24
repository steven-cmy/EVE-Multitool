<template>
  <div class="panel-body" data-test="camp-panel">
    <n-checkbox v-model:checked="settings.layer" data-test="camp-layer">{{
      $t('map.camp.layer')
    }}</n-checkbox>
    <n-radio-group
      v-model:value="settings.range"
      size="small"
      name="map-camp-range"
      :aria-label="$t('map.camp.range')"
    >
      <n-radio-button v-for="hours in CAMP_RANGES" :key="hours" :value="hours">{{
        $t('map.camp.hours', { hours })
      }}</n-radio-button>
    </n-radio-group>
    <label class="field">
      <span class="muted small">{{ $t('map.camp.leastHeat') }}</span>
      <n-select v-model:value="settings.heat" size="small" :options="heats" data-test="camp-heat" />
    </label>
    <CampStatus :state="state" />
    <p v-if="age !== undefined" class="muted small" data-test="camp-age">
      {{ $t('map.camp.updated', { minutes: age }) }}
      <template v-if="partialSince">{{
        $t('map.heat.partial', { since: new Date(partialSince * 1000).toLocaleString() })
      }}</template>
    </p>
    <template v-if="ready">
      <p v-if="!camps.length" class="muted" data-test="no-camps">
        {{ $t('map.camp.none', { hours: settings.range }) }}
      </p>
      <CampList
        v-else
        :camps="camps"
        :universe="universe"
        :now="now"
        @select="(id) => emit('select', id)"
      />
    </template>
    <p class="muted small">
      {{ $t('map.camp.rule') }}
      {{ $t('map.camp.heatRule') }}
    </p>
    <p class="small">{{ $t('map.camp.notSafe') }}</p>
  </div>
</template>

<script setup lang="ts">
import type { Universe } from '@/shared/route/universe';
import { CAMP_RANGES } from '../domain/camps';
import { useHeatOptions } from './useHeatOptions';
import CampList from './CampList.vue';
import CampStatus from './CampStatus.vue';
import type { GateCampsState } from './useGateCamps';

/** 全部堵门的列表和图层开关 */
const props = defineProps<{ state: GateCampsState; universe: Universe }>();
const emit = defineEmits<{ select: [id: number] }>();
const { settings, camps, now, ready, age, partialSince } = props.state;
const heats = useHeatOptions();
</script>

<style scoped>
.panel-body {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  padding: 0;
}
.field {
  display: flex;
  gap: var(--s2);
  align-items: center;
  justify-content: space-between;
}
.field .n-select {
  width: 200px;
  flex: none;
}
p {
  margin: 0;
}
.small {
  font-size: var(--t-sm);
}
.muted {
  color: var(--muted);
}
</style>
