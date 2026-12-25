<template>
  <span class="game-icon" :style="style" aria-hidden="true" />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { gameIconUrl, type GameIconName } from './gameIcons';

/** 游戏星图里的原版图标：白色图片当作遮罩，颜色跟着文字走 */
const props = defineProps<{
  name: GameIconName;
  /** 边长，像素；图标四周自带留白 */
  size?: number;
}>();
const style = computed(() => {
  const size = `${props.size ?? 32}px`;
  return { width: size, height: size, maskImage: `url("${gameIconUrl(props.name)}")` };
});
</script>

<style scoped>
.game-icon {
  display: inline-block;
  flex: none;
  background: currentcolor;
  mask-repeat: no-repeat;
  mask-position: center;
  mask-size: contain;
}
</style>
