<template>
  <HudButton
    :icon="full ? ArrowsMinimize : ArrowsMaximize"
    :label="$t(full ? 'fullView.exit' : 'fullView.enter')"
    toggle
    :on="full"
    @click="full = !full"
  />
</template>

<script setup lang="ts">
import { ArrowsMaximize, ArrowsMinimize } from '@vicons/tabler';
import HudButton from './HudButton.vue';

/** 进入或退出全屏；星图、星系内地图和 3D 预览共用 */
const full = defineModel<boolean>({ required: true });
</script>
