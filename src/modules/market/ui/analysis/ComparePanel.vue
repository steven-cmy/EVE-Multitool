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
        :disabled="selectedHubs.length === 0"
        @click="load(selectedHubs)"
      />
    </div>
    <p class="compare-note">{{ i18n.t('market.chart.compareNote') }}</p>
    <p v-if="manual" class="compare-note">{{ i18n.t('market.chart.compareManual') }}</p>
    <p v-if="ordersTime" class="compare-note compare-time">{{ ordersTime }}</p>

    <n-alert v-if="errors.size > 0" type="error" :title="i18n.t('types.loadFailed')">
      <div v-for="[key, message] in errors" :key="key">{{ hubName(key) }}: {{ message }}</div>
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
      <p class="compare-note">
      {{ i18n.t('market.chart.arbitrageShort') }}
      <HelpHint :label="$t('help.calc')">{{ i18n.t('market.chart.arbitrageNote') }}</HelpHint>
    </p>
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
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, onMounted, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import PriceText from '@/shared/price/PriceText.vue';
import { Refresh } from '@vicons/tabler';
import { backendState, isBackendOnline } from '@/core/backend';
import {
  getMarketHistory,
  getMarketOrders,
  getUniverseOrders,
  type HistoryEntry,
  type MarketOrder,
} from '@/core/capabilities/prices';
import { getTradeHub, TRADE_HUBS, type TradeHub } from '@/core/capabilities/prices/hubs';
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
  /** 可能含其他地点的订单；建订单簿时按中心空间站过滤 */
  orders: MarketOrder[];
  /** 订单时间（毫秒时间戳）：后端给的是采集时间，直连时是取回的时间 */
  ordersAt: number;
  viaBackend: boolean;
}

/** 正在请求的中心 */
const pending = shallowRef(new Set<string>());
const loading = computed(() => pending.value.size > 0);
/** 中心 key → 失败原因 */
const errors = shallowRef(new Map<string, string>());
const loaded = shallowRef(new Map<string, HubData>());
const systems = shallowRef(new Map<string, SdeSolarSystem>());

/** 口径的显示名，如“卖单 5%” */
const basisLabel = (basis: PriceBasis): string => i18n.t(`market.basis.${basis}`);

const hubName = (key: string): string => {
  const system = systems.value.get(key);
  return system ? pickLocale(system.name, lang.value) : (getTradeHub(key)?.key ?? key);
};

const selectedHubs = computed(() =>
  TRADE_HUBS.filter((hub) => settings.value.compare.hubs.includes(hub.key)),
);

/** 后端不可用：数据只能由浏览器逐个中心请求 ESI，等用户点按钮 */
const manual = computed(
  () => backendState.value === 'offline' || backendState.value === 'disabled',
);

/** 勾选且已经取到数据的中心 */
const active = computed(() =>
  selectedHubs.value.filter((hub) => loaded.value.has(hub.key)).map((hub) => {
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

/** 画面上最旧的一份订单的时间 */
const ordersTime = computed(() => {
  const shown = active.value.map(({ hub }) => loaded.value.get(hub.key)!);
  if (shown.length === 0) {
    return undefined;
  }
  const time = new Date(Math.min(...shown.map((item) => item.ordersAt)));
  return i18n.t(
    shown.every((item) => item.viaBackend)
      ? 'market.chart.compareOrdersTime'
      : 'market.chart.compareFetchedTime',
    { time: time.toLocaleString(i18n.locale.value) },
  );
});

const messageOf = (err: unknown): string =>
  (err as { message?: string })?.message ?? String(err);

/**
 * 取这些中心的历史和订单。后端在线时所有中心的订单只要一次请求，并带采集时间；
 * 后端没有覆盖到的中心和直连时按星域逐个取。
 */
const load = async (hubs: TradeHub[]) => {
  const keys = hubs.map((hub) => hub.key);
  pending.value = new Set([...pending.value, ...keys]);
  errors.value = new Map([...errors.value].filter(([key]) => !keys.includes(key)));
  const universe = isBackendOnline()
    ? getUniverseOrders(props.typeId).catch(() => undefined)
    : undefined;

  const ordersOf = async (hub: TradeHub): Promise<Omit<HubData, 'history'>> => {
    const all = await universe;
    if (all?.loadedRegions.includes(hub.regionId)) {
      return { orders: all.orders, ordersAt: all.oldestFetchedAt, viaBackend: true };
    }
    const orders = await getMarketOrders(hub.regionId, props.typeId);
    return { orders, ordersAt: Date.now(), viaBackend: false };
  };

  const next = new Map<string, HubData>();
  const failed = new Map<string, string>();
  await Promise.all(
    hubs.map(async (hub) => {
      try {
        const [history, orders] = await Promise.all([
          getMarketHistory(hub.regionId, props.typeId),
          ordersOf(hub),
        ]);
        next.set(hub.key, { history, ...orders });
      } catch (err) {
        failed.set(hub.key, messageOf(err));
      }
    }),
  );
  // 等待期间别的中心可能已经取完，按最新的状态合并
  loaded.value = new Map([
    ...[...loaded.value].filter(([key]) => !failed.has(key)),
    ...next,
  ]);
  errors.value = new Map([...errors.value, ...failed]);
  pending.value = new Set([...pending.value].filter((key) => !keys.includes(key)));
};

/** 后端在线时自动补齐勾选了但还没有数据的中心；面板只在打开这个标签后才挂载 */
watch(
  [selectedHubs, backendState],
  () => {
    const missing = selectedHubs.value.filter(
      (hub) => !loaded.value.has(hub.key) && !pending.value.has(hub.key),
    );
    if (isBackendOnline() && missing.length > 0) {
      void load(missing);
    }
  },
  { immediate: true },
);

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
