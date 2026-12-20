<script setup lang="ts">
import { NPopover } from 'naive-ui';
import type { FitItem } from '@/core/capabilities/kills/types';
import FitContent from './FitContent.vue';

/** 装配弹窗：桌面悬停、触屏点按打开；默认插槽是触发元素 */
defineProps<{ shipTypeID: number; items: FitItem[]; name?: string }>();

const trigger = window.matchMedia?.('(hover: none)').matches ? 'click' : 'hover';
</script>

<template>
  <NPopover :trigger="trigger" scrollable style="max-height: 50vh">
    <template #trigger>
      <slot />
    </template>
    <FitContent :ship-type-i-d="shipTypeID" :items="items" :name="name" />
  </NPopover>
</template>
