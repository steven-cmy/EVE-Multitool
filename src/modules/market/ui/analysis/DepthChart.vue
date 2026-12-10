<template>
  <figure ref="root" class="depth-chart">
    <figcaption class="depth-readout num">
      <template v-if="hover">
        <span :class="hover.side === 'buy' ? 'depth-buy' : 'depth-sell'">
          {{ i18n.t(`market.${hover.side}`) }}
        </span>
        <span>{{ i18n.t('market.chart.price') }} {{ isk(hover.level.price) }}</span>
        <span>{{ i18n.t('market.chart.cumulative') }} {{ int(hover.level.cumulative) }}</span>
        <span>{{ i18n.t('market.chart.metric.turnover') }} {{ compact(hover.level.total) }}</span>
      </template>
    </figcaption>
    <svg
      :width="width"
      :height="HEIGHT"
      role="img"
      :aria-label="i18n.t('market.chart.depth')"
      @pointermove="onMove"
      @pointerdown="onMove"
      @pointerleave="hover = undefined"
    >
      <g v-for="tick in yTicks" :key="tick.value">
        <line :x1="0" :x2="width" :y1="tick.y" :y2="tick.y" class="depth-grid" />
        <text :x="4" :y="tick.y - 4" class="depth-label">{{ compact(tick.value) }}</text>
      </g>
      <path v-if="paths.buy" :d="paths.buy.area" class="depth-area depth-buy" />
      <path v-if="paths.sell" :d="paths.sell.area" class="depth-area depth-sell" />
      <line
        v-if="hover"
        :x1="x(hover.level.price)"
        :x2="x(hover.level.price)"
        y1="0"
        :y2="PLOT"
        class="depth-cursor"
      />
      <text
        v-for="tick in xTicks"
        :key="tick.anchor"
        :x="tick.x"
        :y="HEIGHT - 5"
        :text-anchor="tick.anchor"
        class="depth-label"
      >
        {{ isk(tick.value) }}
      </text>
    </svg>
  </figure>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { DepthLevel } from '@/modules/market/domain/depth';
import { useMarketFormat } from './format';

const props = defineProps<{ buy: DepthLevel[]; sell: DepthLevel[]; logScale: boolean }>();

const HEIGHT = 300;
const PLOT = HEIGHT - 22;

const i18n = useI18n();
const { isk, int, compact } = useMarketFormat();

const root = ref<HTMLElement>();
const width = ref(600);
const hover = ref<{ side: 'buy' | 'sell'; level: DepthLevel }>();

const domain = computed(() => {
  const prices = [...props.buy, ...props.sell].map((level) => level.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  // 只有一个价位时留一点宽度
  const pad = (max - min) * 0.02 || max * 0.01 || 1;
  return { min: min - pad, max: max + pad };
});

const top = computed(() =>
  Math.max(1, ...[...props.buy, ...props.sell].map((level) => level.cumulative)),
);

const x = (price: number): number =>
  ((price - domain.value.min) / (domain.value.max - domain.value.min)) * width.value;

const y = (volume: number): number => {
  const ratio = props.logScale
    ? Math.log10(volume + 1) / Math.log10(top.value + 1)
    : volume / top.value;
  return PLOT - ratio * (PLOT - 16);
};

/** 阶梯面积：从最优价向外延伸到图边 */
const stepArea = (levels: DepthLevel[], edge: number) => {
  const first = levels[0];
  if (!first) {
    return undefined;
  }
  let path = `M ${x(first.price)} ${PLOT}`;
  for (const [index, level] of levels.entries()) {
    const next = levels[index + 1];
    path += ` L ${x(level.price)} ${y(level.cumulative)}`;
    path += ` L ${next ? x(next.price) : edge} ${y(level.cumulative)}`;
  }
  return { area: `${path} L ${edge} ${PLOT} Z` };
};

const paths = computed(() => ({
  buy: stepArea(props.buy, x(domain.value.min)),
  sell: stepArea(props.sell, x(domain.value.max)),
}));

const yTicks = computed(() => {
  const values = props.logScale
    ? [top.value, Math.round(Math.sqrt(top.value))]
    : [top.value, Math.round(top.value / 2)];
  return [...new Set(values)].map((value) => ({ value, y: y(value) }));
});

const xTicks = computed(() => {
  const { min, max } = domain.value;
  return [
    { value: min, x: 4, anchor: 'start' },
    { value: (min + max) / 2, x: width.value / 2, anchor: 'middle' },
    { value: max, x: width.value - 4, anchor: 'end' },
  ];
});

const onMove = (event: PointerEvent) => {
  const box = (event.currentTarget as SVGElement).getBoundingClientRect();
  const at = event.clientX - box.left;
  let best: typeof hover.value;
  let distance = Number.POSITIVE_INFINITY;
  for (const side of ['buy', 'sell'] as const) {
    for (const level of props[side]) {
      const gap = Math.abs(x(level.price) - at);
      if (gap < distance) {
        distance = gap;
        best = { side, level };
      }
    }
  }
  hover.value = best;
};

watch(
  () => [props.buy, props.sell],
  () => {
    hover.value = undefined;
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
.depth-chart {
  margin: 0;
  min-width: 0;
  overflow: hidden;
}

.depth-readout {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2) var(--s6);
  min-height: 1.8em;
  font-size: var(--t-sm);
  color: var(--text);
}

svg {
  display: block;
  touch-action: pan-y;
}

.depth-grid {
  stroke: var(--line-soft);
}

.depth-cursor {
  stroke: var(--text-soft);
  stroke-dasharray: 3 3;
}

.depth-label {
  fill: var(--muted);
  font-size: var(--t-sm);
}

.depth-area {
  fill-opacity: 0.22;
  stroke-width: 1.5;
}

.depth-buy {
  fill: var(--ok);
  stroke: var(--ok);
  color: var(--ok);
}

.depth-sell {
  fill: var(--danger);
  stroke: var(--danger);
  color: var(--danger);
}
</style>
