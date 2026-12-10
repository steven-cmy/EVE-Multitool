<template>
  <section class="liquidity-knobs">
    <h4>{{ i18n.t('market.chart.liquidity') }}</h4>
    <NumberKnob
      v-model:value="liquidity.window"
      :label="i18n.t('market.chart.window')"
      limit="liquidityWindow"
    />
    <p class="liquidity-hint">{{ i18n.t('market.chart.weightHint') }}</p>
    <div v-for="part in LIQUIDITY_PARTS" :key="part" class="liquidity-weight">
      <NumberKnob
        v-model:value="liquidity.weights[part]"
        :label="labels[part]"
        limit="weight"
        :step="5"
      />
      <span class="liquidity-share num">{{ Math.round(shares[part]) }}%</span>
    </div>
    <p v-if="allZero" class="liquidity-hint" role="alert">
      {{ i18n.t('market.chart.weightAllZero') }}
    </p>
    <n-button size="tiny" secondary @click="resetWeights">
      {{ i18n.t('market.chart.resetWeights') }}
    </n-button>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useChartSettingsStore } from '@/modules/market/store/ChartSettingsStore';
import {
  DEFAULT_LIQUIDITY_WEIGHTS,
  LIQUIDITY_PARTS,
  type LiquidityPart,
} from '@/modules/market/domain/chartSettings';
import { weightShares } from '@/modules/market/domain/liquidity';
import NumberKnob from './NumberKnob.vue';

const i18n = useI18n();
const store = useChartSettingsStore();
const liquidity = computed(() => store.settings.liquidity);
const shares = computed(() => weightShares(liquidity.value.weights));
const allZero = computed(() =>
  LIQUIDITY_PARTS.every((part) => liquidity.value.weights[part] === 0),
);

const labels = computed<Record<LiquidityPart, string>>(() => ({
  turnover: i18n.t('market.chart.dailyTurnover'),
  orders: i18n.t('market.chart.metric.orders'),
  activity: i18n.t('market.chart.activeDays'),
  spread: i18n.t('market.chart.spreadPercent'),
}));

const resetWeights = () => {
  liquidity.value.weights = { ...DEFAULT_LIQUIDITY_WEIGHTS };
};
</script>

<style scoped>
.liquidity-knobs {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s5);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel-inset);
}

.liquidity-knobs h4 {
  margin: 0;
  font-size: var(--t-md);
  font-weight: 600;
}

.liquidity-weight {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 3rem;
  align-items: center;
  gap: var(--s3);
}

.liquidity-share {
  font-size: var(--t-sm);
  text-align: right;
}

.liquidity-hint {
  margin: 0;
  font-size: var(--t-xs);
  color: var(--dim);
}
</style>
