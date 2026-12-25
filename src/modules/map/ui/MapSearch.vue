<template>
  <div class="search">
    <SystemPicker
      v-if="open"
      ref="box"
      :systems="systems"
      :placeholder="$t('map.search')"
      :landmarks="landmarks"
      @update:value="(id: number | undefined) => id && found(() => emit('system', id))"
      @landmark="(id) => found(() => emit('landmark', id))"
      @blur="open = false"
    />
    <HudButton
      v-else
      game="search"
      :size="16"
      :label="$t('map.search')"
      :expanded="false"
      data-test="map-search"
      @click="start"
    />
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref } from 'vue';
import type { MapSystem } from '@/shared/route/types';
import type { Landmark } from '../domain/landmarks';
import HudButton from './HudButton.vue';
import SystemPicker from './SystemPicker.vue';

/** 图右上角的搜索：平时是放大镜，点开才是输入框 */
defineProps<{
  systems: ReadonlyMap<number, MapSystem>;
  /** 也能搜到的地标 */
  landmarks?: readonly Landmark[];
}>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ system: [id: number]; landmark: [id: number] }>();

const box = ref<InstanceType<typeof SystemPicker>>();
const start = async () => {
  open.value = true;
  await nextTick();
  box.value?.focus();
};
const found = (go: () => void) => {
  open.value = false;
  go();
};
</script>

<style scoped>
.search .n-select {
  width: 220px;
  max-width: 45vw;
}
</style>
