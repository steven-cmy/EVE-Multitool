<template>
  <div ref="box" class="zone-marks">
    <svg v-if="height" :width="width" :height="height" aria-hidden="true">
      <circle
        class="zone-halo"
        :class="{ active: zone === 'halo' }"
        :cx="center.x"
        :cy="center.y"
        :r="shape.halo * height"
      />
      <circle
        class="zone-core"
        :class="{ active: zone === 'core' }"
        :cx="center.x"
        :cy="center.y"
        :r="shape.core * height"
      />
    </svg>
    <button
      v-for="item in labels"
      :key="item.zone"
      type="button"
      class="zone-label"
      :class="[item.zone, { active: zone === item.zone }]"
      :aria-pressed="zone === item.zone"
      :style="{ left: `${item.x}px`, top: `${item.y}px` }"
      @click.stop="emit('pick', item.zone)"
    >
      {{ $t(`wormhole.identify.zone.${item.zone}`) }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { Zone, ZoneShape } from '../domain/views';

/** 核心区和光晕区的标记，叠在图示或 3D 画面上；圈本身不挡鼠标，点在哪个区由外面判断 */
const { shape } = defineProps<{ shape: ZoneShape; zone: Zone }>();
const emit = defineEmits<{ pick: [zone: Zone] }>();

const box = ref<HTMLElement>();
const width = ref(0);
const height = ref(0);
const observer = new ResizeObserver(([entry]) => {
  width.value = entry!.contentRect.width;
  height.value = entry!.contentRect.height;
});
onMounted(() => observer.observe(box.value!));
onBeforeUnmount(() => observer.disconnect());
const center = computed(() => ({
  x: width.value / 2 + shape.x * height.value,
  y: height.value / 2 + shape.y * height.value,
}));
/** 标签贴着圈，圈出了画面也留在画面里 */
const LABEL = 14;
const inside = (value: number, size: number, edge: number) =>
  Math.min(Math.max(value, edge), Math.max(edge, size - edge));
const labels = computed(() => {
  const x = inside(center.value.x, width.value, 40);
  const at = (radius: number) => center.value.y + radius * height.value;
  const core = inside(at(shape.core), height.value, LABEL);
  const halo = inside(at(-shape.halo), height.value, LABEL);
  return [
    { zone: 'core' as const, x, y: core },
    { zone: 'halo' as const, x, y: halo },
  ];
});
</script>

<style scoped>
.zone-marks {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}
.zone-marks svg {
  display: block;
}
.zone-marks circle {
  fill: none;
}
.zone-core {
  stroke: var(--accent);
  stroke-width: 2.5;
}
.zone-core.active {
  filter: drop-shadow(0 0 5px var(--accent));
}
.zone-halo {
  stroke: var(--text-soft);
  stroke-width: 1;
  stroke-dasharray: 2 7;
  opacity: 0.45;
}
.zone-halo.active {
  opacity: 0.85;
}
.zone-label {
  position: absolute;
  padding: 1px var(--s4);
  color: var(--text-soft);
  font: inherit;
  font-size: var(--t-xs);
  white-space: nowrap;
  background: var(--panel-inset);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  cursor: pointer;
  pointer-events: auto;
  transform: translate(-50%, -50%);
}
.zone-label.core {
  color: var(--accent);
  font-size: var(--t-sm);
  font-weight: 600;
  border-color: var(--accent);
}
.zone-label.active {
  background: var(--button-bg-hover);
}
</style>
