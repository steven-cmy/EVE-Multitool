<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { esiGet } from '@/core/esi/get';
import { getImageUrl } from '@/core/images';
import { pickLocale, type SdeType } from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useTokenStore } from '@/core/sso/TokenStore';
import { filterByName } from '@/shared/names/filterByName';
import type { MarkKind } from '../preview/materials';
import { loadModel, loadSkins, type ModelSkin, modelTarget } from '../preview/modelApi';
import type { ModelScene, SceneView, ScenePart } from '../preview/ModelScene';
import { PARTS, usePreviewOptions } from '../preview/options';

/** 舰船的 3D 预览；涂装许可证显示换上这款涂装的舰船 */
const props = defineProps<{ type: SdeType }>();

const langStore = useLanguageStore();
const { t } = useI18n();
const name = computed(() => pickLocale(props.type.name, langStore.getNameLang()));

type State = 'loading' | 'ready' | 'failed' | 'unsupported';
const state = ref<State>('loading');
const error = ref('');
const host = useTemplateRef<HTMLElement>('host');
const scene = shallowRef<ModelScene>();
let request: AbortController | undefined;

const KINDS: MarkKind[] = ['killmark', 'corporation', 'alliance'];
const EFFECTS = ['engines', 'sky'] as const;
const options = usePreviewOptions();
const { shown } = options;

/** 正在看的船。涂装的选择不记：每次打开都是原版，许可证是它自己的涂装 */
const ship = ref<number>();
const skins = shallowRef<ModelSkin[]>([]);
/** 0 是原版 */
const skin = ref(0);
const skinOptions = computed(() => [
  { value: 0, label: t('types.preview.noSkin') },
  ...skins.value.map(({ id, name: names }) => ({
    value: id,
    label: pickLocale(names, langStore.getNameLang()),
  })),
]);
/** 每种标记上次看的是第几处；还没看过是 -1 */
const looking = reactive<Record<MarkKind, number>>({ killmark: -1, corporation: -1, alliance: -1 });
const counts = shallowRef<Partial<Record<MarkKind, number>>>({});
const kinds = computed(() => KINDS.filter((kind) => counts.value[kind]));

const clear = () => {
  request?.abort();
  scene.value?.dispose();
  scene.value = undefined;
};

/** `keep`：换涂装时旧的先留着，新的接着用同一个视角 */
const load = async (keep = false) => {
  if (!keep) clear();
  request?.abort();
  const current = new AbortController();
  request = current;
  state.value = 'loading';
  if (!keep) {
    counts.value = {};
    for (const kind of KINDS) looking[kind] = -1;
  }
  const failed = (kind: State, reason: unknown) => {
    if (current.signal.aborted) return;
    clear();
    console.error('[model preview]', reason);
    error.value = reason instanceof Error ? reason.message : String(reason);
    state.value = kind;
  };
  try {
    if (!ship.value) {
      const target = await modelTarget(props.type.typeID);
      if (current.signal.aborted) return;
      if (!target) throw new Error('no model');
      ship.value = target.ship;
      skin.value = target.skin ?? 0;
      loadSkins(target.ship).then(
        (found) => (skins.value = found),
        (reason) => console.error('[model preview] cannot read the SKINs:', reason),
      );
    }
    const [data, { ModelScene, UnsupportedError }] = await Promise.all([
      loadModel({ ship: ship.value, skin: skin.value || undefined }, current.signal),
      import('../preview/ModelScene'),
    ]);
    if (current.signal.aborted || !host.value) return;
    const old = scene.value;
    const view: SceneView | undefined = old?.view();
    try {
      scene.value = new ModelScene(
        host.value,
        data,
        () => failed('failed', 'WebGL context lost'),
        view,
      );
      old?.dispose();
    } catch (reason) {
      failed(reason instanceof UnsupportedError ? 'unsupported' : 'failed', reason);
      return;
    }
    counts.value = scene.value.counts();
    for (const part of PARTS) scene.value.show(part, shown[part]);
    scene.value.setKills(options.kills ?? 0);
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
const wear = (id: number) => {
  skin.value = id;
  void load(Boolean(scene.value));
};
watch(
  () => options.kills,
  (count) => scene.value?.setKills(count ?? 0),
);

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

watch(
  [() => props.type.typeID, host],
  ([, element]) => {
    ship.value = undefined;
    skins.value = [];
    if (element) void load();
  },
  { immediate: true, flush: 'post' },
);
onBeforeUnmount(clear);
</script>

<template>
  <div class="preview">
    <div class="preview-parts">
      <label class="preview-part">
        {{ $t('types.preview.skin') }}
        <n-select
          class="preview-skin"
          size="tiny"
          filterable
          :filter="filterByName"
          :value="skin"
          :options="skinOptions"
          :disabled="skins.length === 0"
          @update:value="wear"
        />
      </label>
      <span v-for="kind in kinds" :key="kind" class="preview-part">
        <n-checkbox :checked="shown[kind]" @update:checked="toggle(kind, $event)">
          {{ $t(`types.preview.${kind}`) }}
        </n-checkbox>
        <n-input-number
          v-if="kind === 'killmark'"
          v-model:value="options.kills"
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
        :class="{ 'is-old': state === 'loading' }"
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
        <n-button size="small" @click="load()">{{ $t('types.retry') }}</n-button>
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

.preview-canvas.is-old {
  opacity: 0.45;
}

.preview-canvas :deep(canvas) {
  position: absolute;
  inset: 0;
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

.preview-skin {
  width: 180px;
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
