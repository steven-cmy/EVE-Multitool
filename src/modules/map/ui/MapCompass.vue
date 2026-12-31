<template>
  <button
    type="button"
    class="compass"
    :title="$t('map.where.north')"
    :aria-label="$t('map.where.north')"
    data-test="map-compass"
    @click="press"
    @keydown.shift.enter.prevent="emit('top')"
  >
    <svg viewBox="0 0 44 44" width="44" height="44" aria-hidden="true">
      <circle cx="22" cy="22" r="16" />
      <g :transform="`rotate(${turn} 22 22)`">
        <path
          v-for="angle in [90, 180, 270]"
          :key="angle"
          d="M22 2v4"
          :transform="`rotate(${angle} 22 22)`"
        />
        <image :href="gameIconUrl('north')" x="17" y="0" width="10" height="10" />
      </g>
    </svg>
  </button>
</template>

<script setup lang="ts">
import { gameIconUrl } from './gameIcons';

/** 罗盘：箭头指北，单击转回北朝上，双击转到正上方俯视。星图和星系内地图共用 */
defineProps<{
  /** 视角转了多少度；北朝上时为 0 */
  turn: number;
}>();
const emit = defineEmits<{ north: []; top: [] }>();

/** 两下隔这么久以内算双击，和地图上一样 */
const DOUBLE_MS = 350;
let last = -Infinity;
/** 第一下马上转正，不等有没有第二下；第二下从转到一半的角度接着走 */
const press = () => {
  const now = performance.now();
  const twice = now - last < DOUBLE_MS;
  last = twice ? -Infinity : now;
  if (twice) emit('top');
  else emit('north');
};
</script>

<style scoped>
.compass {
  padding: 0;
  line-height: 0;
  background: none;
  border: 0;
  border-radius: 50%;
  cursor: pointer;
}
circle {
  fill: rgb(11 15 22 / 0.5);
  stroke: #4a5568;
  stroke-width: 2;
}
path {
  stroke: #c4553d;
  stroke-width: 2;
}
.compass:hover circle {
  stroke: #aeb7c6;
}
.compass:focus-visible {
  outline: 2px solid var(--accent);
}
</style>
