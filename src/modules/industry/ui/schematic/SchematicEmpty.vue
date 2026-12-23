<script setup lang="ts">
/**
 * 没放蓝图时的示意图：照游戏工业窗口的空界面画（深色圆盘、中间的方框、四条蓝色斜线、左侧一句提示）。
 * 点中间的方框去选蓝图。
 */
import { useI18n } from 'vue-i18n';

defineProps<{ width: number; height: number; cx: number; cy: number }>();
const emit = defineEmits<{ open: [] }>();
const i18n = useI18n();
const SPOKES = Array.from({ length: 12 }, (_, index) => 15 + index * 30);
const SIDES = [0, 90, 180, 270];
const DIAGONALS = [45, 135, 225, 315];
</script>

<template>
  <svg class="ise" :viewBox="`0 0 ${width} ${height}`" :width="width" :height="height">
    <defs>
      <linearGradient id="ise-beam" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#2aa7ff" stop-opacity="0" />
        <stop offset="0.5" stop-color="#2aa7ff" />
        <stop offset="1" stop-color="#2aa7ff" stop-opacity="0" />
      </linearGradient>
    </defs>
    <text class="ise-text" x="100" :y="cy + 8">{{ i18n.t('industry.installBlueprint') }}</text>
    <g :transform="`translate(${cx} ${cy})`">
      <circle class="ise-rim" r="238" />
      <circle class="ise-disc" r="228" />
      <circle class="ise-hair" r="228" />
      <circle class="ise-inner" r="164" />
      <line v-for="angle in SPOKES" :key="angle" class="ise-spoke" x1="92" x2="164" :transform="`rotate(${angle})`" />
      <circle class="ise-core" r="90" />
      <g v-for="angle in DIAGONALS" :key="angle" :transform="`rotate(${angle})`">
        <rect x="92" y="-1.5" width="64" height="3" fill="url(#ise-beam)" />
        <rect class="ise-dim" x="14" y="-1.5" width="42" height="3" fill="url(#ise-beam)" />
      </g>
      <g v-for="angle in SIDES" :key="angle" :transform="`rotate(${angle})`">
        <path class="ise-bracket" d="M-50 -68 L-44 -64 H44 L50 -68" />
        <path class="ise-bracket is-thin" d="M-16 -68 H16" />
      </g>
      <g
        class="ise-box"
        role="button"
        tabindex="0"
        :aria-label="i18n.t('industry.openBlueprints')"
        @click="emit('open')"
        @keydown.enter="emit('open')"
        @keydown.space.prevent="emit('open')"
      >
        <title>{{ i18n.t('industry.openBlueprints') }}</title>
        <rect x="-46" y="-46" width="92" height="92" />
      </g>
    </g>
  </svg>
</template>

<style scoped>
.ise {
  position: absolute;
  left: 0;
  top: 0;
}

.ise-text {
  fill: #b9b9bd;
  font-size: 24px;
}

.ise-rim {
  fill: none;
  stroke: #08090a;
  stroke-width: 18;
}

.ise-disc {
  fill: #0b0d0e;
}

.ise-hair,
.ise-inner {
  fill: none;
  stroke: #34373a;
  stroke-width: 1.5;
}

.ise-inner {
  fill: #070808;
}

.ise-core {
  fill: none;
  stroke: #26292b;
}

.ise-spoke {
  stroke: #17191a;
}

.ise-dim {
  opacity: 0.6;
}

.ise-bracket {
  fill: none;
  stroke: #d7d6da;
  stroke-width: 1.5;
}

.ise-bracket.is-thin {
  stroke: #6a696c;
}

.ise-box {
  cursor: pointer;
  outline: none;
}

.ise-box rect {
  fill: transparent;
  stroke: #3a3d40;
}

.ise-box:hover rect,
.ise-box:focus-visible rect {
  fill: #12202b;
  stroke: #2aa7ff;
}
</style>
