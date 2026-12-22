<template>
  <span v-if="hostile" class="bracket-icon tinted" :style="tinted" aria-hidden="true"></span>
  <img v-else class="bracket-icon" :src="url" width="16" height="16" alt="" draggable="false" />
</template>

<script lang="ts">
const URLS = import.meta.glob<string>('./brackets/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
});
</script>

<script setup lang="ts">
import { computed } from 'vue';
import type { BracketIconName } from '@/modules/overview/domain/icons';

/** 游戏原版的 bracket 图标；NPC 在游戏里染成红色 */
const props = defineProps<{ icon: BracketIconName; hostile?: boolean }>();

const url = computed(() => URLS[`./brackets/${props.icon}.png`]);
const tinted = computed(() => ({
  backgroundImage: `linear-gradient(#ff2328, #ff2328), url("${url.value}")`,
  maskImage: `url("${url.value}")`,
}));
</script>

<style scoped>
.bracket-icon {
  display: block;
  width: 16px;
  height: 16px;
  image-rendering: pixelated;
}
/* 图标是灰度的：与红色相乘，保留原来的明暗 */
.tinted {
  background-blend-mode: multiply;
}
</style>
