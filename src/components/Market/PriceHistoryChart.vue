<template>
  <div class="price-history">
    <div class="price-history-head">
      <h3 class="price-history-title">
        {{ i18n.t('market.history') }}
        <span class="price-history-region">{{ regionName }}</span>
      </h3>
      <n-radio-group :value="range" size="small" @update:value="onRange">
        <n-radio-button value="30">{{ i18n.t('market.range30') }}</n-radio-button>
        <n-radio-button value="90">{{ i18n.t('market.range90') }}</n-radio-button>
        <n-radio-button value="all">{{ i18n.t('market.rangeAll') }}</n-radio-button>
      </n-radio-group>
    </div>

    <div v-if="rows.length > 0" class="price-history-canvas">
      <Line :data="chartData" :options="chartOptions" :height="280" />
    </div>
    <n-empty v-else :description="i18n.t('market.noHistory')" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { Line } from 'vue-chartjs';
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
  type ChartData,
  type ChartOptions,
} from 'chart.js';
import type { HistoryEntry } from '@/api/market';
import { useLanguageStore } from '@/stores/LanguageStore';

// 按需注册，绝不 import 'chart.js/auto'
ChartJS.register(
  BarController,
  BarElement,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  LineController,
  Filler,
  Tooltip,
  Legend,
);

const props = defineProps<{
  entries: HistoryEntry[];
  regionName: string;
}>();

const i18n = useI18n();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const range = ref<'30' | '90' | 'all'>('90');

const onRange = (next: '30' | '90' | 'all') => {
  range.value = next;
};

const DAY_MS = 86_400_000;

const rows = computed(() => {
  const entries = props.entries;
  if (entries.length === 0 || range.value === 'all') {
    return entries;
  }

  // 用数据里的最后一天做基准，避免数据滞后时把最近一段截掉
  const lastDate = new Date(`${entries[entries.length - 1]!.date}T00:00:00Z`).getTime();
  const days = range.value === '30' ? 29 : 89;
  const cutoff = lastDate - days * DAY_MS;

  return entries.filter(
    (entry) => new Date(`${entry.date}T00:00:00Z`).getTime() >= cutoff,
  );
});

const cssVar = (name: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** 给十六进制 / rgb() 颜色加透明度 */
const withAlpha = (color: string, alpha: number): string => {
  if (color.startsWith('#')) {
    const hex = color.length === 4
      ? color.slice(1).split('').map((part) => part + part).join('')
      : color.slice(1, 7);
    const value = Number.parseInt(hex, 16);
    const r = (value >> 16) & 255;
    const g = (value >> 8) & 255;
    const b = value & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (color.startsWith('rgb(')) {
    return color.replace('rgb(', 'rgba(').replace(')', `, ${alpha})`);
  }
  return color;
};

// Chart.js 支持在 line 图表里混入 bar 数据集，但它的类型定义不允许；
// 这里做一次明确的窄化转换（不是 any），运行时行为由 BarController/BarElement 保证。
const chartData = computed(
  () =>
    ({
      labels: rows.value.map((entry) => entry.date),
      datasets: [
        {
          type: 'line',
          label: i18n.t('market.average'),
          data: rows.value.map((entry) => entry.average),
          borderColor: cssVar('--accent'),
          backgroundColor: withAlpha(cssVar('--accent'), 0.1),
          borderWidth: 2,
          pointRadius: 0,
          tension: 0.25,
          fill: false,
          yAxisID: 'price',
        },
        {
          type: 'line',
          label: i18n.t('market.lowest'),
          data: rows.value.map((entry) => entry.lowest),
          borderColor: 'transparent',
          pointRadius: 0,
          fill: false,
          yAxisID: 'price',
        },
        {
          type: 'line',
          label: i18n.t('market.highest'),
          data: rows.value.map((entry) => entry.highest),
          borderColor: 'transparent',
          backgroundColor: withAlpha(cssVar('--accent'), 0.14),
          pointRadius: 0,
          borderWidth: 0,
          fill: '-1',
          yAxisID: 'price',
        },
        {
          type: 'bar',
          label: i18n.t('market.volume'),
          data: rows.value.map((entry) => entry.volume),
          backgroundColor: withAlpha(cssVar('--muted'), 0.28),
          borderWidth: 0,
          yAxisID: 'volume',
        },
      ],
    }) as ChartData<'line'>,
);

const chartOptions = computed<ChartOptions<'line'>>(() => {
  const text = cssVar('--text-soft');
  const muted = cssVar('--muted');
  const grid = cssVar('--line-soft');

  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    locale: lang.value,
    plugins: {
      legend: {
        labels: { color: text, boxWidth: 12, boxHeight: 8 },
      },
      tooltip: {
        backgroundColor: cssVar('--panel-2'),
        borderColor: grid,
        borderWidth: 1,
        titleColor: text,
        bodyColor: text,
      },
    },
    scales: {
      price: {
        position: 'left',
        grid: { color: grid },
        ticks: { color: muted, maxTicksLimit: 6 },
      },
      volume: {
        position: 'right',
        grid: { display: false },
        ticks: { color: muted, maxTicksLimit: 4 },
      },
      x: {
        grid: { display: false },
        ticks: { color: muted, maxTicksLimit: 8, maxRotation: 0 },
      },
    },
  };
});
</script>

<style scoped>
.price-history {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  min-width: 0;
}

.price-history-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
  flex-wrap: wrap;
}

.price-history-title {
  display: flex;
  align-items: baseline;
  gap: var(--s3);
  margin: 0;
  font-size: var(--t-md);
  font-weight: 600;
  color: var(--text);
}

.price-history-region {
  font-size: var(--t-sm);
  font-weight: 400;
  color: var(--muted);
}

.price-history-canvas {
  position: relative;
  height: 280px;
  min-width: 0;
}

@media (max-width: 600px) {
  .price-history-canvas {
    height: 220px;
  }
}
</style>
