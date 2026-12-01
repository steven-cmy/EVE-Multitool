<template>
  <div class="history-chart">
    <div class="history-readout" aria-live="off">
      <template v-if="readout">
        <span class="history-readout-date num">{{ readout.date }}</span>
        <span v-for="item in readout.items" :key="item.key" class="history-readout-item">
          <i v-if="item.color" :style="{ background: item.color }" aria-hidden="true"></i>
          <span class="history-readout-label">{{ item.label }}</span>
          <span class="num">{{ item.value }}</span>
        </span>
        <span v-if="!readout.traded" class="history-readout-label">
          {{ i18n.t('market.chart.noTrade') }}
        </span>
      </template>
    </div>
    <div class="history-stage">
      <div ref="container" class="history-canvas" :style="{ '--panes': subPanes }"></div>
      <div class="history-releases" aria-hidden="false">
        <button
          v-for="item in releaseLines"
          :key="releaseKey(item.release)"
          type="button"
          class="history-release"
          :class="{
            'is-active': activeRelease === releaseKey(item.release),
            'is-patch': item.release.kind === 'patch',
          }"
          :style="{ left: `${item.x}px` }"
          :title="releaseLabel(item.release)"
          @click="activeRelease = activeRelease === releaseKey(item.release) ? undefined : releaseKey(item.release)"
          @mouseenter="activeRelease = releaseKey(item.release)"
          @mouseleave="activeRelease = undefined"
        >
          <span class="history-release-tag">{{ releaseLabel(item.release) }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  PriceScaleMode,
  type IChartApi,
  type ISeriesApi,
  type Logical,
  type SeriesType,
  type Time,
} from 'lightweight-charts';
import type { Analysis, AnalysisRow, LineKey } from '@/tools/market/analysis';
import type { ChartSettings } from '@/tools/market/chartSettings';
import { releasesInRange, type GameRelease } from '@/tools/market/releases';
import { cssVar, LINE_COLORS, useMarketFormat } from './format';

const props = defineProps<{ analysis: Analysis; settings: ChartSettings }>();

const i18n = useI18n();
const { lang, isk, int, compact, percent } = useMarketFormat();

const container = ref<HTMLDivElement>();
const chart = shallowRef<IChartApi>();
const hoverDate = ref<string>();
const activeRelease = ref<string>();
/** 资料片竖线在图内的横坐标（像素），随缩放/平移更新 */
const releaseKey = (release: GameRelease) => `${release.kind}|${release.date}|${release.name}`;
const releaseLabel = (release: GameRelease) =>
  `${release.kind === 'patch' ? `${i18n.t('market.chart.patch')} ` : ''}${release.name} · ${release.date}`;
const releaseX = ref<Map<string, number>>(new Map());
const releaseLines = computed(() =>
  props.settings.releases.enabled
    ? releasesInRange(props.analysis.rows.map((row) => row.date))
        .map((item) => ({ ...item, x: releaseX.value.get(item.release.date) }))
        .filter((item): item is typeof item & { x: number } => item.x !== undefined)
    : [],
);

const updateReleaseX = () => {
  const api = chart.value;
  const next = new Map<string, number>();
  if (api) {
    const width = api.timeScale().width();
    for (const { release, index } of releasesInRange(props.analysis.rows.map((row) => row.date))) {
      const x = api.timeScale().logicalToCoordinate(index as Logical);
      if (x !== null && x >= 0 && x <= width) {
        next.set(release.date, x);
      }
    }
  }
  releaseX.value = next;
};
/** 当前画面对应的日期范围；没变时重画保留缩放位置 */
let drawnRange = '';

const PERCENT_LINES: LineKey[] = ['volatility', 'dailyRange'];

const subPanes = computed(
  () =>
    Number(props.settings.volume.enabled) +
    Number(props.settings.volatility.enabled) +
    Number(props.settings.dailyRange.enabled),
);

const lineLabel = (key: LineKey): string => {
  const maIndex = ['ma0', 'ma1', 'ma2'].indexOf(key);
  if (maIndex >= 0) {
    const ma = props.settings.ma[maIndex]!;
    return `${ma.type.toUpperCase()}${ma.period}`;
  }
  return i18n.t(`market.chart.line.${key}`);
};

const rowsByDate = computed(
  () => new Map<string, AnalysisRow>(props.analysis.rows.map((row) => [row.date, row])),
);

/** 十字光标所在的日子；没有光标时显示最后一天 */
const readout = computed(() => {
  const row =
    (hoverDate.value ? rowsByDate.value.get(hoverDate.value) : undefined) ??
    props.analysis.rows[props.analysis.rows.length - 1];
  if (!row) {
    return undefined;
  }
  const items: { key: string; label: string; value: string; color?: string }[] = [];
  const entry = row.entry;
  if (entry) {
    items.push(
      { key: 'average', label: i18n.t('market.average'), value: isk(entry.average) },
      { key: 'highest', label: i18n.t('market.highest'), value: isk(entry.highest) },
      { key: 'lowest', label: i18n.t('market.lowest'), value: isk(entry.lowest) },
      { key: 'volume', label: i18n.t('market.chart.metric.volume'), value: compact(entry.volume) },
      {
        key: 'turnover',
        label: i18n.t('market.chart.metric.turnover'),
        value: compact(entry.average * entry.volume),
      },
      { key: 'orders', label: i18n.t('market.chart.metric.orders'), value: int(entry.orderCount) },
    );
  }
  for (const key of props.analysis.lines) {
    const value = row.values[key];
    if (value !== undefined) {
      items.push({
        key,
        label: lineLabel(key),
        value: PERCENT_LINES.includes(key)
          ? percent(value)
          : key === 'volumeMa'
            ? compact(value)
            : isk(value),
        color: LINE_COLORS[key],
      });
    }
  }
  return { date: row.date, traded: Boolean(entry), items };
});

const timeToDate = (time: Time | undefined): string | undefined => {
  if (time === undefined) {
    return undefined;
  }
  if (typeof time === 'string') {
    return time;
  }
  if (typeof time === 'number') {
    return new Date(time * 1000).toISOString().slice(0, 10);
  }
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${time.year}-${pad(time.month)}-${pad(time.day)}`;
};

const destroy = () => {
  chart.value?.remove();
  chart.value = undefined;
};

const draw = () => {
  const element = container.value;
  if (!element) {
    return;
  }
  const { rows, lines, marks } = props.analysis;
  const settings = props.settings;
  const range = `${rows[0]?.date}|${rows[rows.length - 1]?.date}`;
  const keep =
    range === drawnRange ? chart.value?.timeScale().getVisibleLogicalRange() : undefined;
  drawnRange = range;
  destroy();
  hoverDate.value = undefined;

  const grid = cssVar('--line-soft', '#1a2934');
  const border = cssVar('--line', '#263743');
  const up = cssVar('--ok', '#69b38a');
  const down = cssVar('--danger', '#e86b63');

  const next = createChart(element, {
    autoSize: true,
    layout: {
      background: { type: ColorType.Solid, color: cssVar('--panel', '#0d151d') },
      textColor: cssVar('--muted', '#7e94a2'),
      // 署名链接放在图表下方（MarketAnalysis）和关于页
      attributionLogo: false,
      panes: { separatorColor: border },
    },
    grid: { vertLines: { color: grid }, horzLines: { color: grid } },
    rightPriceScale: { borderColor: border },
    timeScale: {
      borderColor: border,
      minBarSpacing: 0.5,
      fixLeftEdge: true,
      fixRightEdge: true,
      // 打开设置面板、进出全屏时保持看到的日期范围
      lockVisibleTimeRangeOnResize: true,
    },
    crosshair: { mode: CrosshairMode.Normal },
    // 竖向拖动留给页面滚动
    handleScroll: { vertTouchDrag: false },
    localization: { locale: lang.value, dateFormat: 'yyyy-MM-dd' },
  });
  chart.value = next;

  const priceFormat = { type: 'custom' as const, formatter: isk, minMove: 0.01 };
  const compactFormat = { type: 'custom' as const, formatter: compact, minMove: 1 };
  const percentFormat = { type: 'custom' as const, formatter: percent, minMove: 0.01 };
  const quiet = { priceLineVisible: false, lastValueVisible: false };

  const points = (pick: (row: AnalysisRow) => number | undefined) =>
    rows.map((row) => {
      const value = pick(row);
      return value === undefined ? { time: row.date } : { time: row.date, value };
    });
  /** 指标在无成交日直接连过去，价格本身才留白 */
  const linePoints = (key: LineKey) =>
    rows.flatMap((row) => {
      const value = row.values[key];
      return value === undefined ? [] : [{ time: row.date, value }];
    });

  /** 当天均价相对上一个成交日是否上涨 */
  const rising = new Map<string, boolean>();
  let previous: number | undefined;
  for (const row of rows) {
    if (row.entry) {
      rising.set(row.date, previous === undefined || row.entry.average >= previous);
      previous = row.entry.average;
    }
  }

  let priceSeries: ISeriesApi<SeriesType>;
  if (settings.priceStyle === 'range') {
    // ESI 没有开盘/收盘价：实体固定在均价上，影线是当日最低到最高
    const candles = next.addSeries(CandlestickSeries, { priceFormat, borderVisible: true });
    candles.setData(
      rows.map((row) => {
        if (!row.entry) {
          return { time: row.date };
        }
        const color = rising.get(row.date) ? up : down;
        const { average, highest, lowest } = row.entry;
        return {
          time: row.date,
          open: average,
          close: average,
          high: highest,
          low: lowest,
          color,
          borderColor: color,
          wickColor: color,
        };
      }),
    );
    priceSeries = candles;
  } else {
    if (settings.priceStyle === 'band') {
      for (const side of ['highest', 'lowest'] as const) {
        next
          .addSeries(LineSeries, {
            ...quiet,
            priceFormat,
            color: side === 'highest' ? up : down,
            lineWidth: 1,
          })
          .setData(points((row) => row.entry?.[side]));
      }
    }
    const main = next.addSeries(LineSeries, {
      priceFormat,
      color: LINE_COLORS.price,
      lineWidth: 2,
    });
    main.setData(points((row) => row.price));
    priceSeries = main;
  }

  for (const key of lines) {
    if (key === 'volumeMa' || PERCENT_LINES.includes(key)) {
      continue;
    }
    next
      .addSeries(LineSeries, {
        ...quiet,
        priceFormat,
        color: LINE_COLORS[key],
        lineWidth: 1,
        lineStyle: key.startsWith('channel') ? 2 : 0,
      })
      .setData(linePoints(key));
  }

  if (marks.length > 0) {
    createSeriesMarkers(
      priceSeries,
      marks.map((mark) => ({
        time: mark.date,
        position: mark.direction === 'up' ? ('belowBar' as const) : ('aboveBar' as const),
        shape: mark.direction === 'up' ? ('arrowUp' as const) : ('arrowDown' as const),
        color: mark.direction === 'up' ? up : down,
        text: `${mark.ratio.toFixed(1)}×`,
      })),
    );
  }

  let pane = 0;
  if (settings.volume.enabled) {
    pane++;
    next
      .addSeries(HistogramSeries, { ...quiet, priceFormat: compactFormat }, pane)
      .setData(
        rows.map((row) =>
          row.metric === undefined
            ? { time: row.date }
            : {
                time: row.date,
                value: row.metric,
                color: rising.get(row.date) ? `${up}99` : `${down}99`,
              },
        ),
      );
    if (lines.includes('volumeMa')) {
      next
        .addSeries(
          LineSeries,
          { ...quiet, priceFormat: compactFormat, color: LINE_COLORS.volumeMa, lineWidth: 1 },
          pane,
        )
        .setData(linePoints('volumeMa'));
    }
  }
  for (const key of PERCENT_LINES) {
    if (lines.includes(key)) {
      pane++;
      next
        .addSeries(
          LineSeries,
          {
            ...quiet,
            lastValueVisible: true,
            priceFormat: percentFormat,
            color: LINE_COLORS[key],
            lineWidth: 1,
            title: lineLabel(key),
          },
          pane,
        )
        .setData(linePoints(key));
    }
  }

  next.panes().forEach((item, index) => item.setStretchFactor(index === 0 ? 3.5 : 1));
  next.priceScale('right', 0).applyOptions({
    mode: settings.logScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
  });

  next.subscribeCrosshairMove((param) => {
    hoverDate.value = timeToDate(param.time);
  });

  if (keep) {
    next.timeScale().setVisibleLogicalRange(keep);
  } else {
    next.timeScale().fitContent();
  }
  next.timeScale().subscribeVisibleLogicalRangeChange(updateReleaseX);
  next.timeScale().subscribeSizeChange(updateReleaseX);
  updateReleaseX();
};

onMounted(draw);
watch(() => [props.analysis, props.settings.priceStyle, props.settings.logScale, lang.value], draw);
watch(() => props.settings.releases, updateReleaseX, { deep: true });
onBeforeUnmount(destroy);

defineExpose({
  fit: () => chart.value?.timeScale().fitContent(),
  screenshot: (): HTMLCanvasElement | undefined => chart.value?.takeScreenshot(),
});
</script>

<style scoped>
.history-chart {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  min-width: 0;
  flex: 1;
}

.history-readout {
  display: flex;
  flex-wrap: wrap;
  align-content: flex-start;
  gap: var(--s2) var(--s6);
  min-height: 3.2em;
  font-size: var(--t-sm);
}

.history-readout-date {
  color: var(--text);
  font-weight: 600;
}

.history-readout-item {
  display: inline-flex;
  align-items: baseline;
  gap: var(--s2);
  color: var(--text);
}

.history-readout-item i {
  width: 8px;
  height: 2px;
  align-self: center;
}

.history-readout-label {
  color: var(--muted);
}

.history-stage {
  position: relative;
  min-width: 0;
  flex: 1 0 auto;
}

/* 竖线只盖在图的绘图区高度内；整层不挡鼠标，只有线上的细按钮可点 */
.history-releases {
  position: absolute;
  inset: 0 var(--price-axis, 64px) 26px 0;
  z-index: 3;
  pointer-events: none;
}

.history-release {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 11px;
  margin-left: -5px;
  padding: 0;
  border: 0;
  background: none;
  cursor: help;
  pointer-events: auto;
}

.history-release::before {
  content: '';
  position: absolute;
  left: 5px;
  top: 0;
  bottom: 0;
  border-left: 1px dashed var(--accent);
  opacity: 0.55;
}

.history-release.is-patch::before {
  border-left-style: dotted;
  border-left-color: var(--muted);
}

.history-release.is-active::before {
  opacity: 1;
}

.history-release-tag {
  display: none;
  position: absolute;
  top: 2px;
  left: 50%;
  transform: translateX(-50%);
  padding: 1px 6px;
  border: 1px solid var(--accent-dim);
  background: var(--panel);
  color: var(--text);
  font-size: var(--t-xs);
  white-space: nowrap;
}

.history-release.is-active .history-release-tag {
  display: block;
  z-index: 2;
}

.history-canvas {
  height: calc(340px + var(--panes) * 96px);
  min-width: 0;
  flex: 1 0 auto;
}

@media (max-width: 600px) {
  .history-canvas {
    height: calc(250px + var(--panes) * 72px);
  }
}
</style>
