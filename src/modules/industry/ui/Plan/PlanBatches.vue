<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { formatJobDuration } from '@/modules/industry/ui/format';
import PriceText from '@/shared/price/PriceText.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { MAX_ROUNDS } from '@/modules/industry/domain/plan/state';
import type { RoundsResult, SurplusLine } from '@/modules/industry/domain/plan/carry';
import type { SurplusCost } from '@/modules/industry/domain/plan/costs';

/**
 * 剩余产物与批次：① 任务整批产出多出来的中间品；② 同一份目标连做多轮时，
 * 上一轮的多余产物计入下一轮（少开任务、少买材料）与不结转的对比。
 */
const props = defineProps<{
  surplus: SurplusLine[];
  /** 余料当初花了多少，含运费 */
  costs?: SurplusCost[];
  /** 每种余料够再做几份 */
  lasts: ReadonlyMap<number, number>;
  rounds: number;
  carry: boolean;
  preview?: { carry: RoundsResult; independent: RoundsResult };
  nameOf: (typeID: number) => string;
  prices: ReadonlyMap<number, number>;
  pricesLoading: boolean;
}>();
const emit = defineEmits<{ rounds: [value: number]; carry: [value: boolean] }>();
const i18n = useI18n();

const value = (lines: Iterable<[number, number]>) => {
  let total = 0;
  for (const [typeID, quantity] of lines) total += quantity * (props.prices.get(typeID) ?? Number.NaN);
  return total;
};
const surplusValue = computed(() => value(props.surplus.map((line) => [line.typeID, line.quantity] as [number, number])));
const shown = computed(() => (props.carry ? props.preview?.carry : props.preview?.independent));
const saved = computed(() => {
  if (!props.preview) return undefined;
  const a = props.preview.independent.totals;
  const b = props.preview.carry.totals;
  return {
    jobs: a.jobs - b.jobs,
    jobCost: a.jobCost - b.jobCost,
    materials: value(a.leaves) - value(b.leaves),
  };
});
const costOf = (typeID: number) => {
  const cost = props.costs?.find((line) => line.typeID === typeID)?.cost;
  return cost !== undefined && Number.isFinite(cost) ? cost : undefined;
};
const lastsText = (typeID: number) => {
  const sets = props.lasts.get(typeID) ?? 0;
  return sets < 0.1 ? '<0.1' : sets.toLocaleString(undefined, { maximumFractionDigits: 1 });
};
const names = (items: Record<number, number>) =>
  Object.entries(items)
    .map(([id, quantity]) => `${props.nameOf(Number(id))} × ${quantity.toLocaleString()}`)
    .join(', ');
</script>

<template>
  <div class="bp-body plan-batches">
    <section class="bp-card">
      <h3>{{ i18n.t('plan.batch.surplusTitle') }}<HelpHint :label="$t('help.calc')">{{ i18n.t('plan.batch.surplusNote') }}</HelpHint></h3>
      <ul v-if="surplus.length" class="plan-batch-surplus">
        <li v-for="line in surplus" :key="line.typeID">
          <TypeLabel :type-id="line.typeID" :name="nameOf(line.typeID)" />
          <span class="num">× {{ line.quantity.toLocaleString() }}</span>
          <PriceText v-if="costOf(line.typeID) !== undefined" inline compact :value="costOf(line.typeID)!" />
          <small class="bp-note">{{ i18n.t('plan.scale.lastsItem', { n: lastsText(line.typeID) }) }}</small>
        </li>
      </ul>
      <p v-else class="bp-note">{{ i18n.t('plan.batch.noSurplus') }}</p>
      <p v-if="surplus.length && !pricesLoading" class="bp-note">
        {{ i18n.t('plan.batch.surplusValue') }} <PriceText v-if="Number.isFinite(surplusValue)" inline :value="surplusValue" /><template v-else>—</template>
      </p>
    </section>

    <section class="bp-card">
      <h3>{{ i18n.t('plan.batch.title') }}<HelpHint :label="$t('help.about')">{{ i18n.t('plan.batch.note') }}</HelpHint></h3>
      <div class="bp-row">
        <label class="bp-field">
          <span>{{ i18n.t('plan.batch.rounds') }}</span>
          <n-input-number :value="rounds" :min="1" :max="MAX_ROUNDS" :precision="0" size="small" style="width: 110px" @update:value="(v: number | null) => emit('rounds', v ?? 1)" />
        </label>
        <label class="bp-field">
          <span>{{ i18n.t('plan.batch.carry') }}</span>
          <n-switch :value="carry" size="small" @update:value="(v: boolean) => emit('carry', v)" />
        </label>
      </div>

      <template v-if="shown && saved">
        <div class="bp-table-wrap">
          <table class="bp-table">
            <thead>
              <tr>
                <th class="num">{{ i18n.t('plan.batch.colRound') }}</th>
                <th class="num">{{ i18n.t('plan.batch.colJobs') }}</th>
                <th class="num">{{ i18n.t('plan.batch.colTime') }}</th>
                <th>{{ i18n.t('plan.batch.colCarried') }}</th>
                <th>{{ i18n.t('plan.batch.colLeftover') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="round in shown.rounds" :key="round.round">
                <td class="num">{{ round.round }}</td>
                <td class="num">{{ round.plan.jobs.length }}</td>
                <td class="num">{{ formatJobDuration(round.plan.totalSeconds) }}</td>
                <td class="plan-batch-items">{{ names(round.carried) || '—' }}</td>
                <td class="plan-batch-items">{{ names(round.leftover) || '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="bp-note">
          {{ i18n.t('plan.batch.savedLine', { jobs: saved.jobs }) }}
          <template v-if="!pricesLoading">
            {{ i18n.t('plan.batch.savedMaterials') }} <PriceText v-if="Number.isFinite(saved.materials)" inline :value="saved.materials" /><template v-else>—</template> · {{ i18n.t('plan.batch.savedFees') }} <PriceText inline :value="saved.jobCost" />
          </template>
        </p>
      </template>
      <p v-else class="bp-note">{{ i18n.t('plan.batch.single') }}</p>
    </section>
  </div>
</template>

<style scoped>
.plan-batch-surplus {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2) var(--s4);
  margin: 0;
  padding: 0;
  list-style: none;
}
.plan-batch-surplus li {
  display: flex;
  align-items: center;
  gap: var(--s2);
}
.plan-batch-items {
  max-width: 320px;
  color: var(--muted);
}
</style>
