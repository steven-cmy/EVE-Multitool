<template>
  <div
    class="hole-diagram"
    :style="{ '--halo': HALO_COLORS[size] }"
    @click="point($event, true)"
    @pointermove="point"
  >
    <div class="hole-halo" />
    <div class="hole-core" :style="{ width: `${SHAPE.core * 200}%` }">
      <ViewPicture :pixels="pixels" :label="label" />
    </div>
    <ZoneMarks :shape="SHAPE" :zone="zone" @pick="emit('pick', $event)" />
  </div>
</template>

<script setup lang="ts">
import { HALO_COLORS, zoneAt, type HaloSize, type Zone } from '../domain/views';
import ViewPicture from './ViewPicture.vue';
import ZoneMarks from './ZoneMarks.vue';

/** 分区示意：核心区是客户端的成品图，光晕只示意颜色 */
defineProps<{
  pixels?: Uint8ClampedArray<ArrayBuffer>;
  label: string;
  size: HaloSize;
  zone: Zone;
}>();
const emit = defineEmits<{ pick: [zone: Zone] }>();

/** 比例是示意，核心区画得比游戏里大 */
const SHAPE = { x: 0, y: 0, core: 0.29, halo: 0.46 };

const point = (event: PointerEvent | MouseEvent, click = false) => {
  // 触屏滑动页面时不切换，点了才换
  if (!click && (event as PointerEvent).pointerType !== 'mouse') return;
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  const zone = zoneAt(
    SHAPE,
    (event.clientX - box.left - box.width / 2) / box.height,
    (event.clientY - box.top - box.height / 2) / box.height,
  );
  if (zone) emit('pick', zone);
};
</script>

<style scoped>
.hole-diagram {
  position: relative;
  display: grid;
  place-items: center;
  aspect-ratio: 1;
  overflow: hidden;
  background: #000;
  border: 1px solid var(--line);
}
.hole-core {
  position: relative;
}
/* 两侧各一团，上下两端断开 */
.hole-halo {
  position: absolute;
  inset: 4%;
  background: radial-gradient(
    circle closest-side,
    transparent 48%,
    color-mix(in srgb, var(--halo) 34%, transparent) 64%,
    color-mix(in srgb, var(--halo) 14%, transparent) 78%,
    transparent 98%
  );
  mask-image: conic-gradient(
    from 20deg,
    rgb(0 0 0 / 25%),
    #000 50deg 120deg,
    rgb(0 0 0 / 25%) 180deg,
    #000 230deg 300deg,
    rgb(0 0 0 / 25%)
  );
}
</style>
