<template>
  <div class="depth-panel">
    <n-skeleton v-if="loading" text :repeat="6" />
    <n-alert v-else-if="error" type="error" :title="i18n.t('types.loadFailed')">
      {{ error }}
      <n-button size="tiny" class="depth-retry" @click="load">
        {{ i18n.t('market.chart.retry') }}
      </n-button>
    </n-alert>
    <n-empty
      v-else-if="book.buy.length === 0 && book.sell.length === 0"
      :description="i18n.t('market.chart.noOrders')"
    />
    <template v-else>
      <dl class="analysis-stats">
        <div v-for="item in summary" :key="item.key">
          <dt>{{ item.label }}</dt>
          <dd class="num">{{ item.value }}</dd>
        </div>
      </dl>

      <DepthChart :buy="levels.buy" :sell="levels.sell" :log-scale="settings.depth.logScale" />

      <section class="slippage">
        <h4>{{ i18n.t('market.chart.slippage') }}</h4>
        <div class="slippage-inputs">
          <n-radio-group v-model:value="settings.slippage.side" size="small">
            <n-radio-button value="buy">{{ i18n.t('market.chart.iBuy') }}</n-radio-button>
            <n-radio-button value="sell">{{ i18n.t('market.chart.iSell') }}</n-radio-button>
          </n-radio-group>
          <NumberKnob
            v-model:value="settings.slippage.quantity"
            :label="i18n.t('market.chart.quantity')"
            limit="quantity"
            :show-button="false"
          />
        </div>
        <n-alert v-if="fill.filled < fill.requested" type="warning" :show-icon="false">
          {{ i18n.t('market.chart.partialFill', { filled: int(fill.filled) }) }}
        </n-alert>
        <dl class="analysis-stats">
          <div v-for="item in fillRows" :key="item.key">
            <dt>{{ item.label }}</dt>
            <dd class="num">{{ item.value }}</dd>
          </div>
        </dl>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { getMarketOrders, type MarketLocation, type MarketOrder } from '@/core/capabilities/prices';
import { useChartSettingsStore } from '@/modules/market/store/ChartSettingsStore';
import { buildBook, depthLevels, simulateFill, spreadOf } from '@/modules/market/domain/depth';
import { locationScope } from '@/modules/market/domain/orderScope';
import { getStatsContractOrders } from '@/modules/market/domain/contractOrders';
import { useOrderPrefsStore } from '@/modules/market/store/OrderPrefsStore';
import DepthChart from './DepthChart.vue';
import NumberKnob from './NumberKnob.vue';
import { useMarketFormat } from './format';

const props = defineProps<{ typeId: number; location: MarketLocation }>();

const i18n = useI18n();
const { isk, int, compact, percent } = useMarketFormat();
const store = useChartSettingsStore();
const settings = computed(() => store.settings);

const loading = ref(true);
const error = ref<string>();
const orders = shallowRef<MarketOrder[]>([]);

const book = computed(() =>
  buildBook(orders.value, {
    scope: locationScope(props.location),
    outlierFactor: settings.value.orders.filterOutliers
      ? settings.value.orders.outlierFactor
      : undefined,
  }),
);

const levels = computed(() => ({
  buy: depthLevels(book.value.buy, settings.value.depth),
  sell: depthLevels(book.value.sell, settings.value.depth),
}));

const summary = computed(() => {
  const bestSell = book.value.sell[0]?.price ?? 0;
  const bestBuy = book.value.buy[0]?.price ?? 0;
  const spread = spreadOf(bestSell, bestBuy);
  const shown = (side: 'buy' | 'sell') => levels.value[side][levels.value[side].length - 1];
  return [
    { key: 'sell', label: i18n.t('market.chart.bestSell'), value: isk(bestSell || undefined) },
    { key: 'buy', label: i18n.t('market.chart.bestBuy'), value: isk(bestBuy || undefined) },
    { key: 'spread', label: i18n.t('market.chart.spread'), value: isk(spread?.absolute) },
    { key: 'spreadPercent', label: i18n.t('market.chart.spreadPercent'), value: percent(spread?.percent) },
    {
      key: 'sellDepth',
      label: i18n.t('market.chart.sellDepth'),
      value: compact(shown('sell')?.total),
    },
    { key: 'buyDepth', label: i18n.t('market.chart.buyDepth'), value: compact(shown('buy')?.total) },
  ];
});

/** 我买入吃卖单，我卖出吃买单 */
const fill = computed(() =>
  simulateFill(
    settings.value.slippage.side === 'buy' ? book.value.sell : book.value.buy,
    settings.value.slippage.quantity,
  ),
);

const fillRows = computed(() => {
  const result = fill.value;
  const some = result.filled > 0;
  return [
    { key: 'average', label: i18n.t('market.chart.fillAverage'), value: isk(some ? result.average : undefined) },
    { key: 'worst', label: i18n.t('market.chart.fillWorst'), value: isk(some ? result.worst : undefined) },
    { key: 'total', label: i18n.t('market.chart.fillTotal'), value: isk(some ? result.total : undefined) },
    {
      key: 'slippage',
      label: i18n.t('market.chart.slippagePercent'),
      value: percent(some ? result.slippagePercent : undefined),
    },
  ];
});

const load = async () => {
  loading.value = true;
  error.value = undefined;
  try {
    const market = await getMarketOrders(props.location.regionId, props.typeId);
    // 「合同计入统计」打开时，同一物品的出售、收购合同（不含副本）进入深度图和价差
    const contracts = useOrderPrefsStore().prefs.contractsInStats
      ? await getStatsContractOrders(props.typeId, props.location.regionId, props.location.stationId, props.location.systemId)
      : [];
    orders.value = contracts.length > 0 ? [...market, ...contracts] : market;
  } catch (err) {
    error.value = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err);
  } finally {
    loading.value = false;
  }
};

onMounted(load);
</script>

<style scoped>
.depth-panel {
  display: flex;
  flex-direction: column;
  gap: var(--s5);
  min-width: 0;
}

.depth-retry {
  margin-left: var(--s4);
}

.slippage {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}

.slippage h4 {
  margin: 0;
  font-size: var(--t-md);
}

.slippage-inputs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s4) var(--s7);
}
</style>
