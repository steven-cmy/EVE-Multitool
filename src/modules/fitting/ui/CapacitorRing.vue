<template>
  <!-- 电容环：3 圈、每圈 10 格。亮格是稳定时剩下的电量，熄灭的从正上方起顺时针 -->
  <svg class="cap-ring" viewBox="-20 -20 40 40" aria-hidden="true">
    <template v-for="(ring, r) in RINGS" :key="r">
      <g
        v-for="(column, i) in columns"
        :key="i"
        :class="{ 'is-lit': column }"
        :transform="`rotate(${i * (360 / COLUMNS)})`"
      >
        <rect v-bind="cell(ring)" :class="column ? 'cap-on' : 'cap-off'" />
      </g>
    </template>
  </svg>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ level: number }>();

const COLUMNS = 10;
/** 半径、格子宽、格子高，按游戏截图量的 */
const RINGS = [
  { r: 6.4, w: 3.2, h: 1.9 },
  { r: 11.4, w: 5.4, h: 2 },
  { r: 16.4, w: 7.2, h: 2.1 },
];

const columns = computed(() => {
  const dark = COLUMNS - Math.round(Math.min(1, Math.max(0, props.level)) * COLUMNS);
  return Array.from({ length: COLUMNS }, (_, i) => i >= dark);
});

const cell = ({ r, w, h }: (typeof RINGS)[number]) => ({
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
  width: 40px;
  height: 40px;
}

.cap-on {
  fill: #93412a;
}

.cap-off {
  fill: #fff;
  opacity: 0.16;
}
</style>
