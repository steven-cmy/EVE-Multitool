<template>
  <button
    type="button"
    class="view-mode"
    title="2D / 3D"
    @click="mode = mode === '2d' ? '3d' : '2d'"
  >
    {{ mode === '2d' ? '2D' : '3D' }}
  </button>
</template>

<script setup lang="ts">
import type { MapMode } from '@/shared/route/types';

/** 换 2D、3D，写的是现在是哪一种。星图、星系内地图和副本地图共用 */
const mode = defineModel<MapMode>({ required: true });
</script>

<style scoped>
.view-mode {
  width: 32px;
  height: 32px;
  padding: 0;
  font: inherit;
  font-size: var(--t-sm);
  font-weight: 700;
  color: #e6ebf3;
  background: rgb(11 15 22 / 0.9);
  border: 0;
  cursor: pointer;
}
.view-mode:hover {
  color: #fff;
  background: rgb(60 70 88 / 0.75);
}
.view-mode:focus-visible {
  outline: 2px solid var(--accent);
}
</style>
