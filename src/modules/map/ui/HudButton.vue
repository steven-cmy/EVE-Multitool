<template>
  <SharedButton :icon="icon" :label="label" :on="on" :toggle="toggle" :expanded="expanded">
    <GameIcon v-if="game" :name="game" :size="size ?? 24" />
  </SharedButton>
</template>

<script setup lang="ts">
import type { Component } from 'vue';
import SharedButton from '@/shared/hud/HudButton.vue';
import GameIcon from './GameIcon.vue';
import type { GameIconName } from './gameIcons';

/** 星图上只有图标的按钮，可以用游戏里的图标；名称在提示和读屏里 */
defineProps<{
  icon?: Component;
  /** 游戏里的图标；和 icon 二选一 */
  game?: GameIconName;
  /** game 的边长；默认比按钮小一圈，四周留白 */
  size?: number;
  label: string;
  on?: boolean;
  /** 开关或单选，不是打开菜单 */
  toggle?: boolean;
  expanded?: boolean;
}>();
</script>
