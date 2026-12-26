<script setup lang="ts">
import { computed } from 'vue';
import { toolIconScale, toolIconUrl, type ToolIconName } from '@/core/modules/toolIcons';

/** 工具图标：游戏界面图标当遮罩，颜色跟着文字走。旁边总有工具名，所以对读屏隐藏 */
const props = defineProps<{
  icon: ToolIconName;
  /** 图片边长，像素；图片四周自带留白，所以占位每边少十二分之一 */
  size: number;
}>();

const style = computed(() => ({
  width: `${props.size}px`,
  height: `${props.size}px`,
  margin: `${-props.size / 12}px`,
  maskImage: `url("${toolIconUrl(props.icon)}")`,
  maskSize: `${toolIconScale(props.icon) * 100}%`,
}));
</script>

<template>
  <span class="tool-icon" :style="style" aria-hidden="true" />
</template>

<style scoped>
.tool-icon {
  display: block;
  flex: none;
  background: currentcolor;
  mask-repeat: no-repeat;
  mask-position: center;
}

/* 高对比度模式会换掉背景色，图标要跟着系统的文字颜色 */
@media (forced-colors: active) {
  .tool-icon {
    forced-color-adjust: none;
    background: CanvasText;
  }
}
</style>
