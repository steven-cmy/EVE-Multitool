<template>
  <!-- 电容环：3 圈，列数随电容容量。亮格是稳定时剩下的电量 -->
  <svg class="cap-ring" viewBox="-20 -20 40 40" aria-hidden="true" :style="{ '--cap-on': color }">
    <g v-for="(column, i) in columns" :key="i" :transform="`rotate(${i * (360 / columns.length)})`">
      <rect
        v-for="(cell, r) in column"
        :key="r"
        v-bind="rect(RINGS[r]!)"
        :class="cell ? 'cap-on' : 'cap-off'"
      />
    </g>
  </svg>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ level: number; capacity: number }>();

/**
 * 规则按游戏装配窗口的截图推出（218、281、312、443、689、4518 GJ）：每列 3 格，
 * 列数 = 容量 / 50 向下取整，最多 10 列；低于 50 GJ 没有样本，按 1 列画
 */
const GJ_PER_COLUMN = 50;
const MAX_COLUMNS = 10;
/** 从内到外的三圈：半径、格子宽、格子高 */
const RINGS = [
  { r: 6.6, w: 3, h: 1.6 },
  { r: 11.6, w: 4.6, h: 1.6 },
  { r: 16.6, w: 6.5, h: 1.7 },
];
/** 满电时点亮格的颜色；电量越低越暗 */
const FULL = [243, 99, 61];

const level = computed(() => Math.min(1, Math.max(0, props.level)));

/** 每列自内向外三格是否点亮；熄灭从正上方那列起顺时针，列内从外圈往里 */
const columns = computed(() => {
  const count = Math.min(
    MAX_COLUMNS,
    Math.max(1, Math.floor(props.capacity / GJ_PER_COLUMN + 1e-9)),
  );
  const total = count * RINGS.length;
  const dark = total - Math.round(level.value * total);
  return Array.from({ length: count }, (_, i) =>
    RINGS.map((_, r) => i * RINGS.length + (RINGS.length - 1 - r) >= dark),
  );
});

const color = computed(() => {
  const shade = 0.35 + 0.65 * level.value;
  return `rgb(${FULL.map((value) => Math.round(value * shade)).join(', ')})`;
});

const rect = ({ r, w, h }: (typeof RINGS)[number]) => ({
  x: -w / 2,
  y: -r - h / 2,
  width: w,
  height: h,
  rx: 0.6,
});
</script>

<style scoped>
.cap-ring {
  flex: none;
  width: 36px;
  height: 36px;
}

.cap-on {
  fill: var(--cap-on);
}

.cap-off {
  fill: #fff;
  opacity: 0.16;
}
</style>
