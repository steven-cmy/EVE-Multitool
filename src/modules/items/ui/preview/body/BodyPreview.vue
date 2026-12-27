<script setup lang="ts">
import { Focus2 } from '@vicons/tabler';
import { onBeforeUnmount, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { useEscapeFull } from '@/shared/hud/escapeFull';
import FullButton from '@/shared/hud/FullButton.vue';
import HudButton from '@/shared/hud/HudButton.vue';
import { Batch } from '../downloads';
import DownloadProgress from '../DownloadProgress.vue';
import { UnsupportedError } from '../unsupported';
import { type BodyData, type BodyLook, loadBody } from './bodyApi';
import type { BodyScene } from './BodyScene';

/** 恒星、行星、卫星的 3D 预览，高度由外面定 */
const props = defineProps<{
  name: string;
  look: BodyLook;
  /** 已经在下载的数据和它的进度；不给就自己下载 */
  data?: () => Promise<BodyData>;
  batch?: Batch;
}>();

type State = 'loading' | 'ready' | 'failed' | 'unsupported';
const state = ref<State>('loading');
const error = ref('');
const host = useTemplateRef<HTMLElement>('host');
const scene = shallowRef<BodyScene>();
let request: AbortController | undefined;
const own = new Batch();

const full = ref(false);
useEscapeFull(full, () => false);
watch(full, (on) => document.documentElement.classList.toggle('preview-full', on));

const clear = () => {
  request?.abort();
  scene.value?.dispose();
  scene.value = undefined;
};
const load = async () => {
  clear();
  const current = new AbortController();
  request = current;
  state.value = 'loading';
  if (!props.data) own.begin();
  const failed = (reason: unknown) => {
    if (current.signal.aborted) return;
    clear();
    console.error('[body preview]', reason);
    error.value = reason instanceof Error ? reason.message : String(reason);
    state.value = reason instanceof UnsupportedError ? 'unsupported' : 'failed';
  };
  try {
    const { BodyScene, draws } = await import('./BodyScene');
    const data = await (props.data?.() ?? loadBody(props.look, draws, current.signal));
    if (current.signal.aborted || !host.value) return;
    scene.value = new BodyScene(host.value, data, props.look, () =>
      failed(new Error('WebGL context lost')),
    );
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
  clear();
  own.end();
  document.documentElement.classList.remove('preview-full');
});
</script>

<template>
  <div class="body-stage" :class="{ full }" data-test="body-preview">
    <div
      v-show="state === 'loading' || state === 'ready'"
      ref="host"
      class="body-canvas"
      role="application"
      tabindex="0"
      :aria-label="$t('types.preview.bodyLabel', { name })"
    />
    <DownloadProgress v-if="state === 'loading'" class="body-over" :batch="batch ?? own" />
    <p v-else-if="state === 'unsupported'" class="body-over" role="alert">
      {{ $t('types.preview.unsupported') }}
    </p>
    <div v-else-if="state === 'failed'" class="body-over" role="alert">
      <p>{{ $t('types.preview.failed', { error }) }}</p>
      <n-button size="small" @click="load">{{ $t('types.retry') }}</n-button>
    </div>
    <div class="body-buttons">
      <HudButton
        :icon="Focus2"
        :label="$t('types.preview.home')"
        data-test="body-home"
        @click="scene?.home()"
      />
      <FullButton v-model="full" data-test="body-full" />
    </div>
  </div>
</template>

<style scoped>
.body-stage {
  position: relative;
  height: 100%;
  overflow: hidden;
  background: #000;
}

/* 铺满窗口，盖住页头 */
.body-stage.full {
  position: fixed;
  inset: 0;
  z-index: 1000;
}

.body-canvas {
  position: absolute;
  inset: 0;
  cursor: grab;
}

.body-canvas:active {
  cursor: grabbing;
}

.body-canvas :deep(canvas) {
  position: absolute;
  inset: 0;
  display: block;
  touch-action: none;
}

.body-over {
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
}

.body-over p {
  margin: 0;
}

.body-buttons {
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
