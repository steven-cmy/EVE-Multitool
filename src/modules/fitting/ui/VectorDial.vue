<template>
  <svg
    v-tip="hint"
    class="dial"
    :viewBox="`0 0 ${SIZE} ${SIZE}`"
    role="slider"
    tabindex="0"
    :aria-label="label"
    :aria-valuemin="-180"
    :aria-valuemax="180"
    :aria-valuenow="angle"
    :aria-valuetext="valueText"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
    @contextmenu.prevent
    @wheel="onWheel"
    @keydown="onKey"
  >
    <circle :cx="CENTER" :cy="CENTER" :r="RADIUS" class="dial-face" />
    <line
      v-for="tick in 24"
      :key="tick"
      :x1="CENTER + RADIUS - (tick % 6 === 0 ? 6 : 3)"
      :x2="CENTER + RADIUS"
      :y1="CENTER"
      :y2="CENTER"
      :transform="`rotate(${tick * 15} ${CENTER} ${CENTER})`"
      class="dial-tick"
    />
    <text :x="CENTER - rim.x / 2" :y="CENTER + rim.y / 2" class="dial-text">{{ angle }}°</text>
    <text
      v-if="!directionOnly"
      :x="CENTER + rim.x / 2 - rim.y / 3"
      :y="CENTER - rim.y / 2 - rim.x / 3"
      class="dial-text"
    >
      {{ speed }}%
    </text>
    <line :x1="CENTER" :y1="CENTER" :x2="point.x" :y2="point.y" class="dial-arm" />
    <circle :cx="point.x" :cy="point.y" r="5" class="dial-point" />
  </svg>
</template>

<script setup lang="ts">
import { vTip } from '@/shared/ui/tip';
import { computed } from 'vue';
import {
  dialFromPoint,
  nudgeAngle,
  nudgeSpeed,
  type DialValue,
} from '@/modules/fitting/domain/vectorDial';

/**
 * 速度和角度圆盘：点的方向是角度，离圆心的距离是速度百分比。
 * 画法、吸附和滚轮步长参考 PyFa 的 graphs/gui/vector.py（GPL-3.0-or-later）。
 */
const props = defineProps<{
  /** 度，-180 到 180；0 朝右，逆时针为正 */
  angle: number;
  /** 最大速度的百分比，0–100 */
  speed: number;
  /** 只能改角度（横轴就是目标速度时） */
  directionOnly?: boolean;
  label: string;
  valueText: string;
  hint: string;
}>();
const emit = defineEmits<{
  /** 拖动中，只用来预览 */
  preview: [value: DialValue];
  /** 松手，保存 */
  commit: [value: DialValue];
  /** 滚轮和键盘：连续几下合起来保存一次 */
  nudge: [value: DialValue];
}>();

const SIZE = 104;
const CENTER = SIZE / 2;
const RADIUS = CENTER - 7;

/** 当前方向上圆周处的位置，y 朝上 */
const rim = computed(() => {
  const radians = (props.angle * Math.PI) / 180;
  return { x: Math.cos(radians) * RADIUS, y: Math.sin(radians) * RADIUS };
});
const point = computed(() => {
  const length = props.directionOnly ? 1 : props.speed / 100;
  return { x: CENTER + rim.value.x * length, y: CENTER - rim.value.y * length };
});
const current = (): DialValue => ({ angle: props.angle, speed: props.speed });

/** 正在拖动的指针；多指时只认第一个 */
let dragging: number | undefined;
let latest: DialValue | undefined;

const track = (event: PointerEvent) => {
  const box = (event.currentTarget as SVGElement).getBoundingClientRect();
  const scale = SIZE / box.width;
  // 只按着右键，或者按着 Shift：吸附到 15° 和 5%
  const snap = event.shiftKey || (event.buttons & 3) === 2;
  const next = dialFromPoint(
    ((event.clientX - box.left) * scale - CENTER) / RADIUS,
    (CENTER - (event.clientY - box.top) * scale) / RADIUS,
    snap,
    latest ?? current(),
  );
  latest = props.directionOnly ? { ...next, speed: props.speed } : next;
  emit('preview', latest);
};
const onDown = (event: PointerEvent) => {
  if (dragging !== undefined || event.button === 1) {
    return;
  }
  dragging = event.pointerId;
  latest = undefined;
  (event.currentTarget as SVGElement).setPointerCapture?.(event.pointerId);
  track(event);
};
const onMove = (event: PointerEvent) => {
  if (event.pointerId === dragging) {
    track(event);
  }
};
const onUp = (event: PointerEvent) => {
  if (event.pointerId !== dragging) {
    return;
  }
  dragging = undefined;
  if (latest) {
    emit('commit', latest);
  }
};

let wheel = 0;
const onWheel = (event: WheelEvent) => {
  // Ctrl + 滚轮是浏览器缩放；只能改角度时滚轮没有用处，照常滚动页面
  if (event.ctrlKey || props.directionOnly) {
    return;
  }
  event.preventDefault();
  // 按行滚动的浏览器换算成像素；触控板一次只有几像素，攒够才走一格
  const delta = event.deltaY * (event.deltaMode === 0 ? 1 : 40);
  wheel = Math.sign(delta) === Math.sign(wheel) ? wheel + delta : delta;
  if (Math.abs(wheel) >= 50) {
    emit('nudge', { angle: props.angle, speed: nudgeSpeed(props.speed, wheel < 0 ? 10 : -10) });
    wheel = 0;
  }
};

const onKey = (event: KeyboardEvent) => {
  if (event.ctrlKey || event.altKey || event.metaKey) {
    return;
  }
  const turn = event.shiftKey ? 15 : 1;
  const step = event.shiftKey ? 5 : 1;
  const { angle, speed } = props;
  const next: Record<string, DialValue> = {
    ArrowLeft: { angle: nudgeAngle(angle, turn), speed },
    ArrowRight: { angle: nudgeAngle(angle, -turn), speed },
    ArrowUp: { angle, speed: nudgeSpeed(speed, step) },
    ArrowDown: { angle, speed: nudgeSpeed(speed, -step) },
  };
  const value = next[event.key];
  if (value) {
    event.preventDefault();
    emit('nudge', props.directionOnly ? { ...value, speed } : value);
  }
};
</script>

<style scoped>
.dial {
  flex: none;
  width: 104px;
  height: 104px;
  border-radius: 50%;
  cursor: crosshair;
  touch-action: none;
  user-select: none;
  -webkit-touch-callout: none;
}

.dial:focus-visible {
  outline: 1px solid var(--accent);
}

.dial-face {
  fill: var(--panel-inset);
  stroke: var(--line-strong);
}

.dial-tick {
  stroke: var(--line-strong);
}

.dial-arm {
  stroke: var(--accent);
  stroke-width: 1.5;
}

.dial-point {
  fill: var(--accent);
}

.dial-text {
  fill: var(--text-soft);
  font-size: 11px;
  pointer-events: none;
  text-anchor: middle;
  dominant-baseline: central;
}
</style>
