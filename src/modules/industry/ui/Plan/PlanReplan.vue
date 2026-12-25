<script setup lang="ts">
/** 重排前后的对比；点了采用才换 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { PlanExecution } from '@/modules/industry/store/usePlanRun';
import { formatJobDuration } from '@/modules/industry/ui/format';
import PriceText from '@/shared/price/PriceText.vue';

const props = defineProps<{
  preview: NonNullable<PlanExecution['preview']['value']>;
  execution: PlanExecution;
  nameOf: (typeID: number) => string;
  clock: (at: number) => string;
}>();
const i18n = useI18n();
const diff = computed(() => props.preview.diff);
const late = computed(() => Math.round((diff.value.after.finish - diff.value.before.finish) / 1000));
const money = computed(() =>
  (['cost', 'profit'] as const).map((key) => {
    const [before, after] = [diff.value.before[key], diff.value.after[key]];
    return { key, before, after, change: after - before, bad: key === 'cost' ? 1 : -1 };
  }),
);
const count = (quantity: number) => Math.ceil(Math.abs(quantity) - 1e-6).toLocaleString(i18n.locale.value);
const lists = computed(() =>
  [
    { key: 'buy', rows: diff.value.buys.filter((flow) => flow.quantity > 0).map((flow) => `${props.nameOf(flow.typeID)} × ${count(flow.quantity)}`) },
    { key: 'skip', rows: diff.value.buys.filter((flow) => flow.quantity < 0).map((flow) => `${props.nameOf(flow.typeID)} × ${count(flow.quantity)}`) },
    { key: 'jobs', rows: diff.value.jobs.map((job) => `${i18n.t(`plan.activity.${job.kind}`)} · ${props.nameOf(job.typeID)} ${job.runs > 0 ? '+' : '−'}${count(job.runs)}`) },
  ].filter((list) => list.rows.length > 0),
);
const same = computed(() => !lists.value.length && Math.abs(late.value) < 600 && money.value.every((row) => !(Math.abs(row.change) >= 1)));
const close = () => props.execution.closePreview();
</script>

<template>
  <n-modal show preset="card" :title="i18n.t('plan.run.diff.title')" style="width: min(640px, 96vw)" @update:show="close">
    <div class="bp-body">
      <p class="bp-note">{{ i18n.t(same ? 'plan.run.diff.same' : 'plan.run.diff.note') }}</p>
      <div class="bp-table-wrap">
        <table class="bp-table diff-table">
          <thead>
            <tr>
              <th />
              <th class="num">{{ i18n.t(preview.basis === 'plan' ? 'plan.run.diff.planned' : 'plan.run.diff.before') }}</th>
              <th class="num">{{ i18n.t('plan.run.diff.after') }}</th>
              <th class="num">{{ i18n.t('plan.run.diff.change') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>{{ i18n.t('plan.run.finish') }}</th>
              <td class="num">{{ clock(diff.before.finish) }}</td>
              <td class="num">{{ clock(diff.after.finish) }}</td>
              <td class="num" :class="{ 'is-bad': late >= 600 }">{{ Math.abs(late) < 600 ? '—' : `${late > 0 ? '+' : '−'}${formatJobDuration(Math.abs(late))}` }}</td>
            </tr>
            <tr v-for="row in money" :key="row.key">
              <th>{{ i18n.t(`plan.run.${row.key}`) }}</th>
              <td class="num"><PriceText v-if="Number.isFinite(row.before)" inline compact :value="row.before" /><template v-else>—</template></td>
              <td class="num"><PriceText v-if="Number.isFinite(row.after)" inline compact :value="row.after" /><template v-else>—</template></td>
              <td class="num" :class="{ 'is-bad': row.change * row.bad >= 1 }">
                <template v-if="Math.abs(row.change) >= 1">{{ row.change > 0 ? '+' : '−' }}<PriceText inline compact :value="Math.abs(row.change)" /></template>
                <template v-else>—</template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-for="list in lists" :key="list.key">
        <h4>{{ i18n.t(`plan.run.diff.${list.key}`) }}</h4>
        <ul class="bp-list diff-list">
          <li v-for="text in list.rows" :key="text">{{ text }}</li>
        </ul>
      </div>
      <div class="bp-row">
        <n-button type="primary" size="small" @click="execution.adopt()">{{ i18n.t('plan.run.diff.apply') }}</n-button>
        <n-button size="small" @click="close">{{ i18n.t('plan.run.cancel') }}</n-button>
      </div>
    </div>
  </n-modal>
</template>

<style scoped>
.diff-table {
  min-width: 0;
}
.diff-list {
  max-height: 24vh;
  overflow-y: auto;
}
.is-bad {
  color: var(--warn);
}
h4 {
  margin: 0 0 var(--s1);
  font-size: var(--t-sm);
}
@media (max-width: 480px) {
  .diff-table :is(th, td) {
    padding: var(--s1);
    font-size: 0.75rem;
  }
}
</style>
