<template>
  <canvas
    ref="canvas"
    class="view-picture"
    :width="VIEW_SIZE"
    :height="VIEW_SIZE"
    role="img"
    :aria-label="label"
  />
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { VIEW_SIZE } from '../domain/loadViews';

/** 虫洞里看到的对面天空：客户端的成品图，边缘淡出 */
const { pixels } = defineProps<{ pixels?: Uint8ClampedArray<ArrayBuffer>; label: string }>();
const canvas = ref<HTMLCanvasElement>();
const draw = () => {
  const context = canvas.value?.getContext('2d');
  context?.clearRect(0, 0, VIEW_SIZE, VIEW_SIZE);
  if (pixels) context?.putImageData(new ImageData(pixels, VIEW_SIZE, VIEW_SIZE), 0, 0);
};
onMounted(draw);
watch(() => pixels, draw);
</script>

<style scoped>
.view-picture {
  display: block;
  width: 100%;
  aspect-ratio: 1;
  mask-image: radial-gradient(circle closest-side, #000 84%, transparent 100%);
}
</style>
