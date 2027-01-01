<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { useI18n } from 'vue-i18n';
import type { LoadedFacility } from '@/modules/industry/store/planFacility';
import type { Activity, FacilityProfile } from '@/modules/industry/domain/plan/types';
import { PLAN_ACTIVITIES, SITE_FACILITY_ID } from '@/modules/industry/domain/plan/state';
import ProductionSiteCard from '@/modules/industry/ui/site/ProductionSiteCard.vue';
import LocationLink from '@/shared/location/LocationLink.vue';

/** 各活动用哪个设施：默认跟随和工业页共用的生产地点，也可以换成单独的设施档案。档案只列建筑类型匹配的（反应 = Athanor / Tatara，其余 = NPC / Raitaru / Azbel / Sotiyo） */
const props = defineProps<{
  facilities: FacilityProfile[];
  selected: Record<Activity, string>;
  /** 各活动实际用的设施 */
  used: Record<Activity, FacilityProfile>;
  loaded: Partial<Record<Activity, LoadedFacility>>;
  systemName: (systemID: number) => string;
}>();
const emit = defineEmits<{ select: [activity: Activity, id: string]; manage: [] }>();
const i18n = useI18n();

const isReactionStructure = (facility: FacilityProfile) => facility.structure === 'athanor' || facility.structure === 'tatara';
const options = (activity: Activity) => [
  { value: SITE_FACILITY_ID, label: i18n.t(activity === 'reaction' ? 'plan.facility.followReaction' : 'plan.facility.followSite') },
  ...props.facilities
    .filter((facility) => (activity === 'reaction' ? isReactionStructure(facility) : !isReactionStructure(facility)))
    .map((facility) => ({ value: facility.id, label: facility.name })),
];
const pct = (value: number) => `${(value * 100).toFixed(2).replace(/\.?0+$/, '')}%`;
</script>

<template>
  <div class="bp-body">
    <div class="plan-sites">
      <ProductionSiteCard family="engineering" />
      <ProductionSiteCard family="reaction" />
    </div>
    <p class="bp-note">{{ $t('help.about') }}<HelpHint :label="$t('help.about')">{{ i18n.t('plan.facility.note') }}</HelpHint></p>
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
        <LocationLink star-map :name="systemName(used[activity].systemID)" :system-id="used[activity].systemID" />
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

<style scoped>
.plan-sites {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
  gap: var(--s4);
}
</style>
