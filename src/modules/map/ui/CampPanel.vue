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
        latest
        :universe="universe"
        :now="now"
        @select="(id) => emit('select', id)"
      />
    </template>
    <p class="muted small">
      {{ $t('map.camp.rule') }}
      <template v-if="settings.range > 1">{{ $t('map.camp.older') }}</template>
    </p>
    <p class="small">{{ $t('map.camp.notSafe') }}</p>
  </div>
</template>

<script setup lang="ts">
import type { Universe } from '@/shared/route/universe';
import { CAMP_RANGES } from '../domain/camps';
import CampList from './CampList.vue';
import CampStatus from './CampStatus.vue';
import type { GateCampsState } from './useGateCamps';

/** 全部堵门的列表和图层开关 */
const props = defineProps<{ state: GateCampsState; universe: Universe }>();
const emit = defineEmits<{ select: [id: number] }>();
const { settings, camps, now, ready, age, partialSince } = props.state;
</script>

<style scoped>
.panel-body {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  padding: 0;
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
