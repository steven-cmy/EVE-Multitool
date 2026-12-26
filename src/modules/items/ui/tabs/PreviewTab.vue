<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { esiGet } from '@/core/esi/get';
import { getImageUrl } from '@/core/images';
import { pickLocale, type SdeType } from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useTokenStore } from '@/core/sso/TokenStore';
import type { MarkKind } from '../preview/materials';
import { loadModel } from '../preview/modelApi';
import type { ModelScene, ScenePart } from '../preview/ModelScene';

/** 舰船的 3D 预览 */
const props = defineProps<{ type: SdeType }>();

const langStore = useLanguageStore();
const name = computed(() => pickLocale(props.type.name, langStore.getNameLang()));

type State = 'loading' | 'ready' | 'failed' | 'unsupported';
const state = ref<State>('loading');
const error = ref('');
const host = useTemplateRef<HTMLElement>('host');
const scene = shallowRef<ModelScene>();
let request: AbortController | undefined;

const KINDS: MarkKind[] = ['killmark', 'corporation', 'alliance'];
const EFFECTS = ['engines', 'sky'] as const;
const shown = reactive<Record<ScenePart, boolean>>({
  killmark: true,
  corporation: true,
  alliance: true,
  engines: true,
  sky: true,
});
/** 没有这艘船的击杀数据，默认让三种图标都看得到 */
const kills = ref<number | null>(123);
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
  for (const kind of KINDS) looking[kind] = -1;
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
    for (const part of [...KINDS, ...EFFECTS]) scene.value.show(part, shown[part]);
    scene.value.setKills(kills.value ?? 0);
    showLogos();
    state.value = 'ready';
  } catch (reason) {
    failed('failed', reason);
  }
};

const toggle = (part: ScenePart, on: boolean) => {
  shown[part] = on;
  scene.value?.show(part, on);
};
watch(kills, (count) => scene.value?.setKills(count ?? 0));

/** 登录了用当前角色的军团和联盟；没登录、没有联盟、读不到时用默认徽标 */
const tokenStore = useTokenStore();
const member = shallowRef<{ corporation_id?: number; alliance_id?: number }>({});
const showLogos = () => {
  const logo = (category: 'corporations' | 'alliances', id: number | undefined) =>
    id ? getImageUrl({ category, id, size: 256 }) : undefined;
  scene.value?.setLogo('corporation', logo('corporations', member.value.corporation_id));
  scene.value?.setLogo('alliance', logo('alliances', member.value.alliance_id));
};
watch(
  () => tokenStore.activeId,
  async (id) => {
    let found = {};
    if (id) {
      try {
        found = (await esiGet('/characters/{character_id}', { path: { character_id: id } })).data;
      } catch (reason) {
        console.warn('[model preview] cannot read the character:', reason);
      }
    }
    if (tokenStore.activeId !== id) return;
    member.value = found;
    showLogos();
  },
  { immediate: true },
);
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
    <div class="preview-parts">
      <span v-for="kind in kinds" :key="kind" class="preview-part">
        <n-checkbox :checked="shown[kind]" @update:checked="toggle(kind, $event)">
          {{ $t(`types.preview.${kind}`) }}
        </n-checkbox>
        <n-input-number
          v-if="kind === 'killmark'"
          v-model:value="kills"
          class="preview-kills"
          size="tiny"
          :min="0"
          :max="999"
          :precision="0"
          :disabled="!shown.killmark"
          :input-props="{ 'aria-label': $t('types.preview.kills') }"
          :title="$t('types.preview.kills')"
        />
        <n-button size="tiny" @click="next(kind)">
          {{
            looking[kind] < 0
              ? $t('types.preview.find', { count: counts[kind] })
              : $t('types.preview.next', { index: looking[kind] + 1, count: counts[kind] })
          }}
        </n-button>
      </span>
      <n-checkbox
        v-for="part in EFFECTS"
        :key="part"
        :checked="shown[part]"
        :disabled="state !== 'ready'"
        @update:checked="toggle(part, $event)"
      >
        {{ $t(`types.preview.${part}`) }}
      </n-checkbox>
    </div>

    <div class="preview-stage">
      <div
        v-show="state === 'loading' || state === 'ready'"
        ref="host"
        class="preview-canvas"
        role="application"
        tabindex="0"
        :aria-label="$t('types.preview.label', { name })"
      />
      <n-spin v-if="state === 'loading'" class="preview-over" />
      <p v-else-if="state === 'unsupported'" class="preview-over" role="alert">
        {{ $t('types.preview.unsupported') }}
      </p>
      <div v-else-if="state === 'failed'" class="preview-over" role="alert">
        <p>{{ $t('types.preview.failed', { error }) }}</p>
        <n-button size="small" @click="load">{{ $t('types.retry') }}</n-button>
      </div>
    </div>

    <p class="preview-note">{{ $t('types.preview.note') }}</p>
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

.preview-canvas {
  position: absolute;
  inset: 0;
  cursor: grab;
}

.preview-canvas:active {
  cursor: grabbing;
}

.preview-canvas :deep(canvas) {
  display: block;
  touch-action: none;
}

.preview-over {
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

.preview-over p {
  margin: 0;
}

.preview-parts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s3) var(--s5);
  /* 模型读完才知道有哪些标记，先留出一行 */
  min-height: 24px;
}

.preview-part {
  display: inline-flex;
  align-items: center;
  gap: var(--s2);
}

.preview-kills {
  width: 84px;
}

.preview-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
  overflow-wrap: anywhere;
}
</style>
