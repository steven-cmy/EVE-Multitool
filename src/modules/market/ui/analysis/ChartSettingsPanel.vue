<template>
  <aside class="knobs" :aria-label="i18n.t('market.chart.settings')">
    <div class="knobs-head">
      <n-button size="tiny" secondary @click="resetTab">
        {{ i18n.t('market.chart.resetTab') }}
      </n-button>
      <n-button size="tiny" tertiary type="warning" @click="store.reset()">
        {{ i18n.t('market.chart.resetAll') }}
      </n-button>
    </div>

    <template v-if="tab === 'history'">
      <section v-if="canExport" class="knobs-group">
        <h4>{{ i18n.t('market.chart.export') }}</h4>
        <div class="knobs-export">
          <n-button size="small" @click="emit('export-csv')">CSV</n-button>
          <n-button size="small" @click="emit('export-png')">PNG</n-button>
        </div>
      </section>

      <section class="knobs-group">
        <h4>{{ i18n.t('market.chart.group.price') }}</h4>
        <label class="knobs-row">
          <span>{{ i18n.t('market.chart.priceStyle') }}</span>
          <n-select
            v-model:value="s[universe ? 'universeStyle' : 'priceStyle']"
            :options="options('style', PRICE_STYLES)"
            size="small"
            class="knobs-select"
          />
        </label>
        <label class="knobs-row">
          <span>{{ i18n.t('market.chart.priceBasis') }}</span>
          <n-select
            v-model:value="s.priceBasis"
            :options="options('basis', PRICE_BASES)"
            size="small"
            class="knobs-select"
          />
        </label>
        <label class="knobs-row">
          <span>{{ i18n.t('market.chart.logScale') }}</span>
          <n-switch v-model:value="s.logScale" size="small" />
        </label>
        <label class="knobs-row">
          <span>{{ i18n.t('market.chart.trimSpikes') }}</span>
          <n-switch v-model:value="s.trimSpikes" size="small" />
        </label>
        <NumberKnob
          v-model:value="s.spikeFactor"
          :label="i18n.t('market.chart.spikeFactor')"
          limit="spikeFactor"
          :step="0.5"
          :disabled="!s.trimSpikes"
        />
      </section>

      <section class="knobs-group">
        <h4>{{ i18n.t('market.chart.group.ma') }}</h4>
        <div v-for="(ma, index) in s.ma" :key="index" class="knobs-ma">
          <n-switch
            v-model:value="ma.enabled"
            size="small"
            :aria-label="`${i18n.t('market.chart.group.ma')} ${index + 1}`"
          />
          <i :style="{ background: LINE_COLORS[`ma${index as 0 | 1 | 2}`] }" aria-hidden="true"></i>
          <n-select
            v-model:value="ma.type"
            :options="maOptions"
            size="small"
            class="knobs-ma-type"
          />
          <NumberKnob v-model:value="ma.period" :label="i18n.t('market.chart.period')" limit="period" />
        </div>
      </section>

      <section class="knobs-group">
        <label class="knobs-row knobs-title">
          <span>{{ i18n.t('market.chart.bollinger') }}</span>
          <n-switch v-model:value="s.bollinger.enabled" size="small" />
        </label>
        <NumberKnob
          v-model:value="s.bollinger.period"
          :label="i18n.t('market.chart.period')"
          limit="period"
          :disabled="!s.bollinger.enabled"
        />
        <NumberKnob
          v-model:value="s.bollinger.multiplier"
          :label="i18n.t('market.chart.multiplier')"
          limit="multiplier"
          :step="0.1"
          :disabled="!s.bollinger.enabled"
        />
      </section>

      <section class="knobs-group">
        <label class="knobs-row knobs-title">
          <span>{{ i18n.t('market.chart.channel') }}</span>
          <n-switch v-model:value="s.channel.enabled" size="small" />
        </label>
        <NumberKnob
          v-model:value="s.channel.period"
          :label="i18n.t('market.chart.period')"
          limit="period"
          :disabled="!s.channel.enabled"
        />
      </section>

      <section class="knobs-group">
        <label class="knobs-row knobs-title">
          <span>{{ i18n.t('market.chart.volumePane') }}</span>
          <n-switch v-model:value="s.volume.enabled" size="small" />
        </label>
        <label class="knobs-row">
          <span>{{ i18n.t('market.chart.volumeMetric') }}</span>
          <n-select
            v-model:value="s.volume.metric"
            :options="options('metric', VOLUME_METRICS)"
            :disabled="!s.volume.enabled"
            size="small"
            class="knobs-select"
          />
        </label>
        <label class="knobs-row">
          <span>{{ i18n.t('market.chart.volumeMa') }}</span>
          <n-switch
            v-model:value="s.volume.maEnabled"
            :disabled="!s.volume.enabled"
            size="small"
          />
        </label>
        <NumberKnob
          v-model:value="s.volume.maPeriod"
          :label="i18n.t('market.chart.period')"
          limit="period"
          :disabled="!s.volume.enabled || !s.volume.maEnabled"
        />
      </section>

      <section class="knobs-group">
        <label class="knobs-row knobs-title">
          <span>{{ i18n.t('market.chart.line.volatility') }}</span>
          <n-switch v-model:value="s.volatility.enabled" size="small" />
        </label>
        <NumberKnob
          v-model:value="s.volatility.window"
          :label="i18n.t('market.chart.window')"
          limit="period"
          :disabled="!s.volatility.enabled"
        />
        <label class="knobs-row">
          <span>{{ i18n.t('market.chart.annualized') }}</span>
          <n-switch
            v-model:value="s.volatility.annualized"
            :disabled="!s.volatility.enabled"
            size="small"
          />
        </label>
        <label class="knobs-row knobs-title">
          <span>{{ i18n.t('market.chart.line.dailyRange') }}</span>
          <n-switch v-model:value="s.dailyRange.enabled" size="small" />
        </label>
      </section>

      <section class="knobs-group">
        <label class="knobs-row knobs-title">
          <span>{{ i18n.t('market.chart.markers') }}</span>
          <n-switch v-model:value="s.markers.enabled" size="small" />
        </label>
        <NumberKnob
          v-model:value="s.markers.window"
          :label="i18n.t('market.chart.window')"
          limit="period"
          :disabled="!s.markers.enabled"
        />
        <NumberKnob
          v-model:value="s.markers.multiplier"
          :label="i18n.t('market.chart.markerMultiplier')"
          limit="markerMultiplier"
          :step="0.5"
          :disabled="!s.markers.enabled"
        />
      </section>

      <section class="knobs-group">
        <div class="knobs-row knobs-title">
          <span>
          {{ i18n.t('market.chart.releases') }}
          <HelpHint :label="$t('help.about')">{{ i18n.t('market.chart.releasesHint') }}</HelpHint>
        </span>
          <n-switch v-model:value="s.releases.enabled" size="small" />
        </div>
        <label v-for="item in NEWS_KINDS" :key="item.key" class="knobs-row">
          <span>{{ i18n.t(`market.chart.kind.${item.kind}`) }}</span>
          <n-switch v-model:value="s.releases[item.key]" :disabled="!s.releases.enabled" size="small" />
        </label>
      </section>

      <LiquidityKnobs />
    </template>

    <template v-else>
      <section class="knobs-group">
        <h4>{{ i18n.t('market.chart.group.orders') }}</h4>
        <label class="knobs-row">
          <span>{{ i18n.t('market.chart.filterOutliers') }}</span>
          <n-switch v-model:value="s.orders.filterOutliers" size="small" />
        </label>
        <NumberKnob
          v-model:value="s.orders.outlierFactor"
          :label="i18n.t('market.chart.outlierFactor')"
          limit="outlierFactor"
          :disabled="!s.orders.filterOutliers"
        />
      </section>

      <section v-if="tab === 'depth'" class="knobs-group">
        <h4>{{ i18n.t('market.chart.depth') }}</h4>
        <NumberKnob
          v-model:value="s.depth.windowPercent"
          :label="i18n.t('market.chart.depthWindow')"
          limit="windowPercent"
          :step="5"
        />
        <NumberKnob
          v-model:value="s.depth.levels"
          :label="i18n.t('market.chart.depthLevels')"
          limit="levels"
          :step="10"
        />
        <label class="knobs-row">
          <span>{{ i18n.t('market.chart.logScale') }}</span>
          <n-switch v-model:value="s.depth.logScale" size="small" />
        </label>
        <p class="knobs-hint">{{ i18n.t('market.chart.zeroUnlimited') }}</p>
      </section>

      <template v-else>
        <section class="knobs-group">
          <h4>{{ i18n.t('market.chart.compare') }}</h4>
          <div class="knobs-row knobs-stack">
            <span>{{ i18n.t('market.chart.fromBasis') }}</span>
            <PriceBasisPicker v-model="s.compare.fromBasis" />
          </div>
          <div class="knobs-row knobs-stack">
            <span>
          {{ i18n.t('market.chart.toBasis') }}
          <HelpHint :label="$t('help.about')">{{ i18n.t('market.chart.basisHint') }}</HelpHint>
        </span>
            <PriceBasisPicker v-model="s.compare.toBasis" />
          </div>
          <label class="knobs-row">
            <span>{{ i18n.t('market.chart.percentScale') }}</span>
            <n-switch v-model:value="s.compare.percent" size="small" />
          </label>
          <label class="knobs-row">
            <span>{{ i18n.t('market.chart.priceBasis') }}</span>
            <n-select
              v-model:value="s.priceBasis"
              :options="options('basis', PRICE_BASES)"
              size="small"
              class="knobs-select"
            />
          </label>
        </section>

        <LiquidityKnobs />

        <section class="knobs-group">
          <h4>{{ i18n.t('market.chart.arbitrage') }}</h4>
          <NumberKnob
            v-model:value="s.arbitrage.salesTax"
            :label="i18n.t('market.chart.salesTax')"
            limit="percent"
            :step="0.1"
          />
          <NumberKnob
            v-model:value="s.arbitrage.brokerFee"
            :label="i18n.t('market.chart.brokerFee')"
            limit="percent"
            :step="0.1"
          />
          <NumberKnob
            v-model:value="s.arbitrage.cargo"
            :label="i18n.t('market.chart.cargo')"
            limit="cargo"
            :show-button="false"
          />
          <NumberKnob
            v-model:value="s.arbitrage.haulCost"
            :label="i18n.t('market.chart.haulCost')"
            limit="isk"
            :show-button="false"
          />
          <NumberKnob
            v-model:value="s.arbitrage.budget"
            :label="i18n.t('market.chart.budget')"
            limit="isk"
            :show-button="false"
          />
          <NumberKnob
            v-model:value="s.arbitrage.minMargin"
            :label="i18n.t('market.chart.minMargin')"
            limit="margin"
          />
          <p class="knobs-hint">{{ i18n.t('market.chart.zeroUnlimited') }}</p>
        </section>
      </template>
    </template>

    <!-- 图内 logo 已关闭，图表库的许可要求页面上保留指向 tradingview.com 的署名链接 -->
    <p class="knobs-credit">
      <a href="https://www.tradingview.com/" target="_blank" rel="noopener">
        TradingView Lightweight Charts™
      </a>
    </p>
  </aside>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useChartSettingsStore } from '@/modules/market/store/ChartSettingsStore';
import {
  MA_TYPES,
  PRICE_BASES,
  PRICE_STYLES,
  VOLUME_METRICS,
  type ChartSettings,
} from '@/modules/market/domain/chartSettings';
import PriceBasisPicker from '@/shared/market/PriceBasisPicker.vue';
import { LINE_COLORS } from './format';
import LiquidityKnobs from './LiquidityKnobs.vue';
import NumberKnob from './NumberKnob.vue';

const props = defineProps<{
  tab: 'history' | 'depth' | 'compare';
  /** 有历史数据时才能导出 */
  canExport?: boolean;
  /** 正在看全宇宙合并的历史：图形样式单独记 */
  universe?: boolean;
}>();
const emit = defineEmits<{ 'export-csv': []; 'export-png': [] }>();

const i18n = useI18n();
const store = useChartSettingsStore();
const s = computed(() => store.settings);

const NEWS_KINDS = [
  { key: 'events', kind: 'event' },
  { key: 'balance', kind: 'balance' },
  { key: 'offers', kind: 'offer' },
] as const;

const options = (group: 'style' | 'basis' | 'metric', values: readonly string[]) =>
  values.map((value) => ({ value, label: i18n.t(`market.chart.${group}.${value}`) }));

const maOptions = MA_TYPES.map((value) => ({ value, label: value.toUpperCase() }));

const TAB_KEYS: Record<typeof props.tab, (keyof ChartSettings)[]> = {
  history: [
    'range',
    'logScale',
    'priceStyle',
    'universeStyle',
    'priceBasis',
    'trimSpikes',
    'spikeFactor',
    'ma',
    'bollinger',
    'channel',
    'volume',
    'volatility',
    'dailyRange',
    'markers',
    'releases',
    'liquidity',
  ],
  depth: ['orders', 'depth', 'slippage'],
  compare: ['orders', 'compare', 'arbitrage', 'priceBasis', 'liquidity'],
};

const resetTab = () => store.reset(TAB_KEYS[props.tab]);
</script>

<style scoped>
.knobs {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  min-width: 0;
}

.knobs-head {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3);
  justify-content: flex-end;
}

.knobs-credit {
  margin: 0;
  font-size: var(--t-xs);
  text-align: right;
  color: var(--dim);
}

.knobs-credit a {
  color: inherit;
}

.knobs-group {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s5);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel-inset);
}

.knobs-group h4,
.knobs-title {
  margin: 0;
  font-size: var(--t-md);
  font-weight: 600;
}

.knobs-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
  font-size: var(--t-sm);
  color: var(--muted);
}

.knobs-row.knobs-stack {
  flex-direction: column;
  align-items: flex-start;
  gap: var(--s2);
}

.knobs-title {
  color: var(--text);
  font-size: var(--t-md);
}

.knobs-select {
  width: 8.5rem;
  flex: none;
}

.knobs-ma {
  display: grid;
  grid-template-columns: auto auto minmax(0, 1fr);
  align-items: center;
  gap: var(--s3);
}

.knobs-ma i {
  width: 12px;
  height: 3px;
}

.knobs-ma :deep(.knob) {
  grid-column: 1 / -1;
}

.knobs-export {
  display: flex;
  gap: var(--s3);
}

.knobs-hint {
  margin: 0;
  font-size: var(--t-xs);
  color: var(--dim);
}
</style>
