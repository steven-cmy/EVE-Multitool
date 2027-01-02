<script setup lang="ts">
import { Focus2 } from '@vicons/tabler';
import { onBeforeUnmount, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { useEscapeFull } from '@/shared/hud/escapeFull';
import FullButton from '@/shared/hud/FullButton.vue';
import HudButton from '@/shared/hud/HudButton.vue';
import { Batch } from '../downloads';
import DownloadProgress from '../DownloadProgress.vue';
import { UnsupportedError } from '../unsupported';
import { type HoleLook, loadHole } from './holeApi';
import type { HoleScene, HoleShape } from './HoleScene';

/** 可以转着看的虫洞，高度由外面定；默认插槽叠在画面上，给出各区现在多大 */
const props = defineProps<{ name: string; look: HoleLook }>();
const emit = defineEmits<{
  /** 点了画面：坐标原点在画面中间，按画面高度算 */
  point: [x: number, y: number, shape: HoleShape];
}>();

type State = 'loading' | 'ready' | 'failed' | 'unsupported';
const state = ref<State>('loading');
const error = ref('');
const shape = shallowRef<HoleShape>();
const host = useTemplateRef<HTMLElement>('host');
const scene = shallowRef<HoleScene>();
const batch = new Batch();
let turn = 0;

const full = ref(false);
useEscapeFull(full, () => false);
watch(full, (on) => document.documentElement.classList.toggle('preview-full', on));

const clear = () => {
  scene.value?.dispose();
  scene.value = undefined;
};
const click = (x: number, y: number) => {
  const { clientWidth, clientHeight } = host.value!;
  if (shape.value)
    emit('point', (x - clientWidth / 2) / clientHeight, y / clientHeight - 0.5, shape.value);
};
const load = async () => {
  const current = ++turn;
  const look = { ...props.look };
  state.value = 'loading';
  batch.begin();
  const failed = (reason: unknown) => {
    if (current !== turn) return;
    clear();
    console.error('[wormhole preview]', reason);
    error.value = reason instanceof Error ? reason.message : String(reason);
    state.value = reason instanceof UnsupportedError ? 'unsupported' : 'failed';
  };
  try {
    const [{ HoleScene }, files] = await Promise.all([import('./HoleScene'), loadHole(look)]);
    // 下载时又换了别的，只管最后一次
    if (current !== turn || !host.value) return;
    if (scene.value) scene.value.update(files, look);
    else
      scene.value = new HoleScene(host.value, files, look, {
        lost: () => failed(new Error('WebGL context lost')),
        shape: (now) => (shape.value = now),
        click,
      });
    state.value = 'ready';
  } catch (reason) {
    failed(reason);
  }
};
watch(
  [() => JSON.stringify(props.look), host],
  ([, element]) => {
    if (element) void load();
  },
  { immediate: true, flush: 'post' },
);
onBeforeUnmount(() => {
  turn++;
  clear();
  batch.end();
  document.documentElement.classList.remove('preview-full');
});
</script>

<template>
  <div class="hole-stage" :class="{ full }" data-test="live-hole">
    <div
      v-show="state === 'loading' || state === 'ready'"
      ref="host"
      class="hole-canvas"
      role="application"
      tabindex="0"
      :aria-label="$t('types.preview.fitLabel', { name })"
    />
    <slot v-if="scene && shape && !look.through" :shape="shape" />
    <DownloadProgress v-if="state === 'loading'" class="hole-over" :batch="batch" />
    <p v-else-if="state === 'unsupported'" class="hole-over" role="alert">
      {{ $t('types.preview.unsupported') }}
    </p>
    <div v-else-if="state === 'failed'" class="hole-over" role="alert">
      <p>{{ $t('types.preview.failed', { error }) }}</p>
      <n-button size="small" @click="load">{{ $t('types.retry') }}</n-button>
    </div>
    <div class="hole-buttons">
      <HudButton
        :icon="Focus2"
        :label="$t('types.preview.home')"
        data-test="hole-home"
        @click="scene?.home()"
      />
      <FullButton v-model="full" data-test="hole-full" />
    </div>
  </div>
</template>

<style scoped>
.hole-stage {
  position: relative;
  height: 100%;
  overflow: hidden;
  background: #000;
}

/* 铺满窗口，盖住页头 */
.hole-stage.full {
  position: fixed;
  inset: 0;
  z-index: 1000;
}

.hole-canvas {
  position: absolute;
  inset: 0;
  cursor: grab;
}

.hole-canvas:active {
  cursor: grabbing;
}

.hole-canvas :deep(canvas) {
  position: absolute;
  inset: 0;
  display: block;
  touch-action: none;
}

.hole-over {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--s4);
  margin: 0;
  padding: var(--s5);
  text-align: center;
  overflow-wrap: anywhere;
  pointer-events: none;
}

.hole-over p {
  margin: 0;
}

.hole-over :deep(button) {
  pointer-events: auto;
}

.hole-buttons {
  position: absolute;
  right: var(--s2);
  bottom: var(--s2);
  display: flex;
}
</style>

<style>
html.preview-full {
  overflow: hidden;
}
</style>
