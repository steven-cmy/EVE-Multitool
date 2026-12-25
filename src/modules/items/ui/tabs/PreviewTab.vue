<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { getImageUrl } from '@/core/images';
import { pickLocale, type SdeType } from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import type { MarkKind } from '../preview/materials';
import { loadModel } from '../preview/modelApi';
import type { ModelScene } from '../preview/ModelScene';

/** 舰船的 3D 预览。加载时和画不了时显示官方渲染图 */
const props = defineProps<{ type: SdeType }>();

const langStore = useLanguageStore();
const name = computed(() => pickLocale(props.type.name, langStore.getNameLang()));
const render = computed(() =>
  getImageUrl({ id: props.type.typeID, variation: 'render', category: 'types', size: 512 }),
);

type State = 'loading' | 'ready' | 'failed' | 'unsupported';
const state = ref<State>('loading');
const error = ref('');
const host = useTemplateRef<HTMLElement>('host');
const scene = shallowRef<ModelScene>();
let request: AbortController | undefined;

const KINDS: MarkKind[] = ['killmark', 'corporation', 'alliance'];
const shown = reactive<Record<MarkKind, boolean>>({
  killmark: false,
  corporation: false,
  alliance: false,
});
/** 每种标记上次看的是第几处；还没看过是 -1 */
const looking = reactive<Record<MarkKind, number>>({ killmark: -1, corporation: -1, alliance: -1 });
const counts = shallowRef<Partial<Record<MarkKind, number>>>({});
const kinds = computed(() => KINDS.filter((kind) => counts.value[kind]));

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
  counts.value = {};
  for (const kind of KINDS) {
    shown[kind] = false;
    looking[kind] = -1;
  }
  const failed = (kind: State, reason: unknown) => {
    if (current.signal.aborted) return;
    clear();
    console.error('[model preview]', reason);
    error.value = reason instanceof Error ? reason.message : String(reason);
    state.value = kind;
  };
  try {
    const [data, { ModelScene, UnsupportedError }] = await Promise.all([
      loadModel(props.type.typeID, current.signal),
      import('../preview/ModelScene'),
    ]);
    if (current.signal.aborted || !host.value) return;
    try {
      scene.value = new ModelScene(host.value, data, () => failed('failed', 'WebGL context lost'));
    } catch (reason) {
      failed(reason instanceof UnsupportedError ? 'unsupported' : 'failed', reason);
      return;
    }
    counts.value = scene.value.counts();
    state.value = 'ready';
  } catch (reason) {
    failed('failed', reason);
  }
};

const toggle = (kind: MarkKind, on: boolean) => {
  shown[kind] = on;
  scene.value?.showMarks(kind, on);
};
/** 转到下一处；没打开的先打开 */
const next = (kind: MarkKind) => {
  if (!shown[kind]) toggle(kind, true);
  looking[kind] = (looking[kind] + 1) % (counts.value[kind] ?? 1);
  scene.value?.lookAt(kind, looking[kind]);
};

watch([() => props.type.typeID, host], ([, element]) => element && void load(), {
  immediate: true,
  flush: 'post',
});
onBeforeUnmount(clear);
</script>

<template>
  <div class="preview">
    <div v-if="kinds.length" class="preview-marks">
      <span v-for="kind in kinds" :key="kind" class="preview-mark" :class="`is-${kind}`">
        <n-checkbox :checked="shown[kind]" @update:checked="toggle(kind, $event)">
          <i class="preview-swatch" />{{ $t(`types.preview.${kind}`) }}
        </n-checkbox>
        <n-button size="tiny" @click="next(kind)">
          {{
            looking[kind] < 0
              ? $t('types.preview.find', { count: counts[kind] })
              : $t('types.preview.next', { index: looking[kind] + 1, count: counts[kind] })
          }}
        </n-button>
      </span>
    </div>

    <div class="preview-stage">
      <img v-if="state !== 'ready'" class="preview-still" :src="render" :alt="name" />
      <div
        ref="host"
        class="preview-canvas"
        role="img"
        :aria-label="$t('types.preview.label', { name })"
      />
      <n-spin v-if="state === 'loading'" class="preview-spin" />
    </div>

    <p v-if="state === 'unsupported'" class="preview-note">{{ $t('types.preview.unsupported') }}</p>
    <div v-else-if="state === 'failed'" class="preview-failed">
      <p class="preview-note">{{ $t('types.preview.failed', { error }) }}</p>
      <n-button size="small" @click="load">{{ $t('types.retry') }}</n-button>
    </div>
    <p v-else class="preview-note">{{ $t('types.preview.note') }}</p>
  </div>
</template>

<style scoped>
.preview {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}

.preview-stage {
  position: relative;
  height: clamp(280px, 50vh, 640px);
  overflow: hidden;
  background: radial-gradient(circle at 50% 45%, #1c2229, #0b0d10 75%);
}

.preview-still,
.preview-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.preview-still {
  object-fit: contain;
}

.preview-canvas {
  cursor: grab;
}

.preview-canvas:active {
  cursor: grabbing;
}

.preview-canvas :deep(canvas) {
  display: block;
  touch-action: none;
}

.preview-spin {
  position: absolute;
  inset: 0;
}

.preview-marks {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3) var(--s5);
}

.preview-mark {
  display: inline-flex;
  align-items: center;
  gap: var(--s2);
}

.preview-swatch {
  display: inline-block;
  width: 10px;
  height: 10px;
  margin-right: var(--s2);
  background: var(--swatch);
}

.is-killmark {
  --swatch: #ff7a45;
}

.is-corporation {
  --swatch: #4fc3f7;
}

.is-alliance {
  --swatch: #ffd54f;
}

.preview-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
  overflow-wrap: anywhere;
}

.preview-failed {
  display: flex;
  align-items: center;
  gap: var(--s4);
}
</style>
