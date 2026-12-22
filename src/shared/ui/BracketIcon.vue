<template>
  <span v-if="hostile" class="bracket-icon tinted" :style="tinted" aria-hidden="true"></span>
  <img v-else class="bracket-icon" :src="url" width="16" height="16" alt="" draggable="false" />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { bracketUrl, type BracketIconName } from './brackets/icons';

/** 游戏原版的 bracket 图标；NPC 在游戏里染成红色 */
const props = defineProps<{ icon: BracketIconName; hostile?: boolean }>();

const url = computed(() => bracketUrl(props.icon));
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
