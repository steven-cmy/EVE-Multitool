<template>
  <figure ref="root" class="damage-chart">
    <svg
      :width="width"
      :height="HEIGHT"
      role="img"
      :aria-label="label"
      @pointermove="onMove"
      @pointerdown="onMove"
      @pointerleave="at = undefined"
    >
      <g v-for="tick in yTicks" :key="`y${tick}`">
        <line :x1="LEFT" :x2="width - RIGHT" :y1="y(tick)" :y2="y(tick)" class="chart-grid" />
        <text :x="LEFT - 6" :y="y(tick) + 4" text-anchor="end" class="chart-label">
          {{ formatY(tick) }}
        </text>
      </g>
      <text
        v-for="tick in xTicks"
        :key="`x${tick}`"
        :x="x(tick)"
        :y="HEIGHT - 6"
        text-anchor="middle"
        class="chart-label"
      >
        {{ formatX(tick) }}
      </text>
      <path
        v-for="line in lines"
        :key="line.key"
        :d="path(line.points)"
        class="chart-line"
        :style="{ stroke: line.color }"
      />
      <template v-if="at !== undefined">
        <line :x1="x(at)" :x2="x(at)" :y1="TOP" :y2="BOTTOM" class="chart-cursor" />
        <circle
          v-for="line in lines"
          :key="line.key"
          :cx="x(at)"
          :cy="y(curveValue(line.points, at, stepped))"
          r="4"
          class="chart-dot"
          :style="{ fill: line.color }"
        />
      </template>
    </svg>
    <div class="chart-axis">{{ xTitle }}</div>
    <ul class="chart-legend">
      <li class="chart-at num">
        <template v-if="at !== undefined">{{ formatX(at) }} {{ xUnit }}</template>
      </li>
      <li v-for="line in lines" :key="line.key">
        <span class="chart-swatch" :style="{ background: line.color }" />
        <span class="chart-name" v-tip="line.name">{{ line.name }}</span>
        <b class="num">{{
          formatY(at === undefined ? peak(line.points) : curveValue(line.points, at, stepped))
        }}</b>
        <span v-if="at === undefined" class="chart-peak">{{ peakLabel }}</span>
      </li>
    </ul>
  </figure>
</template>

<script setup lang="ts">
import { vTip } from '@/shared/ui/tip';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { curveValue, type GraphPoint } from '@/modules/fitting/domain/damageGraph';

export interface DamageLine {
  key: string;
  name: string;
  color: string;
  points: GraphPoint[];
}

const props = defineProps<{
  lines: DamageLine[];
  /** 坐标轴的种类；变了就重新定纵轴范围 */
  scaleKey: string;
  /** 横轴到多少 */
  range: number;
  /** 时间轴是阶梯线 */
  stepped: boolean;
  xTitle: string;
  xUnit: string;
  formatX: (value: number) => string;
  formatY: (value: number) => string;
  peakLabel: string;
  label: string;
}>();

const HEIGHT = 320;
const TOP = 10;
const BOTTOM = HEIGHT - 24;
const LEFT = 58;
const RIGHT = 14;

const root = ref<HTMLElement>();
const width = ref(720);
/** 指针所在的横轴值 */
const at = ref<number>();

const peak = (points: GraphPoint[]): number =>
  points.reduce((highest, point) => Math.max(highest, point.y), 0);

/** 1、2、5 × 10 的整数次方里不小于 `value` 的最小一个 */
const niceStep = (value: number): number => {
  const base = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 5].find((step) => step * base >= value * (1 - 1e-9)) ?? 10) * base;
};
const ticks = (max: number, count: number): number[] => {
  const step = niceStep(max / count);
  return Array.from({ length: Math.floor(max / step + 1e-9) + 1 }, (_, index) => index * step);
};

/**
 * 纵轴顶端。每次都按最高点缩放的话，改抗性这类整体升降只会让刻度变、线看起来不动；
 * 所以先保持不动，放不下或者矮得看不清了才重新定。
 */
const highest = computed(() => Math.max(0, ...props.lines.map((line) => peak(line.points))));
const top = ref(1);
watch(
  [highest, () => props.scaleKey],
  ([value, key], [, previous]) => {
    if (key !== previous || value > top.value || value < top.value * 0.35) {
      top.value = (value || 1) * 1.08;
    }
  },
  { immediate: true, flush: 'sync' },
);
const yTicks = computed(() => ticks(top.value, 5));
const xTicks = computed(() => ticks(props.range, width.value < 480 ? 4 : 8));

const x = (value: number): number => LEFT + (value / props.range) * (width.value - LEFT - RIGHT);
const y = (value: number): number => BOTTOM - (value / top.value) * (BOTTOM - TOP);

const path = (points: GraphPoint[]): string =>
  points
    .map((point, index) => {
      const spot = `${x(point.x).toFixed(1)} ${y(point.y).toFixed(1)}`;
      return `${index === 0 ? 'M' : 'L'} ${spot}`;
    })
    .join(' ');

const onMove = (event: PointerEvent) => {
  const box = (event.currentTarget as SVGElement).getBoundingClientRect();
  const ratio = (event.clientX - box.left - LEFT) / (width.value - LEFT - RIGHT);
  at.value = Math.min(1, Math.max(0, ratio)) * props.range;
};
watch(
  () => props.range,
  () => {
    at.value = undefined;
  },
);

let observer: ResizeObserver | undefined;
onMounted(() => {
  if (typeof ResizeObserver === 'undefined' || !root.value) {
    return;
  }
  observer = new ResizeObserver(([entry]) => {
    if (entry && entry.contentRect.width > 0) {
      width.value = Math.floor(entry.contentRect.width);
    }
  });
  observer.observe(root.value);
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<style scoped>
.damage-chart {
  min-width: 0;
  margin: 0;
  overflow: hidden;
}

svg {
  display: block;
  touch-action: pan-y;
}

.chart-grid {
  stroke: var(--line-soft);
}

.chart-cursor {
  stroke: var(--text-soft);
  stroke-dasharray: 3 3;
}

.chart-label {
  fill: var(--muted);
  font-size: var(--t-xs);
}

.chart-line {
  fill: none;
  stroke-width: 2;
  stroke-linejoin: round;
}

.chart-dot {
  stroke: var(--panel);
  stroke-width: 2;
}

.chart-axis {
  color: var(--muted);
  font-size: var(--t-sm);
  text-align: center;
}

.chart-legend {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2) var(--s4);
  min-height: 1.8em;
  margin: var(--s3) 0 0;
  padding: 0;
  color: var(--text-soft);
  font-size: var(--t-sm);
  list-style: none;
}

.chart-legend li {
  display: flex;
  align-items: center;
  gap: var(--s2);
  min-width: 0;
}

.chart-legend .chart-at {
  min-width: 6em;
  color: var(--text);
}

.chart-swatch {
  flex: none;
  width: 12px;
  height: 3px;
}

.chart-name {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chart-legend b {
  color: var(--text);
  font-weight: 600;
}

.chart-peak {
  color: var(--muted);
}
</style>
