<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import type { LoadedFacility } from '@/modules/industry/store/planFacility';
import type { Activity, FacilityProfile } from '@/modules/industry/domain/plan/types';
import { PLAN_ACTIVITIES } from '@/modules/industry/domain/plan/state';

/** 各活动用哪个设施档案：只列建筑类型匹配的（反应 = Athanor / Tatara，其余 = NPC / Raitaru / Azbel / Sotiyo） */
const props = defineProps<{
  facilities: FacilityProfile[];
  selected: Record<Activity, string>;
  loaded: Partial<Record<Activity, LoadedFacility>>;
  systemName: (systemID: number) => string;
}>();
const emit = defineEmits<{ select: [activity: Activity, id: string]; manage: [] }>();
const i18n = useI18n();

const isReactionStructure = (facility: FacilityProfile) => facility.structure === 'athanor' || facility.structure === 'tatara';
const options = (activity: Activity) =>
  props.facilities
    .filter((facility) => (activity === 'reaction' ? isReactionStructure(facility) : !isReactionStructure(facility)))
    .map((facility) => ({ value: facility.id, label: facility.name }));
const pct = (value: number) => `${(value * 100).toFixed(2).replace(/\.?0+$/, '')}%`;
</script>

<template>
  <div class="bp-body">
    <p class="bp-note">{{ i18n.t('plan.facility.note') }}</p>
    <div v-for="activity in PLAN_ACTIVITIES" :key="activity" class="bp-row">
      <label class="bp-field" style="min-width: 240px">
        <span>{{ i18n.t(`plan.activity.${activity}`) }}</span>
        <n-select
          :value="selected[activity]"
          :options="options(activity)"
          size="small"
          @update:value="(value: string) => emit('select', activity, value)"
        />
      </label>
      <p v-if="loaded[activity]" class="bp-note plan-facility-line">
        {{ props.facilities.find((f) => f.id === selected[activity]) ? systemName(props.facilities.find((f) => f.id === selected[activity])!.systemID) : '' }}
        · {{ i18n.t('plan.facility.costIndex') }} {{ pct(loaded[activity]!.costIndex) }}
        · {{ i18n.t('plan.facility.tax') }} {{ pct(loaded[activity]!.tax) }}
        · {{ i18n.t(`plan.facility.security.${loaded[activity]!.security}`) }}
        <span v-if="loaded[activity]!.mismatch" class="bp-warn"> · {{ i18n.t('plan.facility.mismatch') }}</span>
        <span v-else-if="activity === 'reaction' && loaded[activity]!.security === 'hi'" class="bp-warn"> · {{ i18n.t('plan.facility.reactionHi') }}</span>
      </p>
    </div>
    <div class="bp-row">
      <n-button size="small" @click="emit('manage')">{{ i18n.t('plan.facility.manage') }}</n-button>
    </div>
  </div>
</template>
