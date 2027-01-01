<template>
  <div v-if="tradable" class="market-body">
    <MarketSkeleton v-if="loading" kind="analysis" />

    <n-alert v-else-if="error" type="error" :title="i18n.t('types.loadFailed')">
      {{ error }}
      <n-button size="tiny" class="market-retry" @click="load">
        {{ i18n.t('market.chart.retry') }}
      </n-button>
    </n-alert>

    <template v-else>
      <p class="market-scope">
        {{ scopeNote }}
        <HelpHint :label="$t('help.calc')">{{ i18n.t('market.fivePercentNote') }}</HelpHint>
      </p>
      <p v-if="contractsIncluded !== undefined" class="market-scope market-contracts">
        <span class="market-contracts-tag">{{ i18n.t('market.contractsInStats.badge') }}</span>
        {{ i18n.t('market.contractsInStats.note', contractsIncluded) }}
      </p>

      <n-empty v-if="noOrders" size="small" :description="i18n.t('market.chart.noOrders')" />

      <div class="market-cards">
        <div v-for="side in sides" :key="side.key" class="market-card">
          <h3 class="market-card-title">{{ side.title }}</h3>
          <div v-for="row in side.rows" :key="row.key" class="market-card-row">
            <span class="market-card-label">{{ row.label }}</span>
            <span class="market-card-value num">
              <PriceText v-if="row.isPrice" :value="row.amount" />
              <template v-else>{{ row.value }}</template>
            </span>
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
        :universe-history="historyScope?.kind === 'universe'"
        :history="history"
        :history-error="historyError"
        :spread="spread"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, defineAsyncComponent, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  getMarketHistory,
  getMarketOrders,
  getMarketStats,
  getUniverseHistory,
  type HistoryEntry,
  type MarketLocation,
  type MarketSideStats,
  type MarketStats,
} from '@/core/capabilities/prices';
import { isGlobalMarketType, marketLocationFor } from '@/core/capabilities/prices/globalMarket';
import { listRegions, pickLocale, type SdeType } from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useMarketPageStore } from '@/shared/market/MarketPageStore';
import PriceText from '@/shared/price/PriceText.vue';
import MarketSkeleton from './MarketSkeleton.vue';
import { isMarketTradable } from './tradable';
import { spreadOf } from '@/modules/market/domain/depth';
import { locationScope } from '@/modules/market/domain/orderScope';
import { getStatsContractOrders, sideStatsWithContracts } from '@/modules/market/domain/contractOrders';
import { useOrderPrefsStore } from '@/modules/market/store/OrderPrefsStore';

/** 图表库只在需要显示分析时加载 */
const MarketAnalysis = defineAsyncComponent({
  loader: () => import('./analysis/MarketAnalysis.vue'),
  // 图表库下载期间显示和最终布局同样大小的占位
  loadingComponent: MarketSkeleton,
  delay: 0,
});

const props = defineProps<{ type?: SdeType }>();

const i18n = useI18n();
const langStore = useLanguageStore();
const marketStore = useMarketPageStore();
const lang = computed(() => langStore.getNameLang());
/** 数字格式和说明文字跟随界面语言 */
const uiLang = computed(() => langStore.getShortLocale() ?? 'en');

const prefsStore = useOrderPrefsStore();
/** 本次统计含合同时，两侧各计入了多少份；没开这个开关时是 undefined */
const contractsIncluded = ref<{ sell: number; buy: number }>();

const loading = ref(false);
const error = ref<string>();
const stats = ref<MarketStats>();
const history = shallowRef<HistoryEntry[]>([]);
const historyError = ref<string>();
/**
 * 选全宇宙时历史实际用的范围：`universe` 是所有星域合并；后端还在回填（`filling`）或
 * 取不到（`unavailable`）时，用的是所选星系所在的星域。其他粒度没有这一项。
 */
const historyScope = shallowRef<{
  kind: 'universe' | 'filling' | 'unavailable';
  from?: string;
  to?: string;
}>();
const regionName = ref('');
/** 当前画面上这批数据对应的物品与地点 */
const shownLocation = shallowRef<MarketLocation>(marketStore.location);
const analysisKey = ref('');

const spread = computed(
  () => spreadOf(stats.value?.sell.best ?? 0, stats.value?.buy.best ?? 0)?.percent,
);

const noOrders = computed(
  () => (stats.value?.sell.orderCount ?? 0) + (stats.value?.buy.orderCount ?? 0) === 0,
);

const tradable = computed(() => isMarketTradable(props.type));

/** PLEX 之类的全宇宙市场：没有星域和交易中心可选 */
const global = computed(() => props.type !== undefined && isGlobalMarketType(props.type.typeID));

const scopeNote = computed(() => {
  if (global.value) {
    return i18n.t('market.scopeGlobal');
  }
  if (historyScope.value) {
    const { kind, from, to } = historyScope.value;
    const values = { region: regionName.value, from, to };
    if (kind === 'universe') {
      return i18n.t('market.scopeUniverse', values);
    }
    return kind === 'filling'
      ? i18n.t('market.scopeUniverseFilling', values)
      : i18n.t('market.scopeUniverseUnavailable', values);
  }
  return marketStore.mode === 'hub' ? i18n.t('market.scopeHub') : i18n.t('market.scopeRegion');
});

const formatInt = (value?: number): string =>
  value === undefined ? '—' : value.toLocaleString(uiLang.value);

const sideRows = (
  side: MarketSideStats | undefined,
): { key: string; label: string; value: string; isPrice?: boolean; amount?: number }[] => [
  { key: 'best', label: i18n.t('market.best'), value: '', isPrice: true, amount: side?.best },
  { key: 'percentile', label: i18n.t('market.percentile'), value: '', isPrice: true, amount: side?.percentile },
  {
    key: 'weightedAverage',
    label: i18n.t('market.weightedAverage'),
    value: '',
    isPrice: true,
    amount: side?.weightedAverage,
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

/** 统计要含合同时才取：该地点的市场订单和同一物品的出售、收购合同（订单有缓存，不额外请求） */
const contractsAndOrders = async (location: MarketLocation, typeId: number) => {
  const scope = locationScope(location);
  const [all, contracts] = await Promise.all([
    getMarketOrders(location.regionId, typeId),
    getStatsContractOrders(typeId, location.regionId, location.stationId, location.systemId),
  ]);
  return { orders: scope ? all.filter(scope) : all, contracts };
};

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
  // 全宇宙没有单一的订单簿：选全宇宙时，订单统计和深度看所选星系所在的整个星域
  const { location: selected, mode } = marketStore;
  const location = marketLocationFor(
    mode === 'universe' ? { regionId: selected.regionId } : selected,
    typeId,
  );
  let failedHistory: string | undefined;
  let nextScope: typeof historyScope.value;

  /** 选全宇宙时优先用合并的历史；没有或还没回填完时退回星域的历史 */
  const loadHistory = async (): Promise<HistoryEntry[]> => {
    if (mode === 'universe' && !isGlobalMarketType(typeId)) {
      const merged = await getUniverseHistory(typeId);
      const { from, to } = merged ?? {};
      if (merged?.complete) {
        nextScope = { kind: 'universe', from, to };
        return merged.entries;
      }
      nextScope = { kind: from && to ? 'filling' : 'unavailable', from, to };
    }
    return getMarketHistory(location.regionId, typeId);
  };

  try {
    const withContracts = prefsStore.prefs.contractsInStats;
    const [baseStats, nextHistory, nextRegionName, extra] = await Promise.all([
      getMarketStats(location, typeId),
      // 历史取不到时订单统计、深度和对比照常显示
      loadHistory().catch((err: unknown) => {
        failedHistory = messageOf(err);
        return [];
      }),
      regionLabel(location.regionId),
      withContracts ? contractsAndOrders(location, typeId) : undefined,
    ]);
    if (request !== latest) {
      return;
    }
    // 开关打开：两侧各用「市场订单 + 同侧合同」重算，历史、均价不变
    const nextStats: MarketStats | undefined = baseStats && extra
      ? {
          ...baseStats,
          sell: sideStatsWithContracts(extra.orders, extra.contracts, 'sell'),
          buy: sideStatsWithContracts(extra.orders, extra.contracts, 'buy'),
        }
      : baseStats;
    const buying = extra?.contracts.filter((order) => order.is_buy_order).length ?? 0;
    contractsIncluded.value = extra && { sell: extra.contracts.length - buying, buy: buying };
    stats.value = nextStats;
    history.value = nextHistory;
    historyError.value = failedHistory;
    historyScope.value = nextScope;
    regionName.value = nextRegionName;
    shownLocation.value = location;
    analysisKey.value = [typeId, location.regionId, location.stationId ?? 0, location.systemId ?? 0, withContracts ? 'c' : '', nextScope?.kind ?? ''].join('|');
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
  () => [
    props.type?.typeID,
    marketStore.locationKey,
    prefsStore.prefs.contractsInStats,
  ],
  () => {
    void load();
  },
  { immediate: true },
);
</script>

<style scoped>
.market-body {
  display: flex;
  flex-direction: column;
  gap: var(--s5);
}

.market-retry {
  margin-left: var(--s4);
}

.market-contracts-tag {
  padding: 0 var(--s2);
  border: 1px solid var(--line);
  border-radius: 3px;
  color: var(--accent, inherit);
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
