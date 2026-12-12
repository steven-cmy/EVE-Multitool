<script setup lang="ts">
import { computed } from 'vue';
import { sideColor } from '@/modules/battle-report/domain/colors';
import type { CurvePoints } from '@/modules/battle-report/domain/curves';
import { clockUtc, useHoverFraction } from '@/modules/battle-report/ui/useHover';

/** 各方随时间累计的曲线（总伤害或损失 ISK）：阶梯线，颜色对应拨，右上角标最大值 */
const props = defineProps<{
  /** 拨 ID → 曲线点 */
  series: Map<string, CurvePoints>;
  sideIds: string[];
  labels: Record<string, string>;
  startMs: number;
  endMs: number;
  /** 把数值写成人话（ISK、伤害） */
  format: (value: number) => string;
  title: string;
}>();

const WIDTH = 600;
const HEIGHT = 140;

const max = computed(() =>
  Math.max(1, ...[...props.series.values()].flatMap((points) => points.map((p) => p.value))),
);
const endValue = (id: string): number => {
  const points = props.series.get(id);
  return points?.length ? points[points.length - 1]!.value : 0;
};
const span = computed(() => Math.max(1, props.endMs - props.startMs));

const { fraction, onMove, onLeave } = useHoverFraction();
/** 悬停位置的时间，以及各方在那一刻的累计值（阶梯线：取不晚于该时刻的最后一个点） */
const hover = computed(() => {
  if (fraction.value === null) return null;
  const at = props.startMs + fraction.value * span.value;
  const rows = props.sideIds.flatMap((id, index) => {
    const points = props.series.get(id);
    if (!points?.length) return [];
    let value = 0;
    for (const point of points) {
      if (point.at <= at) value = point.value;
      else break;
    }
    return [{ id, color: sideColor(id, index), text: props.format(value) }];
  });
  return { at: fraction.value, time: clockUtc(at), rows };
});

const lines = computed(() =>
  props.sideIds.flatMap((id, index) => {
    const points = props.series.get(id);
    if (!points?.length) return [];
    // 阶梯：先水平走到下一个时刻，再竖直跳到新值
    const coords: string[] = [];
    let previous = 0;
    for (const point of points) {
      const x = ((point.at - props.startMs) / span.value) * WIDTH;
      const y = HEIGHT - 2 - (point.value / max.value) * (HEIGHT - 8);
      const before = HEIGHT - 2 - (previous / max.value) * (HEIGHT - 8);
      coords.push(`${x.toFixed(1)},${before.toFixed(1)}`, `${x.toFixed(1)},${y.toFixed(1)}`);
      previous = point.value;
    }
    return [{ id, color: sideColor(id, index), points: coords.join(' ') }];
  }),
);
</script>

<template>
  <figure class="curves">
    <figcaption>
      {{ title }}
      <span class="curves-max">{{ format(max) }}</span>
    </figcaption>
    <div class="hover-wrap" @mousemove="onMove" @mouseleave="onLeave">
      <svg
        :viewBox="`0 0 ${WIDTH} ${HEIGHT}`"
        preserveAspectRatio="none"
        role="img"
        :aria-label="title"
      >
        <polyline
          v-for="line in lines"
          :key="line.id"
          :points="line.points"
          fill="none"
          :stroke="line.color"
          stroke-width="2"
          vector-effect="non-scaling-stroke"
        />
      </svg>
      <div v-if="hover" class="hover-line" :style="{ left: `${hover.at * 100}%` }" />
      <div
        v-if="hover"
        class="hover-tip"
        :class="{ flip: hover.at > 0.6 }"
        :style="{ left: `${hover.at * 100}%` }"
      >
        <div class="hover-time">{{ hover.time }}</div>
        <div v-for="row in hover.rows" :key="row.id">
          <span class="hover-dot" :style="{ background: row.color }" />
          {{ labels[row.id] ?? row.id }} <b>{{ row.text }}</b>
        </div>
      </div>
    </div>
    <ul class="curves-legend">
      <li v-for="(id, index) in sideIds" :key="id">
        <span class="curves-dot" :style="{ background: sideColor(id, index) }" />
        {{ labels[id] ?? id }}
        <span class="curves-end">
          {{ format(endValue(id)) }}
        </span>
      </li>
    </ul>
  </figure>
</template>

<style scoped>
.curves {
  margin: 0 0 var(--s4);
}
.curves figcaption {
  display: flex;
  justify-content: space-between;
  margin-bottom: var(--s2);
  font-size: var(--t-sm);
  color: var(--muted);
}
.curves svg {
  width: 100%;
  height: 140px;
  background: var(--panel-2);
  border: 1px solid var(--line);
  border-radius: var(--radius);
}
.curves-legend {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s4);
  list-style: none;
  margin: var(--s3) 0 0;
  padding: 0;
  font-size: var(--t-sm);
}
.curves-dot {
  display: inline-block;
  width: 10px;
  height: 10px;
  margin-right: var(--s2);
  border-radius: 2px;
}
.curves-end {
  margin-left: var(--s2);
  color: var(--muted);
}
.hover-wrap {
  position: relative;
}
.hover-line {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--muted);
  pointer-events: none;
}
.hover-tip {
  position: absolute;
  top: 4px;
  z-index: 2;
  margin-left: 8px;
  padding: var(--s2) var(--s3);
  font-size: var(--t-sm);
  white-space: nowrap;
  pointer-events: none;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: var(--radius);
}
.hover-tip.flip {
  transform: translateX(calc(-100% - 16px));
}
.hover-time {
  color: var(--muted);
}
.hover-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: var(--s2);
  border-radius: 2px;
}
</style>
