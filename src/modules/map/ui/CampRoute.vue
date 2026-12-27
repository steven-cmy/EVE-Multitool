<template>
  <div class="camp-route">
    <n-checkbox-group v-model:value="settings.avoid" :aria-label="$t('map.camp.avoid')">
      <span class="muted small">{{ $t('map.camp.avoid') }}</span>
      <n-checkbox
        v-for="kind in CAMP_KINDS"
        :key="kind"
        :value="kind"
        :data-test="`avoid-${kind}`"
        >{{ $t(`map.camp.kinds.${kind}`) }}</n-checkbox
      >
    </n-checkbox-group>
    <label class="field">
      <span class="muted small">{{ $t('map.camp.leastHeat') }}</span>
      <n-select
        v-model:value="settings.avoidHeat"
        size="small"
        :options="heats"
        data-test="camp-avoid-heat"
      />
    </label>
    <label class="field">
      <span class="muted small">{{ $t('map.camp.range') }}</span>
      <n-select
        :value="settings.avoidRange ?? 0"
        size="small"
        :options="ranges"
        data-test="camp-avoid-range"
        @update:value="
          (value: number) => (settings.avoidRange = (value || null) as CampRange | null)
        "
      />
    </label>
    <CampStatus v-if="settings.avoid.length" :state="state" />
    <p v-if="detour.blocked" role="alert" data-test="camp-blocked">{{ $t('map.camp.blocked') }}</p>
    <p v-else-if="detour.extra > 0" data-test="camp-detour">
      {{ $t('map.camp.detour', { count: detour.extra }) }}
    </p>
    <template v-if="passed.length">
      <p role="alert" data-test="camp-passed">
        {{ $t('map.camp.passed', { count: gateCount }) }}
      </p>
      <CampList
        :bubbles="bubbles"
        :camps="passed"
        :universe="universe"
        :now="now"
        @select="(id) => emit('select', id)"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { GateGraph } from '@/core/sde/gateRoute';
import { planLegs } from '@/shared/route/mixedRoute';
import type { RouteMode } from '@/shared/route/routing';
import type { Universe } from '@/shared/route/universe';
import {
  atLeast,
  CAMP_KINDS,
  CAMP_RANGES,
  campDetour,
  campsOnPath,
  type CampRange,
} from '../domain/camps';
import CampList from './CampList.vue';
import CampStatus from './CampStatus.vue';
import { useHeatOptions } from './useHeatOptions';
import type { GateCampsState } from './useGateCamps';
import type { RoutePlanner } from './useRoutePlan';

/** 路线要不要避开堵门、为此多走几跳，和路线仍会经过的堵门 */
const props = defineProps<{
  state: GateCampsState;
  plan: RoutePlanner;
  universe: Universe;
  graph: GateGraph;
  mode: RouteMode;
  /** 用户自己列的要避开的星系 */
  avoid: readonly number[];
  /** 因海盗入侵可以放拦截泡泡的低安 */
  bubbles?: ReadonlySet<number>;
}>();
const emit = defineEmits<{ select: [id: number] }>();
const { settings, routeCamps, avoid: gates, now } = props.state;
const i18n = useI18n();
const heats = useHeatOptions();
const ranges = computed(() => [
  { value: 0, label: i18n.t('map.camp.sameRange', { hours: settings.range }) },
  ...CAMP_RANGES.map((hours) => ({ value: hours, label: i18n.t('map.camp.hours', { hours }) })),
]);

const gateLegs = computed(() => props.plan.legs.value.filter((leg) => leg.kind === 'gate'));
/** 只写热度“中”以上的；更低的在图上看得到 */
const passed = computed(() => {
  const warm = routeCamps.value.filter((camp) => atLeast(camp.heat, 'medium'));
  return [...new Set(gateLegs.value.flatMap((leg) => campsOnPath(warm, leg.systems)))];
});
const gateCount = computed(() => new Set(passed.value.map((camp) => camp.gateId)).size);
const detour = computed(() => {
  if (!gates.value.gates.size) return { extra: 0, blocked: false };
  const systems = new Set(props.avoid);
  return campDetour(
    gateLegs.value.map((leg) => ({
      systems: leg.systems,
      plain: planLegs(props.universe.systems, props.graph, {
        stops: [leg.from, leg.to],
        kinds: ['gate'],
        avoid: { systems, gates: new Set() },
        mode: props.mode,
        timing: props.plan.timing.value,
        limits: props.plan.ship.value?.limits,
      })[0]?.systems,
    })),
  );
});
</script>

<style scoped>
.camp-route {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
}
.camp-route :deep(.n-checkbox-group) {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s1) var(--s3);
  align-items: center;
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
