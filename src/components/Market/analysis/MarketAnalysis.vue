<template>
  <Teleport to="body" :disabled="!fullscreen">
    <div class="analysis" :class="{ 'is-fullscreen': fullscreen }">
      <div class="analysis-head">
        <h3 class="analysis-title">
          {{ i18n.t('market.chart.title') }}
          <span class="analysis-region">{{ regionName }}</span>
        </h3>
        <div class="analysis-actions">
          <n-button size="small" :aria-pressed="showSettings" @click="showSettings = !showSettings">
            {{ i18n.t('market.chart.settings') }}
          </n-button>
          <template v-if="tab === 'history' && analysis.rows.length > 0">
            <n-button size="small" @click="chart?.fit()">
              {{ i18n.t('market.chart.fit') }}
            </n-button>
            <n-button size="small" @click="exportCsv">CSV</n-button>
            <n-button size="small" @click="exportPng">PNG</n-button>
          </template>
          <n-button size="small" :aria-pressed="fullscreen" @click="fullscreen = !fullscreen">
            {{ i18n.t(fullscreen ? 'market.chart.exitFullscreen' : 'market.chart.fullscreen') }}
          </n-button>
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
        <n-tab name="compare">{{ i18n.t('market.chart.compareTab') }}</n-tab>
      </n-tabs>

      <div class="analysis-body" :class="{ 'has-settings': showSettings }">
        <div class="analysis-main">
          <div v-if="tab !== 'depth'" class="analysis-toolbar">
            <n-radio-group v-model:value="settings.range" size="small">
              <n-radio-button v-for="value in RANGES" :key="value" :value="value">
                {{ i18n.t(`market.chart.range.${value}`) }}
              </n-radio-button>
            </n-radio-group>
          </div>

          <template v-if="tab === 'history'">
            <div class="analysis-toggles" role="group" :aria-label="i18n.t('market.chart.settings')">
              <button
                v-for="toggle in toggles"
                :key="toggle.key"
                type="button"
                class="analysis-toggle"
                :class="{ 'is-on': toggle.on }"
                :aria-pressed="toggle.on"
                @click="toggle.flip"
              >
                {{ toggle.label }}
              </button>
            </div>
            <n-alert v-if="historyError" type="error" :title="i18n.t('types.loadFailed')">
              {{ historyError }}
            </n-alert>
            <n-empty v-else-if="history.length === 0" :description="i18n.t('market.noHistory')" />
            <template v-else>
              <HistoryChart ref="chart" :analysis="analysis" :settings="settings" />
              <p class="analysis-note">{{ i18n.t('market.chart.historyNote') }}</p>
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

        <ChartSettingsPanel
          v-if="showSettings"
          :tab="tab"
          class="analysis-settings"
          @close="showSettings = false"
        />
      </div>

      <!-- 图内 logo 已关闭，图表库的许可要求页面上保留指向 tradingview.com 的署名链接 -->
      <p v-if="tab !== 'depth'" class="analysis-note analysis-credit">
        <a href="https://www.tradingview.com/" target="_blank" rel="noopener">
          TradingView Lightweight Charts™
        </a>
      </p>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { HistoryEntry, MarketLocation } from '@/api/market';
import { useChartSettingsStore } from '@/stores/ChartSettingsStore';
import { analyseHistory, analysisToCsv } from '@/tools/market/analysis';
import { LIQUIDITY_PARTS, RANGES } from '@/tools/market/chartSettings';
import { isoDate } from '@/tools/market/indicators';
import { liquidityOf, weightShares } from '@/tools/market/liquidity';
import ChartSettingsPanel from './ChartSettingsPanel.vue';
import ComparePanel from './ComparePanel.vue';
import DepthPanel from './DepthPanel.vue';
import HistoryChart from './HistoryChart.vue';
import { useMarketFormat } from './format';

const props = defineProps<{
  typeId: number;
  /** 单个物品的打包体积 m³ */
  itemVolume: number;
  location: MarketLocation;
  regionName: string;
  history: HistoryEntry[];
  historyError?: string;
  /** 当前买卖价差（%） */
  spread?: number;
}>();

const i18n = useI18n();
const { compact, percent } = useMarketFormat();
const store = useChartSettingsStore();
const settings = computed(() => store.settings);

const tab = ref<'history' | 'depth' | 'compare'>('history');
/** 对比页打开过一次后保留，切换标签不丢已取到的数据 */
const compareOpened = ref(false);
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

const toggles = computed(() => {
  const s = settings.value;
  const item = (key: string, label: string, on: boolean, flip: () => void) => ({
    key,
    label,
    on,
    flip,
  });
  return [
    ...s.ma.map((ma, index) =>
      item(`ma${index}`, `${ma.type.toUpperCase()}${ma.period}`, ma.enabled, () => {
        ma.enabled = !ma.enabled;
      }),
    ),
    item('bollinger', i18n.t('market.chart.bollinger'), s.bollinger.enabled, () => {
      s.bollinger.enabled = !s.bollinger.enabled;
    }),
    item('channel', i18n.t('market.chart.channel'), s.channel.enabled, () => {
      s.channel.enabled = !s.channel.enabled;
    }),
    item('volume', i18n.t('market.chart.volumePane'), s.volume.enabled, () => {
      s.volume.enabled = !s.volume.enabled;
    }),
    item('volatility', i18n.t('market.chart.line.volatility'), s.volatility.enabled, () => {
      s.volatility.enabled = !s.volatility.enabled;
    }),
    item('dailyRange', i18n.t('market.chart.line.dailyRange'), s.dailyRange.enabled, () => {
      s.dailyRange.enabled = !s.dailyRange.enabled;
    }),
    item('markers', i18n.t('market.chart.markers'), s.markers.enabled, () => {
      s.markers.enabled = !s.markers.enabled;
    }),
    item('log', i18n.t('market.chart.logScale'), s.logScale, () => {
      s.logScale = !s.logScale;
    }),
  ];
});

const download = (blob: Blob, extension: string) => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `market-${props.typeId}-${props.location.regionId}.${extension}`;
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
.analysis-toolbar,
.analysis-toggles {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3);
}

.analysis-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--s6);
  align-items: start;
}

.analysis-body.has-settings {
  grid-template-columns: minmax(0, 1fr) 21rem;
}

.analysis-main {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  min-width: 0;
}

.analysis-settings {
  max-height: 80vh;
  overflow-y: auto;
}

.analysis-toggle {
  padding: var(--s1) var(--s4);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel-inset);
  color: var(--muted);
  font: inherit;
  font-size: var(--t-sm);
  cursor: pointer;
}

.analysis-toggle.is-on {
  border-color: var(--accent-dim);
  background: var(--accent-soft);
  color: var(--text);
}

.analysis-note {
  margin: 0;
  font-size: var(--t-xs);
  color: var(--dim);
}

.analysis-credit {
  text-align: right;
}

.analysis-credit a {
  color: inherit;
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

@media (max-width: 900px) {
  /* 窄屏：设置固定在屏幕下半部，上面仍看得到图；留白让图能滚到面板上方 */
  .analysis-body.has-settings {
    grid-template-columns: minmax(0, 1fr);
    padding-bottom: 45vh;
  }

  .analysis-settings {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 1600;
    max-height: 45vh;
    padding: var(--s5);
    border-top: 1px solid var(--accent-dim);
    background: var(--panel);
  }
}
</style>
<style>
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
