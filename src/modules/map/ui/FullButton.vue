<template>
  <HudButton
    :icon="full ? ArrowsMinimize : ArrowsMaximize"
    :label="$t(full ? 'map.full.exit' : 'map.full.enter')"
    toggle
    :on="full"
    data-test="map-full"
    @click="full = !full"
  />
</template>

<script setup lang="ts">
import { ArrowsMaximize, ArrowsMinimize } from '@vicons/tabler';
import HudButton from './HudButton.vue';

/** 进入或退出全屏；星图和星系内地图共用 */
const full = defineModel<boolean>({ required: true });
</script>
