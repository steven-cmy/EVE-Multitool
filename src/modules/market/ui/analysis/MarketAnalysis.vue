<template>
  <Teleport to="body" :disabled="!fullscreen">
    <div class="analysis" :class="{ 'is-fullscreen': fullscreen }">
      <div class="analysis-head">
        <h3 class="analysis-title">
          {{ i18n.t('market.chart.title') }}
          <span class="analysis-region">{{
            universeHistory && tab === 'history' ? i18n.t('market.universe') : regionName
          }}</span>
        </h3>
        <div class="analysis-actions">
          <IconButton
            :icon="Settings"
            :label="i18n.t('market.chart.settings')"
            :aria-pressed="showSettings"
            :secondary="showSettings"
            @click="showSettings = !showSettings"
          />
          <IconButton
            v-if="tab === 'history' && analysis.rows.length > 0"
            :icon="ArrowAutofitWidth"
            :label="i18n.t('market.chart.fit')"
            @click="chart?.fit()"
          />
          <IconButton
            :icon="fullscreen ? ArrowsMinimize : ArrowsMaximize"
            :label="i18n.t(fullscreen ? 'market.chart.exitFullscreen' : 'market.chart.fullscreen')"
            :aria-pressed="fullscreen"
            @click="fullscreen = !fullscreen"
          />
        </div>
      </div>

      <dl v-if="history.length > 0" class="analysis-stats">
        <div>
          <dt>{{ i18n.t('market.chart.liquidity') }}</dt>
          <dd class="num">
            <n-popover trigger="click">
              <template #trigger>
                <button type="button" class="analysis-score">{{ liquidity.score ?? '—' }} / 100</button>
              </template>
              <div class="analysis-score-detail">
                <p>{{ i18n.t('market.chart.liquidityNote', shares) }}</p>
                <div v-for="part in liquidityParts" :key="part.key">
                  <span>{{ part.label }}</span>
                  <span class="num">{{ part.value }}</span>
                </div>
              </div>
            </n-popover>
          </dd>
        </div>
        <div>
          <dt>{{ i18n.t('market.chart.dailyVolume') }}</dt>
          <dd class="num">{{ compact(liquidity.dailyVolume) }}</dd>
        </div>
        <div>
          <dt>{{ i18n.t('market.chart.dailyTurnover') }}</dt>
          <dd class="num">{{ compact(liquidity.dailyTurnover) }}</dd>
        </div>
        <div>
          <dt>{{ i18n.t('market.chart.activeDays') }}</dt>
          <dd class="num">{{ liquidity.activeDays }} / {{ liquidity.window }}</dd>
        </div>
        <div>
          <dt>{{ i18n.t('market.chart.spreadPercent') }}</dt>
          <dd class="num">{{ percent(spread) }}</dd>
        </div>
      </dl>

      <n-tabs v-model:value="tab" type="line" size="small">
        <n-tab name="history">{{ i18n.t('market.history') }}</n-tab>
        <n-tab name="depth">{{ i18n.t('market.chart.depthTab') }}</n-tab>
        <n-tab v-if="!singleMarket" name="compare">{{ i18n.t('market.chart.compareTab') }}</n-tab>
      </n-tabs>

      <div class="analysis-body">
        <div class="analysis-main">
          <div v-if="tab !== 'depth'" class="analysis-toolbar">
            <n-radio-group v-model:value="settings.range" size="small">
              <n-radio-button v-for="value in RANGES" :key="value" :value="value">
                {{ i18n.t(`market.chart.range.${value}`) }}
              </n-radio-button>
            </n-radio-group>
          </div>

          <template v-if="tab === 'history'">
            <n-alert v-if="historyError" type="error" :title="i18n.t('types.loadFailed')">
              {{ historyError }}
            </n-alert>
            <n-empty v-else-if="history.length === 0" :description="i18n.t('market.noHistory')" />
            <template v-else>
              <HistoryChart ref="chart" :analysis="analysis" :settings="chartSettings" />
              <p class="analysis-note">
                {{ i18n.t('help.sources') }}
                <HelpHint :label="i18n.t('help.sources')">{{ i18n.t(historyNote) }}</HelpHint>
              </p>
            </template>
          </template>

          <DepthPanel v-else-if="tab === 'depth'" :type-id="typeId" :location="location" />

          <ComparePanel
            v-show="tab === 'compare'"
            v-if="compareOpened"
            :type-id="typeId"
            :item-volume="itemVolume"
            :latest-date="latestDate"
          />
        </div>
      </div>

      <n-modal
        v-model:show="showSettings"
        preset="card"
        :title="i18n.t('market.chart.settings')"
        class="analysis-modal"
      >
        <ChartSettingsPanel
          :tab="tab"
          :can-export="analysis.rows.length > 0"
          :universe="universeHistory"
          @export-csv="exportCsv"
          @export-png="exportPng"
        />
      </n-modal>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ArrowAutofitWidth, ArrowsMaximize, ArrowsMinimize, Settings } from '@vicons/tabler';
import type { HistoryEntry, MarketLocation } from '@/core/capabilities/prices';
import { useChartSettingsStore } from '@/modules/market/store/ChartSettingsStore';
import { analyseHistory, analysisToCsv } from '@/modules/market/domain/analysis';
import { LIQUIDITY_PARTS, RANGES } from '@/modules/market/domain/chartSettings';
import { isoDate } from '@/modules/market/domain/indicators';
import { liquidityOf, weightShares } from '@/modules/market/domain/liquidity';
import ChartSettingsPanel from './ChartSettingsPanel.vue';
import ComparePanel from './ComparePanel.vue';
import DepthPanel from './DepthPanel.vue';
import HistoryChart from './HistoryChart.vue';
import IconButton from './IconButton.vue';
import { useMarketFormat } from './format';
import { keepOnBack } from '@/shared/back/pageMemory';

const props = defineProps<{
  typeId: number;
  /** 单个物品的打包体积 m³ */
  itemVolume: number;
  location: MarketLocation;
  regionName: string;
  history: HistoryEntry[];
  historyError?: string;
  /** 全宇宙只有一个市场时没有中心对比 */
  singleMarket?: boolean;
  /** `history` 是所有星域合并的，不是 `location` 所在星域的 */
  universeHistory?: boolean;
  /** 当前买卖价差（%） */
  spread?: number;
}>();

const i18n = useI18n();
const { compact, percent } = useMarketFormat();
const store = useChartSettingsStore();
const settings = computed(() => store.settings);
const chartSettings = computed(() =>
  props.universeHistory
    ? { ...settings.value, priceStyle: settings.value.universeStyle }
    : settings.value,
);
const historyNote = computed(() => {
  if (props.universeHistory) {
    return 'market.chart.historyNoteUniverse';
  }
  return props.singleMarket ? 'market.chart.historyNoteGlobal' : 'market.chart.historyNote';
});

const tab = ref<'history' | 'depth' | 'compare'>('history');
keepOnBack('market.analysisTab', tab);
/** 对比页打开过一次后保留，切换标签不丢已取到的数据 */
const compareOpened = ref(tab.value === 'compare');
watch(tab, (next) => {
  compareOpened.value ||= next === 'compare';
});

const showSettings = ref(false);
const fullscreen = ref(false);
const chart = ref<InstanceType<typeof HistoryChart>>();

const analysis = computed(() => analyseHistory(props.history, settings.value));

/** ESI 历史最新到两天前；物品很久没成交时窗口按这个日期算 */
const latestDate = computed(() => {
  const own = props.history[props.history.length - 1]?.date ?? '';
  const market = isoDate(Date.now() - 2 * 86_400_000);
  return own > market ? own : market;
});

const liquidity = computed(() =>
  liquidityOf(
    props.history,
    settings.value.liquidity.window,
    props.spread,
    latestDate.value,
    settings.value.liquidity.weights,
  ),
);

const shares = computed(() => {
  const raw = weightShares(settings.value.liquidity.weights);
  return Object.fromEntries(LIQUIDITY_PARTS.map((part) => [part, Math.round(raw[part])]));
});

const liquidityParts = computed(() => {
  const { parts } = liquidity.value;
  const show = (value: number | undefined) =>
    value === undefined ? '—' : String(Math.round(value));
  return [
    { key: 'turnover', label: i18n.t('market.chart.dailyTurnover'), value: show(parts.turnover) },
    { key: 'orders', label: i18n.t('market.chart.metric.orders'), value: show(parts.orders) },
    { key: 'activity', label: i18n.t('market.chart.activeDays'), value: show(parts.activity) },
    { key: 'spread', label: i18n.t('market.chart.spreadPercent'), value: show(parts.spread) },
  ];
});

const download = (blob: Blob, extension: string) => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  const scope = props.universeHistory ? 'universe' : props.location.regionId;
  link.download = `market-${props.typeId}-${scope}.${extension}`;
  link.click();
  URL.revokeObjectURL(link.href);
};

const exportCsv = () => {
  download(new Blob([analysisToCsv(analysis.value)], { type: 'text/csv;charset=utf-8' }), 'csv');
};

const exportPng = () => {
  chart.value?.screenshot()?.toBlob((blob) => {
    if (blob) {
      download(blob, 'png');
    }
  });
};

const onKey = (event: KeyboardEvent) => {
  if (event.key === 'Escape') {
    fullscreen.value = false;
  }
};

const release = () => {
  window.removeEventListener('keydown', onKey);
  document.body.style.overflow = '';
};

watch(fullscreen, (on) => {
  if (on) {
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
  } else {
    release();
  }
});

onBeforeUnmount(() => {
  if (fullscreen.value) {
    release();
  }
});
</script>

<style scoped>
.analysis {
  display: flex;
  flex-direction: column;
  gap: var(--s5);
  min-width: 0;
}

.analysis.is-fullscreen {
  position: fixed;
  inset: 0;
  z-index: 1500;
  overflow: auto;
  padding: var(--s7);
  background: var(--panel);
}

.analysis-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
}

.analysis-title {
  display: flex;
  align-items: baseline;
  gap: var(--s3);
  margin: 0;
  font-size: var(--t-md);
}

.analysis-region {
  font-size: var(--t-sm);
  font-weight: 400;
  color: var(--muted);
}

.analysis-actions,
.analysis-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3);
}

.analysis-body {
  min-width: 0;
}

.analysis-main {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  min-width: 0;
}

.analysis-note {
  margin: 0;
  font-size: var(--t-xs);
  color: var(--dim);
}

.analysis-score {
  padding: 0;
  border: 0;
  border-bottom: 1px dotted var(--accent-dim);
  background: none;
  color: var(--accent);
  font: inherit;
  cursor: pointer;
}

.analysis-score-detail {
  max-width: 18rem;
  font-size: var(--t-sm);
}

.analysis-score-detail p {
  margin: 0 0 var(--s3);
  color: var(--muted);
}

.analysis-score-detail div {
  display: flex;
  justify-content: space-between;
  gap: var(--s6);
}
</style>
<style>
.analysis-modal {
  width: min(480px, 94vw);
}

.analysis-modal {
  max-height: 90vh;
  display: flex;
  flex-direction: column;
}

.analysis-modal .n-card-content {
  min-height: 0;
  overflow-y: auto;
}

/* 走势、深度、对比三个子面板共用 */
.analysis-stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: var(--s4);
  margin: 0;
}

.analysis-stats > div {
  padding: var(--s3) var(--s5);
  border: 1px solid var(--line-soft);
  background: var(--panel-inset);
  min-width: 0;
}

.analysis-stats dt {
  font-size: var(--t-xs);
  color: var(--muted);
}

.analysis-stats dd {
  margin: 0;
  color: var(--text);
  overflow-wrap: anywhere;
}

.analysis-table-wrap {
  overflow-x: auto;
}

.analysis-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--t-sm);
  white-space: nowrap;
}

.analysis-table th,
.analysis-table td {
  padding: var(--s3) var(--s5);
  border-bottom: 1px solid var(--line-soft);
  text-align: right;
}

.analysis-table th:first-child {
  text-align: left;
}

.analysis-table thead th {
  color: var(--muted);
  font-weight: 400;
}
</style>
