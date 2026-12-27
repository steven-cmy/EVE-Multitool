<template>
  <div ref="container" class="compare-canvas"></div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  ColorType,
  createChart,
  LineSeries,
  PriceScaleMode,
  type IChartApi,
} from 'lightweight-charts';
import { useSettingsStore } from '@/core/settings/SettingsStore';
import { chartFontSize, cssVar, useMarketFormat } from './format';

export interface CompareSeries {
  label: string;
  color: string;
  points: { time: string; value: number }[];
}

const props = defineProps<{ series: CompareSeries[]; percent: boolean }>();

const { uiLang, isk } = useMarketFormat();
const settings = useSettingsStore();
const container = ref<HTMLDivElement>();
let chart: IChartApi | undefined;

const destroy = () => {
  chart?.remove();
  chart = undefined;
};

const draw = () => {
  if (!container.value) {
    return;
  }
  destroy();
  const grid = cssVar('--line-soft', '#1a2934');
  const border = cssVar('--line', '#263743');
  chart = createChart(container.value, {
    autoSize: true,
    layout: {
      background: { type: ColorType.Solid, color: cssVar('--panel', '#0d151d') },
      textColor: cssVar('--muted', '#7e94a2'),
      fontSize: chartFontSize(),
      // 署名链接放在图表下方（MarketAnalysis）和关于页
      attributionLogo: false,
    },
    grid: { vertLines: { color: grid }, horzLines: { color: grid } },
    rightPriceScale: {
      borderColor: border,
      mode: props.percent ? PriceScaleMode.Percentage : PriceScaleMode.Normal,
    },
    timeScale: {
      borderColor: border,
      minBarSpacing: 0.5,
      fixLeftEdge: true,
      fixRightEdge: true,
      // 打开设置面板、进出全屏时保持看到的日期范围
      lockVisibleTimeRangeOnResize: true,
    },
    handleScroll: { vertTouchDrag: false },
    localization: { locale: uiLang.value, dateFormat: 'yyyy-MM-dd' },
  });
  for (const item of props.series) {
    chart
      .addSeries(LineSeries, {
        color: item.color,
        lineWidth: 2,
        title: item.label,
        priceLineVisible: false,
        // 百分比坐标下保留库自带的格式
        ...(props.percent
          ? {}
          : { priceFormat: { type: 'custom' as const, formatter: isk, minMove: 0.01 } }),
      })
      .setData(item.points);
  }
  chart.timeScale().fitContent();
};

onMounted(draw);
watch(() => [props.series, props.percent, uiLang.value, settings.fontSize], draw);
onBeforeUnmount(destroy);
</script>

<style scoped>
.compare-canvas {
  height: 320px;
  min-width: 0;
}

@media (max-width: 600px) {
  .compare-canvas {
    height: 240px;
  }
}
</style>
