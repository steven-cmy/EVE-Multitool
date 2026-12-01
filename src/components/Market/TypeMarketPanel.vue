<template>
  <section v-if="tradable" class="panel market-panel">
    <header class="panel-head market-panel-head">
      <span class="panel-kicker">{{ i18n.t('market.kicker') }}</span>
      <h2>{{ i18n.t('market.title') }}</h2>
      <span class="spacer"></span>
      <span v-if="global" class="market-global">{{ i18n.t('market.globalMarket') }}</span>
      <MarketLocationPicker v-else />
    </header>

    <div class="panel-body market-body">
      <n-skeleton v-if="loading" text :repeat="4" />

      <n-alert v-else-if="error" type="error" :title="i18n.t('types.loadFailed')">
        {{ error }}
      </n-alert>

      <template v-else>
        <p class="market-scope">{{ scopeNote }}</p>
        <p class="market-scope">{{ i18n.t('market.fivePercentNote') }}</p>

        <div class="market-cards">
          <div v-for="side in sides" :key="side.key" class="market-card">
            <h3 class="market-card-title">{{ side.title }}</h3>
            <div v-for="row in side.rows" :key="row.key" class="market-card-row">
              <span class="market-card-label">{{ row.label }}</span>
              <span class="market-card-value num">{{ row.value }}</span>
            </div>
          </div>
        </div>

        <MarketAnalysis
          v-if="type"
          :key="analysisKey"
          :type-id="type.typeID"
          :item-volume="type.packagedVolume ?? type.volume ?? 0"
          :location="shownLocation"
          :region-name="global ? i18n.t('market.globalMarket') : regionName"
          :single-market="global"
          :history="history"
          :history-error="historyError"
          :spread="spread"
        />
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  getMarketHistory,
  getMarketStats,
  type HistoryEntry,
  type MarketLocation,
  type MarketSideStats,
  type MarketStats,
} from '@/api/market';
import { isGlobalMarketType, marketLocationFor } from '@/api/market/globalMarket';
import { listRegions, pickLocale, type SdeType } from '@/api/sde';
import { useLanguageStore } from '@/stores/LanguageStore';
import { useMarketStore } from '@/stores/MarketStore';
import MarketLocationPicker from './MarketLocationPicker.vue';
import { spreadOf } from '@/tools/market/depth';

/** 图表库只在需要显示分析时加载 */
const MarketAnalysis = defineAsyncComponent(() => import('./analysis/MarketAnalysis.vue'));

const props = defineProps<{ type?: SdeType }>();

const i18n = useI18n();
const langStore = useLanguageStore();
const marketStore = useMarketStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const loading = ref(false);
const error = ref<string>();
const stats = ref<MarketStats>();
const history = shallowRef<HistoryEntry[]>([]);
const historyError = ref<string>();
const regionName = ref('');
/** 当前画面上这批数据对应的物品与地点 */
const shownLocation = shallowRef<MarketLocation>(marketStore.location);
const analysisKey = ref('');

const spread = computed(
  () => spreadOf(stats.value?.sell.best ?? 0, stats.value?.buy.best ?? 0)?.percent,
);

const tradable = computed(() => Boolean(props.type?.marketGroupID) && props.type?.published === true);

/** PLEX 之类的全宇宙市场：没有星域和交易中心可选 */
const global = computed(() => props.type !== undefined && isGlobalMarketType(props.type.typeID));

const scopeNote = computed(() => {
  if (global.value) {
    return i18n.t('market.scopeGlobal');
  }
  return marketStore.mode === 'hub' ? i18n.t('market.scopeHub') : i18n.t('market.scopeRegion');
});

const formatIsk = (value?: number): string =>
  value === undefined ? '—' : value.toLocaleString(lang.value, { maximumFractionDigits: 2 });

const formatInt = (value?: number): string =>
  value === undefined ? '—' : value.toLocaleString(lang.value);

const sideRows = (
  side: MarketSideStats | undefined,
): { key: string; label: string; value: string }[] => [
  { key: 'best', label: i18n.t('market.best'), value: formatIsk(side?.best) },
  { key: 'percentile', label: i18n.t('market.percentile'), value: formatIsk(side?.percentile) },
  {
    key: 'weightedAverage',
    label: i18n.t('market.weightedAverage'),
    value: formatIsk(side?.weightedAverage),
  },
  { key: 'volume', label: i18n.t('market.volume'), value: formatInt(side?.volume) },
  { key: 'orders', label: i18n.t('market.orders'), value: formatInt(side?.orderCount) },
];

const sides = computed(() => [
  { key: 'sell', title: i18n.t('market.sell'), rows: sideRows(stats.value?.sell) },
  { key: 'buy', title: i18n.t('market.buy'), rows: sideRows(stats.value?.buy) },
]);

const regionLabel = async (regionId: number): Promise<string> => {
  const regions = await listRegions();
  const region = regions.find((item) => item.regionID === regionId);
  return region ? pickLocale(region.name, lang.value) : String(regionId);
};

const messageOf = (err: unknown): string =>
  (err as { message?: string })?.message ?? String(err);

/** 只认最后一次请求的结果：快速切换物品或地点时丢掉旧响应 */
let latest = 0;

const load = async () => {
  const request = ++latest;
  if (!tradable.value || !props.type) {
    return;
  }

  loading.value = true;
  error.value = undefined;

  const typeId = props.type.typeID;
  const location = marketLocationFor(marketStore.location, typeId);
  let failedHistory: string | undefined;

  try {
    const [nextStats, nextHistory, nextRegionName] = await Promise.all([
      getMarketStats(location, typeId),
      // 历史取不到时订单统计、深度和对比照常显示
      getMarketHistory(location.regionId, typeId).catch((err: unknown) => {
        failedHistory = messageOf(err);
        return [];
      }),
      regionLabel(location.regionId),
    ]);
    if (request !== latest) {
      return;
    }
    stats.value = nextStats;
    history.value = nextHistory;
    historyError.value = failedHistory;
    regionName.value = nextRegionName;
    shownLocation.value = location;
    analysisKey.value = [typeId, location.regionId, location.stationId ?? 0].join('|');
  } catch (err) {
    if (request !== latest) {
      return;
    }
    error.value = messageOf(err);
    stats.value = undefined;
    history.value = [];
  } finally {
    if (request === latest) {
      loading.value = false;
    }
  }
};

watch(
  () => [props.type?.typeID, marketStore.mode, marketStore.hubKey, marketStore.regionId],
  () => {
    void load();
  },
  { immediate: true },
);
</script>

<style scoped>
.market-panel-head {
  flex-wrap: wrap;
}

.market-global {
  font-size: var(--t-sm);
  color: var(--text);
}

.market-panel-head h2 {
  font-size: var(--t-lg);
  margin: 0;
}

.market-body {
  display: flex;
  flex-direction: column;
  gap: var(--s5);
}

.market-scope {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}

.market-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: var(--s5);
}

.market-card {
  padding: var(--s5);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel-inset);
  min-width: 0;
}

.market-card-title {
  margin: 0 0 var(--s3);
  font-size: var(--t-md);
  font-weight: 600;
  color: var(--text);
}

.market-card-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--s4);
  padding: var(--s2) 0;
  border-top: 1px solid var(--line-soft);
}

.market-card-row:first-of-type {
  border-top: 0;
}

.market-card-label {
  font-size: var(--t-sm);
  color: var(--muted);
}

.market-card-value {
  font-size: var(--t-md);
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
</style>
