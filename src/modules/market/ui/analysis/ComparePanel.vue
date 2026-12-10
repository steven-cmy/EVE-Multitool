<template>
  <div class="compare-panel">
    <div class="compare-controls">
      <n-checkbox-group v-model:value="settings.compare.hubs">
        <span class="compare-hubs">
          <n-checkbox v-for="hub in TRADE_HUBS" :key="hub.key" :value="hub.key">
            <i :style="{ background: HUB_COLORS[hub.key] }" aria-hidden="true"></i>
            {{ hubName(hub.key) }}
          </n-checkbox>
        </span>
      </n-checkbox-group>
      <IconButton
        :icon="Refresh"
        :label="i18n.t(loaded.size > 0 ? 'market.chart.refreshCompare' : 'market.chart.loadCompare')"
        class="compare-load"
        :loading="loading"
        :disabled="settings.compare.hubs.length === 0"
        @click="load"
      />
    </div>
    <p class="compare-note">{{ i18n.t('market.chart.compareNote') }}</p>

    <n-alert v-if="errors.length > 0" type="error" :title="i18n.t('types.loadFailed')">
      <div v-for="item in errors" :key="item">{{ item }}</div>
    </n-alert>

    <template v-if="rows.length > 0">
      <CompareChart :series="series" :percent="settings.compare.percent" />

      <div class="analysis-table-wrap">
        <table class="analysis-table">
          <thead>
            <tr>
              <th>{{ i18n.t('market.hub') }}</th>
              <th>{{ i18n.t('market.chart.fromColumn', { basis: basisLabel(settings.compare.fromBasis) }) }}</th>
              <th>{{ i18n.t('market.chart.toColumn', { basis: basisLabel(settings.compare.toBasis) }) }}</th>
              <th>{{ i18n.t('market.chart.spreadPercent') }}</th>
              <th>{{ i18n.t('market.chart.dailyVolume') }}</th>
              <th>{{ i18n.t('market.chart.dailyTurnover') }}</th>
              <th>{{ i18n.t('market.chart.liquidity') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.key">
              <th>{{ hubName(row.key) }}</th>
              <td class="num"><PriceText :value="row.from" /></td>
              <td class="num"><PriceText :value="row.to" /></td>
              <td class="num">{{ percent(row.spread) }}</td>
              <td class="num">{{ compact(row.liquidity.dailyVolume) }}</td>
              <td class="num">{{ compact(row.liquidity.dailyTurnover) }}</td>
              <td class="num">{{ row.liquidity.score ?? '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h4 class="compare-heading">{{ i18n.t('market.chart.arbitrage') }}</h4>
      <p class="compare-note">
        {{
          i18n.t('market.chart.arbitrageBasis', {
            from: basisLabel(settings.compare.fromBasis),
            to: basisLabel(settings.compare.toBasis),
          })
        }}
      </p>
      <p class="compare-note">{{ i18n.t('market.chart.arbitrageNote') }}</p>
      <n-empty
        v-if="opportunities.length === 0"
        :description="i18n.t('market.chart.noOpportunity')"
      />
      <div v-else class="analysis-table-wrap">
        <table class="analysis-table">
          <thead>
            <tr>
              <th>{{ i18n.t('market.chart.route') }}</th>
              <th>{{ i18n.t('market.chart.quantity') }}</th>
              <th>{{ i18n.t('market.chart.buyAt') }}</th>
              <th>{{ i18n.t('market.chart.sellAt') }}</th>
              <th>{{ i18n.t('market.chart.fillTotal') }}</th>
              <th>{{ i18n.t('market.chart.profit') }}</th>
              <th>{{ i18n.t('market.chart.margin') }}</th>
              <th>m³</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in opportunities" :key="`${item.from}-${item.to}`">
              <th>{{ hubName(item.from) }} → {{ hubName(item.to) }}</th>
              <td class="num">{{ int(item.quantity) }}</td>
              <td class="num"><PriceText :value="item.buyPrice" /></td>
              <td class="num"><PriceText :value="item.sellPrice" /></td>
              <td class="num">{{ compact(item.cost) }}</td>
              <td class="num compare-profit">{{ compact(item.profit) }}</td>
              <td class="num">{{ percent(item.margin) }}</td>
              <td class="num">{{ int(item.volume) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import PriceText from '@/shared/price/PriceText.vue';
import { Refresh } from '@vicons/tabler';
import {
  getMarketHistory,
  getMarketOrders,
  type HistoryEntry,
  type MarketOrder,
} from '@/core/capabilities/prices';
import { getTradeHub, TRADE_HUBS } from '@/core/capabilities/prices/hubs';
import { getSolarSystem, pickLocale, type SdeSolarSystem } from '@/core/sde';
import { useChartSettingsStore } from '@/modules/market/store/ChartSettingsStore';
import { bookPrice, findArbitrage } from '@/modules/market/domain/arbitrage';
import type { PriceBasis } from '@/shared/market/priceBasis';
import { buildBook, spreadOf } from '@/modules/market/domain/depth';
import { manualFees } from '@/modules/market/domain/fees';
import { priceOf, rangeStart, trimSpikes } from '@/modules/market/domain/indicators';
import { liquidityOf } from '@/modules/market/domain/liquidity';
import { stationScope } from '@/modules/market/domain/orderScope';
import CompareChart, { type CompareSeries } from './CompareChart.vue';
import { HUB_COLORS, useMarketFormat } from './format';
import IconButton from './IconButton.vue';

const props = defineProps<{ typeId: number; itemVolume: number; latestDate: string }>();

const i18n = useI18n();
const { lang, int, compact, percent } = useMarketFormat();
const store = useChartSettingsStore();
const settings = computed(() => store.settings);

interface HubData {
  history: HistoryEntry[];
  orders: MarketOrder[];
}

const loading = ref(false);
const errors = ref<string[]>([]);
const loaded = shallowRef(new Map<string, HubData>());
const systems = shallowRef(new Map<string, SdeSolarSystem>());

/** 口径的显示名，如“卖单 5%” */
const basisLabel = (basis: PriceBasis): string => i18n.t(`market.basis.${basis}`);

const hubName = (key: string): string => {
  const system = systems.value.get(key);
  return system ? pickLocale(system.name, lang.value) : (getTradeHub(key)?.key ?? key);
};

/** 勾选且已经取到数据的中心 */
const active = computed(() =>
  TRADE_HUBS.filter(
    (hub) => settings.value.compare.hubs.includes(hub.key) && loaded.value.has(hub.key),
  ).map((hub) => {
    const data = loaded.value.get(hub.key)!;
    return {
      hub,
      history: data.history,
      book: buildBook(data.orders, {
        scope: stationScope(hub.stationId),
        outlierFactor: settings.value.orders.filterOutliers
          ? settings.value.orders.outlierFactor
          : undefined,
      }),
    };
  }),
);

const rows = computed(() =>
  active.value.map(({ hub, history, book }) => {
    const from = bookPrice(book, settings.value.compare.fromBasis) || undefined;
    const to = bookPrice(book, settings.value.compare.toBasis) || undefined;
    const spread = spreadOf(book.sell[0]?.price ?? 0, book.buy[0]?.price ?? 0)?.percent;
    return {
      key: hub.key,
      from,
      to,
      spread,
      liquidity: liquidityOf(
        history,
        settings.value.liquidity.window,
        spread,
        props.latestDate,
        settings.value.liquidity.weights,
      ),
    };
  }),
);

const series = computed<CompareSeries[]>(() => {
  // 所有中心用同一个起始日，百分比坐标才可比
  const newest = active.value
    .flatMap((item) => item.history)
    .sort((a, b) => a.date.localeCompare(b.date));
  const from = rangeStart(newest, settings.value.range);
  return active.value.map(({ hub, history }) => {
    const entries = settings.value.trimSpikes
      ? trimSpikes(history, settings.value.spikeFactor)
      : history;
    return {
      label: hubName(hub.key),
      color: HUB_COLORS[hub.key]!,
      points: entries
        .filter((entry) => entry.date >= from)
        .map((entry) => ({ time: entry.date, value: priceOf(entry, settings.value.priceBasis) })),
    };
  });
});

const opportunities = computed(() =>
  findArbitrage(
    active.value.map(({ hub, book }) => ({ key: hub.key, book })),
    {
      ...settings.value.arbitrage,
      ...manualFees(settings.value.arbitrage).resolve(),
      fromBasis: settings.value.compare.fromBasis,
      toBasis: settings.value.compare.toBasis,
      itemVolume: props.itemVolume,
    },
  ),
);

/** 只在点按钮时请求；请求走共享限流器，订单与历史按 ESI 的缓存时间复用 */
const load = async () => {
  loading.value = true;
  errors.value = [];
  const hubs = TRADE_HUBS.filter((hub) => settings.value.compare.hubs.includes(hub.key));
  const next = new Map(loaded.value);
  await Promise.all(
    hubs.map(async (hub) => {
      try {
        const [history, orders] = await Promise.all([
          getMarketHistory(hub.regionId, props.typeId),
          getMarketOrders(hub.regionId, props.typeId),
        ]);
        next.set(hub.key, { history, orders });
      } catch (err) {
        next.delete(hub.key);
        const message = (err as { message?: string })?.message ?? String(err);
        errors.value.push(`${hubName(hub.key)}: ${message}`);
      }
    }),
  );
  loaded.value = next;
  loading.value = false;
};

onMounted(async () => {
  try {
    const found = await Promise.all(
      TRADE_HUBS.map(async (hub) => [hub.key, await getSolarSystem(hub.systemId)] as const),
    );
    systems.value = new Map(
      found.filter((item): item is [string, SdeSolarSystem] => Boolean(item[1])),
    );
  } catch (error) {
    console.warn('[market] failed to load hub systems:', error);
  }
});
</script>

<style scoped>
.compare-panel {
  display: flex;
  flex-direction: column;
  gap: var(--s5);
  min-width: 0;
}

.compare-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
}

.compare-hubs {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3) var(--s6);
}

.compare-hubs i {
  display: inline-block;
  width: 10px;
  height: 3px;
  margin-right: var(--s2);
  vertical-align: middle;
}

.compare-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}

.compare-heading {
  margin: 0;
  font-size: var(--t-md);
}

.compare-profit {
  color: var(--ok);
}
</style>
