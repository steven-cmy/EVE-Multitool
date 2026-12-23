<template>
  <svg
    viewBox="0 0 11 11"
    :width="small ? 5 : 11"
    :height="small ? 5 : 11"
    class="color-tag"
    :class="{ 'overview-blink': blink }"
    aria-hidden="true"
  >
    <rect v-if="small || !bare" width="11" height="11" :fill="color" />
    <path v-if="symbol && !small" :d="symbol" :fill="bare ? color : '#fff'" fill-rule="evenodd" />
  </svg>
</template>

<script setup lang="ts">
import { computed } from 'vue';

/** 色标：图标右下角的 11px 方块，符号由状态决定（对照客户端的总览设置画的）；小型只有 5px 色块 */
const props = defineProps<{ state: number; color: string; blink?: boolean; small?: boolean }>();

const STAR =
  'M5.5 1.6 L6.7 4.3 L9.6 4.5 L7.4 6.4 L8.1 9.3 L5.5 7.7 L2.9 9.3 L3.6 6.4 L1.4 4.5 L4.3 4.3 Z';
const PLUS = 'M4.5 2.5 H6.5 V4.5 H8.5 V6.5 H6.5 V8.5 H4.5 V6.5 H2.5 V4.5 H4.5 Z';
const MINUS = 'M2.5 4.5 H8.5 V6.5 H2.5 Z';
const EQUALS = 'M2.5 3 H8.5 V4.6 H2.5 Z M2.5 6.4 H8.5 V8 H2.5 Z';
const SKULL =
  'M5.5 1.5 C8.2 1.5 9.8 3.2 9.8 5.2 C9.8 6.3 9 7 8 7.1 V8.2 H7 V9.4 H4 V8.2 H3 V7.1 C2 7 1.2 6.3 1.2 5.2 C1.2 3.2 2.8 1.5 5.5 1.5 Z M2.8 4.4 V6 H4.8 V4.4 Z M6.2 4.4 V6 H8.2 V4.4 Z';
const PERSON =
  'M5.5 1.5 A1.6 1.6 0 1 1 5.5 4.7 A1.6 1.6 0 1 1 5.5 1.5 Z M1.8 5.2 H9.2 C9.2 7.6 7.6 9.2 5.5 9.2 C3.4 9.2 1.8 7.6 1.8 5.2 Z';
const BUBBLE = 'M1.5 2 H9.5 V7 H6 L3.5 9.5 V7 H1.5 Z M3 3.8 V5 H8 V3.8 Z';
const TARGET =
  'M5.5 1.4 A4.1 4.1 0 1 1 5.5 9.6 A4.1 4.1 0 1 1 5.5 1.4 Z M5.5 2.8 A2.7 2.7 0 1 0 5.5 8.2 A2.7 2.7 0 1 0 5.5 2.8 Z M5.5 4.3 A1.2 1.2 0 1 1 5.5 6.7 A1.2 1.2 0 1 1 5.5 4.3 Z';

const SYMBOLS: Record<number, string> = {
  9: SKULL,
  10: SKULL,
  11: PERSON,
  12: STAR,
  13: STAR,
  14: STAR,
  15: PLUS,
  16: PLUS,
  17: EQUALS,
  18: MINUS,
  19: MINUS,
  20: SKULL,
  21: BUBBLE,
  44: STAR,
  45: STAR,
  48: EQUALS,
  49: STAR,
  50: SKULL,
  51: SKULL,
  52: SKULL,
  53: TARGET,
  66: STAR,
  68: SKULL,
};
/** 嫌犯、罪犯、限时交战、惩罚计时器只有带颜色的骷髅，没有底色 */
const BARE = new Set([50, 51, 52, 68]);

const symbol = computed(() => SYMBOLS[props.state]);
const bare = computed(() => BARE.has(props.state));
</script>

<style scoped>
.color-tag {
  display: block;
  shape-rendering: geometricPrecision;
}
/* 色标闪得比背景快 */
.color-tag.overview-blink {
  animation-duration: 0.25s;
}
</style>
