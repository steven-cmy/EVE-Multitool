<script setup lang="ts">
import { computed } from 'vue';
import { sideColor } from '@/modules/battle-report/domain/colors';
import type { Timeline, TimelineKill } from '@/modules/battle-report/domain/timeline';
import { clockUtc, useHoverFraction } from '@/modules/battle-report/ui/useHover';
import EveImage from '@/modules/battle-report/ui/EveImage.vue';

/** 各拨按时间段的损失（ISK 或点数）：每拨一条折线，颜色对应拨 */
const props = defineProps<{
  timeline: Timeline;
  /** 画哪些拨，顺序即堆叠顺序 */
  sideIds: string[];
  labels: Record<string, string>;
  kills?: TimelineKill[];
  metric?: 'isk' | 'points';
  /** 把悬停的数值写成人话 */
  format?: (value: number) => string;
}>();

const WIDTH = 600;
const HEIGHT = 110;

const valueOf = (entry: { iskLost: number; pointsLost: number } | undefined): number =>
  (props.metric === 'points' ? entry?.pointsLost : entry?.iskLost) ?? 0;

const { fraction, onMove, onLeave } = useHoverFraction();
/** 悬停位置所在时间段，以及各方在该段的数值 */
const hover = computed(() => {
  const { buckets, startMs, bucketMs } = props.timeline;
  if (fraction.value === null || buckets.length === 0) return null;
  const index = Math.min(buckets.length - 1, Math.floor(fraction.value * buckets.length));
  const bucket = buckets[index]!;
  const text = props.format ?? ((value: number) => String(Math.round(value)));
  return {
    at: (index + 0.5) / buckets.length,
    time: `${clockUtc(startMs + index * bucketMs)} – ${clockUtc(startMs + (index + 1) * bucketMs)}`,
    rows: props.sideIds.map((id, sideIndex) => ({
      id,
      color: sideColor(id, sideIndex),
      text: text(valueOf(bucket.bySide.get(id))),
    })),
  };
});

const lines = computed(() => {
  const { buckets } = props.timeline;
  const max = Math.max(
    1,
    ...buckets.flatMap((bucket) => props.sideIds.map((id) => valueOf(bucket.bySide.get(id)))),
  );
  const step = WIDTH / Math.max(1, buckets.length);
  return props.sideIds.map((id, sideIndex) => ({
    id,
    stroke: sideColor(id, sideIndex),
    points: buckets
      .map((bucket, index) => {
        const x = (index + 0.5) * step;
        const y = HEIGHT - 2 - (valueOf(bucket.bySide.get(id)) / max) * (HEIGHT - 8);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' '),
  }));
});

/** 击杀图标按时间排在柱图下面；挤在一起的错开到下面几行 */
const ICON_ROWS = 4;
const MIN_GAP = 0.04;
const markers = computed(() => {
  const { startMs, bucketMs, buckets } = props.timeline;
  const total = Math.max(1, buckets.length * bucketMs);
  const lastInRow: number[] = [];
  return [...(props.kills ?? [])]
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time) || a.id - b.id)
    .map((kill) => {
      const at = Math.min(1, Math.max(0, (Date.parse(kill.time) - startMs) / total));
      let row = lastInRow.findIndex((last) => at - last >= MIN_GAP);
      if (row < 0)
        row =
          lastInRow.length < ICON_ROWS
            ? lastInRow.length
            : lastInRow.indexOf(Math.min(...lastInRow));
      lastInRow[row] = at;
      return { kill, left: at * 100, row };
    });
});
const markerRows = computed(() =>
  Math.min(ICON_ROWS, Math.max(1, ...markers.value.map((m) => m.row + 1))),
);
</script>

<template>
  <div class="tl">
    <div class="hover-wrap" @mousemove="onMove" @mouseleave="onLeave">
      <svg :viewBox="`0 0 ${WIDTH} ${HEIGHT}`" preserveAspectRatio="none" role="img">
        <polyline
          v-for="line in lines"
          :key="line.id"
          :points="line.points"
          :stroke="line.stroke"
          fill="none"
          stroke-width="2"
          stroke-linejoin="round"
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
    <div v-if="markers.length" class="tl-kills" :style="{ height: `${markerRows * 26 + 4}px` }">
      <a
        v-for="marker in markers"
        :key="marker.kill.id"
        class="tl-kill"
        :href="marker.kill.url"
        target="_blank"
        rel="noopener noreferrer"
        :title="marker.kill.title"
        :style="{
          left: `${marker.left}%`,
          top: `${marker.row * 26 + 2}px`,
          borderColor: marker.kill.color,
        }"
      >
        <EveImage category="types" :id="marker.kill.shipTypeID" :size="20" />
      </a>
    </div>
    <ul class="tl-legend">
      <li v-for="(id, index) in sideIds" :key="id">
        <span class="tl-dot" :style="{ background: sideColor(id, index) }" />
        {{ labels[id] ?? id }}
      </li>
    </ul>
  </div>
</template>

<style scoped>
.tl svg {
  width: 100%;
  height: 110px;
  background: var(--panel-2);
  border: 1px solid var(--line);
  border-radius: var(--radius);
}
.tl-kills {
  position: relative;
  margin-top: var(--s2);
}
.tl-kill {
  position: absolute;
  display: block;
  width: 22px;
  height: 22px;
  margin-left: -11px;
  border: 2px solid;
  border-radius: 4px;
  overflow: hidden;
  line-height: 0;
}
.tl-legend {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s4);
  list-style: none;
  margin: var(--s3) 0 0;
  padding: 0;
  font-size: var(--t-sm);
}
.tl-dot {
  display: inline-block;
  width: 10px;
  height: 10px;
  margin-right: var(--s2);
  border-radius: 2px;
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
