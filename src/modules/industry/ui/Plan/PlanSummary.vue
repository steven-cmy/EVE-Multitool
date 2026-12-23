<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { formatJobDuration } from '@/modules/industry/ui/format';
import PriceText from '@/shared/price/PriceText.vue';
import type { AssignResult } from '@/modules/industry/domain/plan/assign';
import type { PlanSummary } from '@/modules/industry/domain/plan/profit';
import type { ResolvedPlan } from '@/modules/industry/domain/plan/resolve';

const props = defineProps<{
  plan: ResolvedPlan;
  summary: PlanSummary;
  nameOf: (typeID: number) => string;
  pricesLoading: boolean;
  progress?: { done: number; total: number };
  /** 多角色分配后的排程（槽位 + 先后约束下的完工时间） */
  schedule?: AssignResult;
}>();
const i18n = useI18n();

const percent = (value: number | undefined) => (value === undefined ? '—' : `${(value * 100).toFixed(1)}%`);

/** 利润 ÷ 槽位约束下的完工小时 */
const perMakespanHour = computed(() =>
  props.schedule && props.schedule.makespan > 0 ? (props.summary.profit / props.schedule.makespan) * 3600 : undefined,
);

const warnings = computed(() => {
  const list: string[] = [];
  const names = (ids: number[]) => ids.map((id) => props.nameOf(id)).join(', ');
  for (const warning of props.plan.warnings) {
    list.push(i18n.t(`plan.warn.${warning.kind}`, { name: 'typeID' in warning ? props.nameOf(warning.typeID) : '', limit: 'limit' in warning ? warning.limit : 0, short: 'short' in warning ? warning.short : 0 }));
  }
  if (props.summary.missingMaterials.length) list.push(i18n.t('plan.warn.missingMaterials', { names: names(props.summary.missingMaterials) }));
  if (props.summary.missingProducts.length) list.push(i18n.t('plan.warn.missingProducts', { names: names(props.summary.missingProducts) }));
  return list;
});
</script>

<template>
  <aside class="plan-summary" :aria-busy="pricesLoading">
    <h2>{{ i18n.t('plan.summary.title') }}</h2>
    <p v-if="progress" class="bp-note">{{ i18n.t('plan.summary.loading', { done: progress.done, total: progress.total }) }}</p>
    <dl>
      <div>
        <dt>{{ i18n.t('plan.summary.revenue') }}</dt>
        <dd><PriceText :value="summary.netRevenue" /></dd>
        <small class="bp-note">
          {{ i18n.t('plan.summary.revenueNote') }} <PriceText inline :value="summary.gross" /> − <PriceText inline :value="summary.fees" />
        </small>
      </div>
      <div>
        <dt>{{ i18n.t('plan.summary.materials') }}</dt>
        <dd><PriceText :value="summary.materialCost" /></dd>
      </div>
      <div>
        <dt>{{ i18n.t('plan.summary.jobFees') }}</dt>
        <dd><PriceText :value="summary.jobFees" /></dd>
      </div>
      <div v-if="summary.inventionCost !== 0">
        <dt>{{ i18n.t('plan.summary.invention') }}</dt>
        <dd><PriceText :value="summary.inventionCost" /></dd>
      </div>
      <div v-if="summary.surplus.length">
        <dt>{{ i18n.t('plan.summary.surplusCost') }}</dt>
        <dd><PriceText :value="summary.surplusCost" /></dd>
        <small class="bp-note">{{ i18n.t('plan.summary.surplusNote') }}</small>
      </div>
      <div class="plan-profit" :class="{ 'is-negative': summary.profit < 0 }">
        <dt>{{ i18n.t('plan.summary.profit') }}</dt>
        <dd><PriceText :value="summary.profit" /></dd>
        <small class="bp-note">{{ i18n.t('plan.summary.margin', { value: percent(summary.margin) }) }}</small>
      </div>
      <div>
        <dt>{{ i18n.t('plan.summary.perTaskHour') }}</dt>
        <dd>
          <PriceText v-if="summary.perTaskHour !== undefined" :value="summary.perTaskHour" />
          <template v-else>—</template>
        </dd>
      </div>
      <div>
        <dt>{{ i18n.t('plan.summary.perCriticalHour') }}</dt>
        <dd>
          <PriceText v-if="summary.perCriticalHour !== undefined" :value="summary.perCriticalHour" />
          <template v-else>—</template>
        </dd>
      </div>
      <div>
        <dt>{{ i18n.t('plan.summary.critical') }}</dt>
        <dd class="num">{{ formatJobDuration(plan.criticalSeconds) }}</dd>
        <small class="bp-note">{{ i18n.t('plan.summary.criticalNote', { total: formatJobDuration(plan.totalSeconds) }) }}</small>
      </div>
      <div v-if="schedule && schedule.makespan > 0">
        <dt>{{ i18n.t('plan.summary.makespan') }}</dt>
        <dd class="num">{{ formatJobDuration(schedule.makespan) }}</dd>
        <small class="bp-note">{{ i18n.t('plan.summary.makespanNote', { rounds: schedule.rounds }) }}</small>
      </div>
      <div v-if="perMakespanHour !== undefined">
        <dt>{{ i18n.t('plan.summary.perMakespanHour') }}</dt>
        <dd><PriceText :value="perMakespanHour" /></dd>
      </div>
      <div>
        <dt>{{ i18n.t('plan.summary.jobs') }}</dt>
        <dd class="num">{{ plan.jobs.length }}</dd>
      </div>
    </dl>
    <details v-if="summary.surplus.length" class="bp-note">
      <summary>{{ i18n.t('plan.summary.surplusItems', { n: summary.surplus.length }) }}</summary>
      <ul class="plan-surplus">
      <li v-for="entry in summary.surplus" :key="entry.typeID">
        {{ i18n.t('plan.summary.surplus', { name: nameOf(entry.typeID), n: entry.quantity.toLocaleString() }) }} · <PriceText inline compact :value="entry.cost" />
      </li>
    </ul>
    </details>
    <n-alert v-for="text in warnings" :key="text" type="warning" class="plan-warning" :bordered="false">{{ text }}</n-alert>
  </aside>
</template>

<style scoped>
.plan-summary {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s3);
  border: 1px solid var(--line);
  border-radius: 6px;
  min-width: 0;
}
.plan-summary h2 {
  margin: 0;
  font-size: var(--t-md);
}
dl {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--s2);
  margin: 0;
}
dl > div {
  display: grid;
  gap: 2px;
}
dt {
  font-size: var(--t-xs);
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
dd {
  margin: 0;
  font-size: var(--t-md);
}
.plan-profit dd {
  font-size: var(--t-lg);
  font-weight: 600;
  color: var(--ok);
}
.plan-profit.is-negative dd {
  color: var(--danger);
}
.plan-surplus {
  margin: 0;
  padding-left: 1.2em;
}
.plan-warning {
  font-size: var(--t-sm);
}
@media (max-width: 1024px) {
  dl {
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  }
}
</style>
