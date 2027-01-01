<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
/** 一次多做几份：每份成本降多少，要多压多少钱，余料能用多久 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { usePlan } from '@/modules/industry/store/usePlan';
import { formatJobDuration } from '@/modules/industry/ui/format';
import PriceText from '@/shared/price/PriceText.vue';

const props = defineProps<{ data: ReturnType<typeof usePlan> }>();
const i18n = useI18n();
props.data.need('scaling');
props.data.need('roundsPreview');
const scaling = computed(() => props.data.scaling.value);
const first = computed(() => scaling.value?.rows[0]);
const known = (value: number) => Number.isFinite(value);
/** 比做一份省百分之几；差不到 0.05% 不写负零 */
const saved = (unit: number) => {
  const percent = Math.round(((first.value!.unit - unit) / first.value!.unit) * 1000) / 10;
  return `${(percent || 0).toFixed(1)}%`;
};
const lasts = (value: number) => (value > 0 ? value.toLocaleString(undefined, { maximumFractionDigits: value < 10 ? 1 : 0 }) : '—');
</script>

<template>
  <section class="bp-card">
    <h3>{{ i18n.t('plan.scale.title') }}<HelpHint :label="$t('help.calc')">{{ i18n.t('plan.scale.note') }}</HelpHint></h3>
    <p v-if="data.run.value" class="bp-note">{{ i18n.t('plan.scale.running') }}</p>
    <n-skeleton v-else-if="!scaling || !first" text :repeat="3" />
    <template v-else>
      <p v-if="known(first.unit)" class="plan-scale-lead">
        {{ scaling.enough === undefined ? i18n.t('plan.scale.flat') : i18n.t('plan.scale.enough', { n: scaling.enough }) }}
      </p>
      <div class="bp-table-wrap">
        <table class="bp-table">
          <thead>
            <tr>
              <th class="num">{{ i18n.t('plan.scale.factor') }}</th>
              <th class="num">{{ i18n.t('plan.scale.unit') }}</th>
              <th class="num">{{ i18n.t('plan.scale.saved') }}</th>
              <th class="num">{{ i18n.t('plan.scale.total') }}</th>
              <th class="num">{{ i18n.t('plan.summary.surplusCost') }}</th>
              <th class="num">{{ i18n.t('plan.scale.lasts') }}</th>
              <th class="num">{{ i18n.t('plan.scale.time') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in scaling.rows" :key="row.factor" :class="{ 'is-enough': row.factor === scaling.enough }">
              <td class="num">× {{ row.factor }}</td>
              <td class="num"><PriceText v-if="known(row.unit)" inline compact :value="row.unit" /><template v-else>—</template></td>
              <td class="num">{{ row.factor > 1 && known(row.unit) ? saved(row.unit) : '—' }}</td>
              <td class="num"><PriceText v-if="known(row.total)" inline compact :value="row.total" /><template v-else>—</template></td>
              <td class="num"><PriceText v-if="known(row.surplusCost)" inline compact :value="row.surplusCost" /><template v-else>—</template></td>
              <td class="num">{{ lasts(row.lasts) }}</td>
              <td class="num">{{ row.seconds === undefined ? '—' : formatJobDuration(row.seconds) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="bp-note">{{ $t('help.calc') }}<HelpHint :label="$t('help.calc')">{{ i18n.t('plan.scale.foot') }}</HelpHint></p>
    </template>
  </section>
</template>

<style scoped>
.plan-scale-lead {
  margin: 0;
}
.is-enough td {
  background: var(--panel-inset);
  font-weight: 600;
}
</style>
