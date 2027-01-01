<template>
  <div role="status">
    <p v-if="shown" data-test="map-loading">
      {{ shown.text }}
      <span v-if="shown.count" class="num" aria-hidden="true">{{ shown.count }}</span>
    </p>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, shallowRef, watch } from 'vue';

/**
 * 地图左上角：正在加载什么。很快就好的不显示，好了就消失。
 * 容器一直留着，读屏软件才会念后来出现的字；几个里的几个不念，免得一直重复
 */
interface Note {
  text: string;
  count: string;
}
const { now = undefined } = defineProps<{ now?: Note }>();

const SHOW_AFTER_MS = 300;
/** 显示了就至少留这么久，两样接着加载时也不闪 */
const STAY_MS = 400;

const shown = shallowRef<Note>();
let timer: ReturnType<typeof setTimeout> | undefined;
let goal = false;
watch(
  () => now,
  (next) => {
    // 已经显示着：跟着变
    if (next && shown.value) shown.value = next;
    if (!!next === goal) return;
    goal = !!next;
    clearTimeout(timer);
    if (goal && shown.value) return;
    timer = setTimeout(() => (shown.value = now), goal ? SHOW_AFTER_MS : STAY_MS);
  },
  { immediate: true },
);
onBeforeUnmount(() => clearTimeout(timer));
</script>
