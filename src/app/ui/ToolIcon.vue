<script setup lang="ts">
import { getUiIconUrl } from '@/core/sde/uiIcon';

/** 工具图标：随站点打包的游戏界面图标，旁边总有工具名，所以对读屏隐藏 */
defineProps<{ icon: number; size: number }>();
</script>

<template>
  <img
    :src="getUiIconUrl(icon)"
    :width="size"
    :height="size"
    alt=""
    aria-hidden="true"
    class="ui-icon"
  />
</template>

<style scoped>
.ui-icon {
  display: block;
  flex: none;
  object-fit: contain;
}
</style>
