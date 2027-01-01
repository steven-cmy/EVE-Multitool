<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
/** 计划里用到的蓝图原版：研究到顶能省多少、多少流程回本，点过去在研究页细算 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import PriceText from '@/shared/price/PriceText.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { SCIENCE_SKILL } from '@/modules/industry/domain/blueprints/science';
import { researchLocation } from '@/modules/industry/domain/jobs/research/entry';
import { researchTimeFactor, type ResearchKind } from '@/modules/industry/domain/jobs/research/research';
import { choiceRequestQuery } from '@/modules/industry/domain/plan/choice';
import { planResearch, type ResearchRow } from '@/modules/industry/domain/plan/research';
import type { ResolvedPlan } from '@/modules/industry/domain/plan/resolve';
import { usePlanStore } from '@/modules/industry/store/PlanStore';
import { useBlueprintSetup } from '@/modules/industry/store/useBlueprintSetup';
import { useBlueprintTable } from '@/modules/industry/store/useBlueprintTable';
import { formatJobDuration } from '@/modules/industry/ui/format';

const props = defineProps<{ plan: ResolvedPlan; prices: Map<number, number>; nameOf: (typeID: number) => string }>();
const i18n = useI18n();
const store = usePlanStore();
const api = useBlueprintSetup();
const { map } = useBlueprintTable();

const activityOf = (kind: ResearchKind) => (kind === 'material' ? 'researching_material_efficiency' : 'researching_time_efficiency');
const result = computed(() =>
  planResearch(props.plan, {
    blueprints: map.value,
    prices: props.prices,
    adjustedPrices: api.adjustedPrices.value,
    timeFactor: (kind) =>
      researchTimeFactor({
        kind,
        researchSkill: api.level.value(kind === 'material' ? SCIENCE_SKILL.metallurgy : SCIENCE_SKILL.research),
        advancedIndustry: api.level.value(SCIENCE_SKILL.advancedIndustry),
        structureTime: api.timeBonusOf(activityOf(kind)),
        rigTimePercent: 0,
        security: api.security.value,
      }),
    cost: (kind) => api.costParams(activityOf(kind)),
  }),
);
const whole = (value: number) => value.toLocaleString(i18n.locale.value, { maximumFractionDigits: 0 });
const breakEven = (row: ResearchRow) => {
  const runs = row.material?.breakEvenRuns;
  if (runs === undefined || Number.isNaN(runs)) return '—';
  return runs === Number.POSITIVE_INFINITY ? i18n.t('plan.research.never') : i18n.t('plan.research.runs', { n: whole(Math.ceil(runs)) });
};
const linkOf = (row: ResearchRow) =>
  researchLocation(row.blueprintTypeID, row.material ? 'material' : 'time', {
    me: String(row.me),
    te: String(row.te),
    runs: String(row.runs),
    ...choiceRequestQuery({ typeID: row.typeID, plan: store.activeId }),
  });
</script>

<template>
  <section class="bp-card">
    <h2>{{ i18n.t('plan.research.title') }}</h2>
    <p class="bp-note">{{ i18n.t('plan.research.short') }}<HelpHint :label="$t('help.calc')">{{ i18n.t('plan.research.note') }}</HelpHint></p>
    <div v-if="result.rows.length" class="bp-table-wrap">
      <table class="bp-table">
        <thead>
          <tr>
            <th>{{ i18n.t('plan.research.blueprint') }}</th>
            <th class="num">{{ i18n.t('plan.research.planRuns') }}</th>
            <th class="num">{{ i18n.t('plan.research.saved') }}</th>
            <th class="num">{{ i18n.t('plan.research.fee') }}</th>
            <th class="num">{{ i18n.t('plan.research.breakEven') }}</th>
            <th class="num">{{ i18n.t('plan.research.timeSaved') }}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in result.rows" :key="row.typeID">
            <td><TypeLabel :type-id="row.typeID" :name="nameOf(row.typeID)" /> <small>ME{{ row.me }}/TE{{ row.te }}</small></td>
            <td class="num">{{ whole(row.runs) }}</td>
            <td class="num"><PriceText v-if="row.material" :value="row.material.saved" compact /><template v-else>—</template></td>
            <td class="num">
              <template v-if="row.material"><PriceText :value="row.material.fee" compact /><br /><small>{{ formatJobDuration(row.material.seconds) }}</small></template>
              <template v-else>—</template>
            </td>
            <td class="num" :class="{ 'plan-research-worth': row.material && row.material.breakEvenRuns <= row.runs }">{{ breakEven(row) }}</td>
            <td class="num">{{ row.time ? formatJobDuration(Math.round(row.time.savedSeconds)) : '—' }}</td>
            <td><router-link :to="linkOf(row)">{{ i18n.t('plan.research.open') }}</router-link></td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else class="bp-note">{{ i18n.t('plan.research.none') }}</p>
    <p v-if="result.assumed" class="bp-note">{{ i18n.t('plan.research.assumed', { n: result.assumed }) }}</p>
  </section>
</template>

<style scoped>
.plan-research-worth {
  color: var(--ok);
}
</style>
