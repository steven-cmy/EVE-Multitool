<script setup lang="ts">
/**
 * 示意图上的圆圈（画法依据 CCP 2014 年的工业界面设计稿）：圆环按条件分段，缺几项就亮几段橙色；
 * 中间的图形同时表示状态，不只靠颜色：满足是箭头，缺少是斜杠，没有数据是问号，不用判断时是空圈；
 * 模拟（没登录）是蓝色虚线圆环加箭头。
 */
import { computed } from 'vue';
import type { ReadyState } from '@/modules/industry/domain/readiness';

const props = defineProps<{
  x: number;
  y: number;
  r: number;
  state: ReadyState;
  /** 每一段的状态；一段就是整圈 */
  segments: readonly ReadyState[];
  label: string;
}>();
const emit = defineEmits<{ show: []; hide: []; pin: [] }>();

const ringR = computed(() => props.r - 3);
const arcs = computed(() => {
  const count = props.segments.length;
  if (count <= 1) return [];
  const radius = ringR.value;
  const gap = Math.min(0.24, Math.PI / count / 2);
  const step = (Math.PI * 2) / count;
  const point = (angle: number) => `${props.x + Math.sin(angle) * radius} ${props.y - Math.cos(angle) * radius}`;
  return props.segments.map((state, index) => {
    const from = index * step + gap / 2;
    const to = (index + 1) * step - gap / 2;
    return { state, d: `M${point(from)} A${radius} ${radius} 0 ${to - from > Math.PI ? 1 : 0} 1 ${point(to)}` };
  });
});
/** 图形按圆圈大小缩放（基准半径 19） */
const k = computed(() => props.r / 19);
</script>

<template>
  <g
    class="isn"
    :class="`is-${state}`"
    role="button"
    tabindex="0"
    :aria-label="label"
    @mouseenter="emit('show')"
    @mouseleave="emit('hide')"
    @focus="emit('show')"
    @blur="emit('hide')"
    @click="emit('pin')"
    @keydown.enter="emit('pin')"
    @keydown.space.prevent="emit('pin')"
  >
    <circle class="isn-hit" :cx="x" :cy="y" :r="r + 4" />
    <circle class="isn-bg" :cx="x" :cy="y" :r="ringR" />
    <circle v-if="arcs.length === 0" class="isn-ring" :class="`is-${segments[0] ?? state}`" :cx="x" :cy="y" :r="ringR" :stroke-width="5 * k" />
    <path v-for="(arc, index) in arcs" :key="index" class="isn-ring" :class="`is-${arc.state}`" :d="arc.d" :stroke-width="5 * k" />
    <g :transform="`translate(${x} ${y}) scale(${k})`">
      <path v-if="state === 'ok' || state === 'sim'" class="isn-chevron" d="M-3 -7 L4 0 L-3 7" />
      <path v-else-if="state === 'missing'" class="isn-slash" d="M-7 7 L7 -7" />
      <text v-else-if="state === 'unknown'" class="isn-text" y="6">?</text>
    </g>
  </g>
</template>

<style scoped>
.isn {
  pointer-events: auto;
  cursor: help;
  outline: none;
}

.isn-hit {
  fill: transparent;
}

.isn:focus-visible .isn-hit {
  stroke: #e6e6e9;
  stroke-width: 1.5;
}

.isn-bg {
  fill: #14161b;
}

.isn-ring {
  fill: none;
  stroke: #4a494f;
}

.isn-ring.is-ok {
  stroke: #2f5a94;
}

.isn-ring.is-sim {
  stroke: #2f5a94;
  stroke-dasharray: 6 4;
}

.isn-ring.is-missing {
  stroke: #c24a18;
}

/* 有缺项的圆圈里，不缺的几段压暗，缺的几段才显眼 */
.isn.is-missing .isn-ring:not(.is-missing) {
  stroke: #33262a;
}

.isn:hover .isn-ring.is-ok,
.isn:hover .isn-ring.is-sim {
  stroke: #4d8add;
}

.isn:hover .isn-ring.is-missing {
  stroke: #ff6a1a;
}

.isn-chevron {
  fill: none;
  stroke: #e6e1d8;
  stroke-width: 2.6;
}

.isn-slash {
  stroke: #ff6a1a;
  stroke-width: 3.6;
}

.isn-text {
  fill: #c9c8cc;
  font-size: 17px;
  text-anchor: middle;
}
</style>
