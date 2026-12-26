<template>
  <div class="stage" @pointerdown.capture="press" @click.capture="click">
    <div
      ref="host"
      class="stage-canvas"
      :class="{ 'is-ready': ready }"
      role="application"
      :tabindex="ready ? 0 : -1"
      :aria-label="$t('types.preview.fitLabel', { name })"
      data-test="ship-stage"
    />
    <n-spin v-if="state === 'loading'" class="stage-note" size="small" />
    <n-button
      v-else-if="state === 'large'"
      class="stage-note"
      size="small"
      data-test="ship-stage-download"
      @click.stop="download"
    >
      {{ $t('types.preview.download', { size: megabytes }) }}
    </n-button>
    <p v-else-if="state === 'unsupported'" class="stage-note" role="alert">
      {{ $t('types.preview.unsupported') }}
    </p>
    <p v-else-if="state === 'failed'" class="stage-note" role="alert">
      {{ $t('types.preview.failed', { error }) }}
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { DRAG_THRESHOLD } from '@/shared/orbit/pointer';
import { loadModel, loadParts, modelSize, modelSubject, type Stance } from './modelApi';
import type { ModelScene } from './ModelScene';
import { partsOf } from './shipParts';

/** 装配圆圈中心的舰船：星云背景，只能旋转和缩放。画好之前由外面显示渲染图 */
const props = defineProps<{
  ship: number;
  name: string;
  /** 已装的子系统，决定三级战略巡洋舰的外形 */
  subsystems: number[];
  stance?: Stance;
}>();
const emit = defineEmits<{ ready: [ready: boolean] }>();

/** 连着换装配、换子系统时，停下来这么久才开始读 */
const SETTLE_MS = 250;
/** 超过这么多字节的，点了才下载 */
const LARGE = 20e6;

/** `none` 是这艘船没有模型，不提示 */
type State = 'loading' | 'ready' | 'large' | 'none' | 'unsupported' | 'failed';
const state = ref<State>('loading');
const ready = ref(false);
watch(ready, (value) => emit('ready', value));
const error = ref('');
const size = ref(0);
const megabytes = computed(() =>
  new Intl.NumberFormat(useLanguageStore().getShortLocale(), { maximumFractionDigits: 0 }).format(
    size.value / 1e6,
  ),
);
const host = useTemplateRef<HTMLElement>('host');
const scene = shallowRef<ModelScene>();
/** 现在画着的是哪艘、哪种外形 */
let shown: { ship: number; parts?: string } | undefined;
let allowed: number | undefined;
let request: AbortController | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

const stop = () => {
  clearTimeout(timer);
  request?.abort();
};
const clear = () => {
  scene.value?.dispose();
  scene.value = undefined;
  shown = undefined;
  ready.value = false;
};

const load = async () => {
  stop();
  const current = new AbortController();
  request = current;
  const { signal } = current;
  const { ship } = props;
  const failed = (kind: State, reason: unknown) => {
    if (signal.aborted) return;
    clear();
    console.error('[model preview]', reason);
    error.value = reason instanceof Error ? reason.message : String(reason);
    state.value = kind;
  };
  state.value = 'loading';
  try {
    const subject = await modelSubject(ship);
    if (signal.aborted) return;
    if (!subject) {
      state.value = 'none';
      return;
    }
    const slots = await loadParts(ship);
    if (signal.aborted) return;
    const target = { ship, parts: slots ? partsOf(slots, props.subsystems) : undefined };
    if (shown?.ship === ship && shown.parts === target.parts) {
      state.value = 'ready';
      return;
    }
    if (allowed !== ship) {
      size.value = await modelSize(target);
      if (signal.aborted) return;
      if (size.value > LARGE) {
        clear();
        state.value = 'large';
        return;
      }
    }
    const [data, { ModelScene, UnsupportedError }] = await Promise.all([
      loadModel(target, signal),
      import('./ModelScene'),
    ]);
    if (signal.aborted || !host.value) return;
    const old = scene.value;
    try {
      const next = new ModelScene(
        host.value,
        data,
        () => failed('failed', 'WebGL context lost'),
        old?.view(),
        { fixed: true, stance: props.stance },
      );
      scene.value = next;
      old?.dispose();
      next.fly('still');
      for (const mark of ['killmark', 'corporation', 'alliance'] as const) next.show(mark, false);
      next.show('sky', true);
    } catch (reason) {
      failed(reason instanceof UnsupportedError ? 'unsupported' : 'failed', reason);
      return;
    }
    shown = target;
    state.value = 'ready';
    ready.value = true;
  } catch (reason) {
    failed('failed', reason);
  }
};
const download = () => {
  allowed = props.ship;
  void load();
};

// 装配每次改动都是新对象，只看船和子系统变没变
watch(
  () => [props.ship, ...props.subsystems].join(),
  () => {
    stop();
    // 换了船先回到渲染图；只换子系统时旧的留到新的画好
    if (shown?.ship !== props.ship) clear();
    state.value = 'loading';
    timer = setTimeout(load, SETTLE_MS);
  },
  { immediate: true },
);
watch(
  () => props.stance,
  (stance) => scene.value?.stand(stance),
);
onBeforeUnmount(() => {
  stop();
  clear();
});

/** 转完船松手不算点击，免得清掉已选的槽位 */
let pressed = { x: 0, y: 0 };
const press = ({ clientX: x, clientY: y }: PointerEvent) => (pressed = { x, y });
const click = (event: MouseEvent) => {
  const moved = Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y);
  if (event.detail > 0 && moved > DRAG_THRESHOLD) event.stopPropagation();
};
</script>

<style scoped>
.stage {
  overflow: hidden;
  border-radius: 50%;
}

.stage-canvas {
  position: absolute;
  inset: 0;
  cursor: grab;
  opacity: 0;
  transition: opacity 0.3s;
}

.stage-canvas:not(.is-ready) {
  pointer-events: none;
}

.stage-canvas.is-ready {
  opacity: 1;
}

.stage-canvas:active {
  cursor: grabbing;
}

.stage-canvas:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -4px;
  border-radius: 50%;
}

/* 换子系统时新旧两张画布短暂同时存在，叠在一起 */
.stage-canvas :deep(canvas) {
  position: absolute;
  inset: 0;
}

.stage-note {
  position: absolute;
  bottom: 14%;
  left: 50%;
  z-index: 1;
  max-width: 60%;
  margin: 0;
  transform: translateX(-50%);
  text-align: center;
}
</style>
