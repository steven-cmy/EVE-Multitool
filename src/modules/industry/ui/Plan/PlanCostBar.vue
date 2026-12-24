<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import PriceText from '@/shared/price/PriceText.vue';
import { COST_KINDS, type PriceSteps } from '@/modules/industry/domain/plan/breakdown';
import './planCharts.css';

/** 一条横条看完售价花到了哪里：材料、任务费、发明和拷贝、税费，剩下的是利润；亏损时用竖线标出售价的位置 */
const props = defineProps<{ steps: PriceSteps }>();
const emit = defineEmits<{ open: [] }>();
const i18n = useI18n();

/** 没有售价时只看成本：各项占总成本多少 */
const costOnly = computed(() => !Number.isFinite(props.steps.gross));
const parts = computed(() => (costOnly.value ? props.steps.steps.filter((step) => (COST_KINDS as readonly string[]).includes(step.key)) : props.steps.steps));
const spent = computed(() => parts.value.reduce((sum, step) => sum + step.cost, 0));
const base = computed(() => (costOnly.value ? spent.value : props.steps.gross));
const known = computed(() => Number.isFinite(spent.value) && base.value > 0);
const full = computed(() => Math.max(base.value, spent.value));
const segments = computed(() => [
  ...parts.value.filter((step) => step.cost !== 0 || !step.key.startsWith('freight')).map((step) => ({ key: step.key as string, cost: step.cost })),
  ...(props.steps.profit > 0 ? [{ key: 'profit', cost: props.steps.profit }] : []),
]);
const percent = (cost: number) => `${((cost / base.value) * 100).toFixed(1)}%`;
const label = (key: string) => (key === 'profit' ? i18n.t('plan.summary.profit') : i18n.t(`plan.cost.kind.${key}`));
</script>

<template>
  <div class="plan-charts plan-cost-bar">
    <template v-if="known">
      <div class="plan-cost-track" aria-hidden="true">
        <i
          v-for="segment in segments"
          :key="segment.key"
          :class="`is-${segment.key}`"
          :style="{ flexGrow: segment.cost / full }"
          :title="`${label(segment.key)} ${percent(segment.cost)}`"
        />
        <b v-if="steps.profit < 0" class="plan-cost-mark" :style="{ left: `${(steps.gross / full) * 100}%` }" />
      </div>
      <ul class="plan-cost-legend">
        <li v-for="segment in segments" :key="segment.key">
          <i :class="`is-${segment.key}`" />{{ label(segment.key) }}
          <PriceText inline compact currency="" :value="segment.cost" />
          <small>{{ percent(segment.cost) }}</small>
        </li>
        <li v-if="steps.profit < 0" class="plan-cost-loss">
          <i class="is-mark" />{{ i18n.t('plan.cost.gross') }} <PriceText inline compact currency="" :value="steps.gross" />
        </li>
      </ul>
    </template>
    <span v-else class="bp-note">{{ i18n.t('plan.cost.unknown') }}</span>
    <button type="button" class="plan-cost-open" @click="emit('open')">{{ i18n.t('plan.cost.open') }}</button>
  </div>
</template>

<style scoped>
.plan-cost-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2) var(--s4);
}
.plan-cost-track {
  position: relative;
  display: flex;
  flex: 1 1 100%;
  gap: 2px;
  height: 12px;
}
.plan-cost-track i {
  flex: 0 1 0;
  min-width: 2px;
  background: var(--fill);
}
.plan-cost-track i:first-child {
  border-radius: 3px 0 0 3px;
}
.plan-cost-track i:last-of-type {
  border-radius: 0 3px 3px 0;
}
.plan-cost-mark {
  position: absolute;
  top: -4px;
  bottom: -4px;
  width: 2px;
  background: var(--text);
}
.plan-cost-legend {
  display: flex;
  flex: 1 1 0;
  flex-wrap: wrap;
  gap: 2px var(--s4);
  min-width: 220px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--t-sm);
}
.plan-cost-legend i {
  display: inline-block;
  width: 10px;
  height: 10px;
  margin-right: 6px;
  border-radius: 2px;
  background: var(--fill);
}
.plan-cost-legend i.is-mark {
  width: 2px;
  height: 14px;
  vertical-align: -2px;
  border-radius: 0;
  background: var(--text);
}
.plan-cost-legend small {
  margin-left: 4px;
  color: var(--muted);
}
.plan-cost-open {
  padding: 0;
  border: 0;
  background: none;
  color: var(--accent);
  font: inherit;
  font-size: var(--t-sm);
  cursor: pointer;
}
</style>
