<script setup lang="ts">
import { computed } from 'vue';
import type { Timeline } from '@/tools/br/timeline';

/** 各拨按时间段的损失 ISK：每个时间段一根堆叠柱，颜色对应拨 */
const props = defineProps<{
  timeline: Timeline;
  /** 画哪些拨，顺序即堆叠顺序 */
  sideIds: string[];
  labels: Record<string, string>;
}>();

const SIDE_COLORS = ['#5aa9e6', '#e66a5a', '#e6c35a', '#7bc67b', '#b58ae0'];
const OTHER_COLOR = '#8a98a5';
const colorOf = (id: string, index: number) =>
  id === 'other' ? OTHER_COLOR : SIDE_COLORS[index % SIDE_COLORS.length]!;

const WIDTH = 600;
const HEIGHT = 110;

const bars = computed(() => {
  const { buckets } = props.timeline;
  const max = Math.max(
    1,
    ...buckets.map((bucket) =>
      [...bucket.bySide.values()].reduce((sum, entry) => sum + entry.iskLost, 0),
    ),
  );
  const width = WIDTH / Math.max(1, buckets.length);
  return buckets.flatMap((bucket, index) => {
    let y = HEIGHT;
    return props.sideIds.flatMap((id, sideIndex) => {
      const value = bucket.bySide.get(id)?.iskLost ?? 0;
      if (value <= 0) return [];
      const height = Math.max(1.5, (value / max) * (HEIGHT - 4));
      y -= height;
      return [
        {
          key: `${index}-${id}`,
          x: index * width,
          y,
          width: Math.max(0.5, width - 1),
          height,
          fill: colorOf(id, sideIndex),
        },
      ];
    });
  });
});
</script>

<template>
  <div class="tl">
    <svg :viewBox="`0 0 ${WIDTH} ${HEIGHT}`" preserveAspectRatio="none" role="img">
      <rect
        v-for="bar in bars"
        :key="bar.key"
        :x="bar.x"
        :y="bar.y"
        :width="bar.width"
        :height="bar.height"
        :fill="bar.fill"
      />
    </svg>
    <ul class="tl-legend">
      <li v-for="(id, index) in sideIds" :key="id">
        <span class="tl-dot" :style="{ background: colorOf(id, index) }" />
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
</style>
