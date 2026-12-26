<script setup lang="ts">
import { Adjustments, Focus2, Palette, Rocket } from '@vicons/tabler';
import { computed, onBeforeUnmount, reactive, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { esiGet } from '@/core/esi/get';
import { getImageUrl } from '@/core/images';
import { pickLocale, type SdeType } from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useTokenStore } from '@/core/sso/TokenStore';
import { useEscapeFull } from '@/shared/hud/escapeFull';
import FullButton from '@/shared/hud/FullButton.vue';
import HudButton from '@/shared/hud/HudButton.vue';
import HudPanel from '@/shared/hud/HudPanel.vue';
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
  { id: 0, label: t('types.preview.noSkin') },
  ...skins.value.map(({ id, name: names }) => ({
    id,
    label: pickLocale(names, langStore.getNameLang()),
  })),
]);
/** 每种标记上次看的是第几处；还没看过是 -1 */
const looking = reactive<Record<MarkKind, number>>({ killmark: -1, corporation: -1, alliance: -1 });
const counts = shallowRef<Partial<Record<MarkKind, number>>>({});
const kinds = computed(() => KINDS.filter((kind) => counts.value[kind]));

/** 左下角打开的面板 */
const panel = ref<'skins' | 'options'>();
const openPanel = (name: 'skins' | 'options') => {
  panel.value = panel.value === name ? undefined : name;
};
const full = ref(false);
useEscapeFull(full, () => {
  const open = panel.value !== undefined;
  panel.value = undefined;
  return open;
});
/** 铺满窗口时后面的页面不滚动 */
watch(full, (on) => document.documentElement.classList.toggle('preview-full', on));
onBeforeUnmount(() => document.documentElement.classList.remove('preview-full'));

/** 船体自带进出跃迁的动画；开关不记，每次打开都是平时的样子 */
const warps = ref(false);
const warping = ref(false);
const warp = (on: boolean) => {
  warping.value = on;
  scene.value?.warp(on);
};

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
    warps.value = warping.value = false;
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
    warps.value = scene.value.warps;
    // 换涂装的途中可能又按了开关
    scene.value.warp(warping.value);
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
    <div class="preview-stage" :class="{ full }" data-test="preview-stage">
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

      <div class="preview-hud is-left">
        <HudPanel v-if="panel === 'skins'" class="preview-panel" data-test="preview-skins">
          <fieldset>
            <legend>{{ $t('types.preview.skin') }}</legend>
            <button
              v-for="option in skinOptions"
              :key="option.id"
              type="button"
              class="preview-skin"
              :class="{ on: option.id === skin }"
              :aria-pressed="option.id === skin"
              @click="wear(option.id)"
            >
              {{ option.label }}
            </button>
          </fieldset>
        </HudPanel>
        <HudPanel v-else-if="panel === 'options'" class="preview-panel" data-test="preview-options">
          <div v-for="kind in kinds" :key="kind" class="preview-row">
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
              :show-button="false"
              :disabled="!shown.killmark"
              :input-props="{ 'aria-label': $t('types.preview.kills') }"
              :title="$t('types.preview.kills')"
            />
            <n-button class="preview-find" size="tiny" @click="next(kind)">
              {{
                looking[kind] < 0
                  ? $t('types.preview.find', { count: counts[kind] })
                  : $t('types.preview.next', { index: looking[kind] + 1, count: counts[kind] })
              }}
            </n-button>
          </div>
          <div v-for="part in EFFECTS" :key="part" class="preview-row">
            <n-checkbox
              :checked="shown[part]"
              :disabled="state !== 'ready'"
              @update:checked="toggle(part, $event)"
            >
              {{ $t(`types.preview.${part}`) }}
            </n-checkbox>
          </div>
        </HudPanel>
        <div class="preview-buttons">
          <HudButton
            v-if="skins.length > 0"
            :icon="Palette"
            :label="$t('types.preview.skin')"
            :on="panel === 'skins'"
            :expanded="panel === 'skins'"
            data-test="preview-open-skins"
            @click="openPanel('skins')"
          />
          <HudButton
            :icon="Adjustments"
            :label="$t('types.preview.options')"
            :on="panel === 'options'"
            :expanded="panel === 'options'"
            data-test="preview-open-options"
            @click="openPanel('options')"
          />
          <HudButton
            v-if="warps"
            :icon="Rocket"
            :label="$t('types.preview.warp')"
            toggle
            :on="warping"
            data-test="preview-warp"
            @click="warp(!warping)"
          />
        </div>
      </div>
      <div class="preview-hud is-right">
        <div class="preview-buttons">
          <HudButton
            :icon="Focus2"
            :label="$t('types.preview.home')"
            data-test="preview-home"
            @click="scene?.home()"
          />
          <FullButton v-model="full" data-test="preview-full" />
        </div>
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
  container-type: size;
  background: radial-gradient(circle at 50% 45%, #1c2229, #0b0d10 75%);
}

/* 手机上再矮一点，下面的按钮不用滚动就看得到 */
@media (max-width: 600px) {
  .preview-stage {
    height: clamp(240px, 36vh, 420px);
  }
}

/* 铺满窗口，盖住页头；按钮留在画面里 */
.preview-stage.full {
  position: fixed;
  inset: 0;
  z-index: 1000;
  height: auto;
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

/* 左下角和右下角的按钮，和星图一样；空的地方不挡住拖动 */
.preview-hud {
  position: absolute;
  bottom: var(--s2);
  pointer-events: none;
}

.preview-hud > * {
  pointer-events: auto;
}

.preview-hud.is-left {
  left: var(--s2);
}

.preview-hud.is-right {
  right: var(--s2);
}

.preview-buttons {
  display: flex;
  width: max-content;
}

.preview-panel {
  max-height: calc(100cqh - 32px - var(--s2) * 3);
}

/* 窄画面里面板只占下半边，看得到船 */
@container (max-width: 600px) {
  .preview-panel {
    max-height: max(45cqh, min(170px, 100cqh - 32px - var(--s2) * 3));
  }
}

.preview-row {
  display: flex;
  align-items: center;
  gap: var(--s2);
  min-height: 24px;
}

.preview-find {
  margin-left: auto;
}

.preview-kills {
  width: 52px;
}

.preview-skin {
  display: block;
  width: 100%;
  padding: var(--s2);
  font: inherit;
  font-size: var(--t-sm);
  text-align: left;
  color: #aeb7c6;
  background: none;
  border: 0;
  border-left: 2px solid transparent;
  cursor: pointer;
}

.preview-skin:hover {
  color: #fff;
  background: rgb(60 70 88 / 0.5);
}

.preview-skin.on {
  color: #fff;
  border-left-color: var(--accent);
}

.preview-skin:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.preview-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
  overflow-wrap: anywhere;
}
</style>

<style>
html.preview-full {
  overflow: hidden;
}
</style>
