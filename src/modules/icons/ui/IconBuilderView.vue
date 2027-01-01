<template>
  <section class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ $t('icons.kicker') }}</span>
      <h1>{{ $t('icons.title') }}</h1>
    </header>
    <div class="panel-body icons-body">
      <n-alert v-if="!base" type="warning" :title="$t('icons.unconfigured')" />
      <template v-else>
        <n-alert v-if="support === 'offline'" type="error" :title="$t('icons.offline')" />
        <n-alert v-else-if="support === 'classic'" type="warning" :title="$t('icons.classic')">
          {{ $t('icons.classicHint') }}
        </n-alert>

        <div class="icons-layout">
          <div class="icons-controls">
            <div>
              <h2>{{ $t('icons.item') }}</h2>
              <TypePicker
                any-id
                :unpublished="unpublished"
                :placeholder="$t('icons.searchPlaceholder')"
                @select="(row) => update({ icon: row[0], copy: false })"
              />
              <label class="icons-switch">
                <n-switch v-model:value="unpublished" size="small" />
                <span>{{ $t('icons.includeUnpublished') }}</span>
              </label>
              <p class="icons-item">
                <span v-if="value.icon">
                  {{ itemName }} <span class="muted num">{{ value.icon }}</span>
                  <span v-if="itemReady && item?.published === false" class="muted">
                    · {{ $t('search.unpublished') }}</span
                  >
                </span>
                <span v-else class="muted">{{ $t('icons.noItem') }}</span>
                <n-button
                  v-if="value.icon"
                  size="tiny"
                  @click="update({ icon: undefined, copy: false })"
                  >{{ $t('icons.removeItem') }}</n-button
                >
              </p>
            </div>

            <div v-if="lookOptions.length > 1">
              <h2 id="icons-look">{{ $t('icons.look') }}</h2>
              <n-radio-group
                size="small"
                aria-labelledby="icons-look"
                :value="currentLook"
                @update:value="setLook"
              >
                <n-radio-button v-for="look in lookOptions" :key="look" :value="look">{{
                  look === 'product' ? $t('icons.product') : $t(`icons.layer.${look}`)
                }}</n-radio-button>
              </n-radio-group>
            </div>

            <div v-for="layer in ['background', 'overlay'] as const" :key="layer">
              <h2 :id="`icons-${layer}`">
                {{ $t(`icons.${layer}`) }}
                <HelpHint v-if="layer === 'background'" :label="$t('help.about')">{{
                  $t('icons.backgroundNote')
                }}</HelpHint>
              </h2>
              <n-radio-group
                size="small"
                :aria-labelledby="`icons-${layer}`"
                :value="value[layer] ?? 'none'"
                @update:value="(next: string) => setLayer(layer, next)"
              >
                <n-radio-button v-for="kind in ['none', ...LAYERS]" :key="kind" :value="kind">{{
                  $t(`icons.layer.${kind}`)
                }}</n-radio-button>
              </n-radio-group>
            </div>

            <div class="icons-badges">
              <h2>{{ $t('icons.badges') }}</h2>
              <BadgePicker
                v-for="corner in CORNERS"
                :key="corner"
                :corner="corner"
                :base="base"
                :value="value.badges[corner]"
                @change="(badge) => update({ badges: { ...value.badges, [corner]: badge } })"
              />
            </div>

            <div>
              <h2 id="icons-size">{{ $t('icons.size') }}</h2>
              <n-radio-group
                size="small"
                aria-labelledby="icons-size"
                :value="value.size"
                @update:value="(size: number) => update({ size })"
              >
                <n-radio-button v-for="size in SIZES" :key="size" :value="size">{{
                  size
                }}</n-radio-button>
              </n-radio-group>
              <p class="muted icons-note">{{ $t('icons.sizeNote') }}</p>
            </div>
          </div>

          <div class="icons-result">
            <div class="icons-preview" aria-live="polite">
              <img v-if="shown" :src="shown" :alt="itemName" />
              <div v-else class="icons-message">
                <p>{{ message }}</p>
                <ul v-if="blockers.length">
                  <li v-for="blocker in blockers" :key="blocker">
                    {{ $t(`icons.blocked.${blocker}`) }}
                  </li>
                </ul>
              </div>
            </div>
            <template v-if="shown">
              <p v-if="classic?.added" class="icons-note">
                {{ $t(`icons.added.${classic.added}`) }}
              </p>
              <div v-for="format in formats" :key="format.key" class="icons-output">
                <span class="muted">{{ $t(`icons.format.${format.key}`) }}</span>
                <code>{{ format.text }}</code>
                <n-button size="small" @click="copy(format)">{{
                  copied === format.key ? $t('icons.copied') : $t('icons.copy')
                }}</n-button>
              </div>
              <a :href="shown" target="_blank" rel="noopener">{{ $t('icons.open') }}</a>
            </template>
            <p class="muted icons-note">{{ $t('icons.legal') }}</p>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { pickLocale } from '@/core/sde/locale';
import { getGroup, getType } from '@/core/sde/queries';
import type { Localized } from '@/core/sde/types';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { copyText } from '@/shared/copyText';
import TypePicker from '@/shared/type/TypePicker.vue';
import {
  badgePath,
  classicPath,
  classicResult,
  composePath,
  compositionQuery,
  CORNERS,
  htmlImage,
  isDrawable,
  LAYERS,
  markdownImage,
  parseComposition,
  SIZES,
  type Composition,
} from '../domain/composition';
import { findLooks, type Look, type Looks } from '../domain/looks';
import { iconBase, loadImage, probeService, type ServiceSupport } from '../domain/service';
import BadgePicker from './BadgePicker.vue';
import { keepOnBack } from '@/shared/back/pageMemory';

/** 蓝图（含反应公式） */
const BLUEPRINT_CATEGORY = 9;
/** 图标自带背景的分类：蓝图、遗物 */
const OWN_BACKGROUND_CATEGORIES = [BLUEPRINT_CATEGORY, 34];

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const lang = computed(() => useLanguageStore().getNameLang());

/** 搜索时包含未发布的物品，每次打开页面都是关的 */
const unpublished = ref(false);
keepOnBack('icons.unpublished', unpublished);

const base = iconBase();
const support = ref<ServiceSupport>();
onMounted(async () => {
  if (base) support.value = await probeService(base);
});

/** 组合只存在网址里，方便分享和后退 */
const value = computed(() => parseComposition(route.query));
/** 选了拷贝图；只对蓝图有意义，别的物品忽略这个参数 */
const wantsCopy = computed(() => Boolean(value.value.copy && item.value?.isBlueprint));
const update = (patch: Partial<Composition>) =>
  void router.replace({ query: compositionQuery({ ...value.value, ...patch }) });
const setLayer = (layer: 'background' | 'overlay', next: string) =>
  update({ [layer]: LAYERS.find((kind) => kind === next) });

const item = ref<{
  id: number;
  name?: Localized;
  hasOwnBackground?: boolean;
  isBlueprint?: boolean;
  published?: boolean;
}>();
watch(
  () => value.value.icon,
  async (id) => {
    if (!id) return;
    const type = await getType(id).catch(() => undefined);
    const group = type && (await getGroup(type.groupID).catch(() => undefined));
    if (value.value.icon !== id) return;
    // 分类查不到时不下结论：有自由组合接口就用它，没有就照普通物品试原有链接
    const hasOwnBackground = group && OWN_BACKGROUND_CATEGORIES.includes(group.categoryID);
    const isBlueprint = group?.categoryID === BLUEPRINT_CATEGORY;
    const { name, published } = type ?? {};
    item.value = { id, name, hasOwnBackground, isBlueprint, published };
  },
  { immediate: true },
);

/** 当前物品和它的产物或蓝图之间可以换的图标；在同一组里切换时不用重查 */
const looks = ref<Looks>({});
const lookOptions = computed(() => Object.keys(looks.value) as Look[]);
const currentLook = computed<Look>(() => {
  if (value.value.icon !== looks.value.bpo) return 'product';
  return wantsCopy.value ? 'bpc' : 'bpo';
});
const setLook = (look: Look) => update({ icon: looks.value[look], copy: look === 'bpc' });
watch(
  () => value.value.icon,
  async (id) => {
    if (id && Object.values(looks.value).includes(id)) return;
    looks.value = {};
    if (!id || !base) return;
    const found = await findLooks(id, (blueprint) =>
      loadImage(`${base}/clean/${blueprint}_64_bpc.png`),
    ).catch(() => ({}));
    if (value.value.icon === id) looks.value = found;
  },
  { immediate: true },
);
/** 当前物品的资料已经查完 */
const itemReady = computed(() => !value.value.icon || item.value?.id === value.value.icon);
const itemName = computed(() =>
  value.value.icon && itemReady.value ? pickLocale(item.value?.name, lang.value) : '',
);

/** 只能用原有链接时（服务是旧版，或者要蓝图拷贝图）能出的图；别的情况为空 */
const classic = computed(() =>
  (support.value === 'classic' || (support.value === 'full' && wantsCopy.value)) &&
  itemReady.value &&
  isDrawable(value.value)
    ? classicResult(
        { ...value.value, copy: wantsCopy.value },
        item.value?.hasOwnBackground ?? false,
      )
    : undefined,
);
const blockers = computed(() => classic.value?.blocked ?? []);

/** 当前组合的地址；画不出来、服务不支持或还没查完时为空 */
const url = computed(() => {
  const current = { ...value.value, copy: false };
  if (!support.value || support.value === 'offline') return undefined;
  if (!itemReady.value || !isDrawable(current)) return undefined;
  const path = classic.value
    ? classic.value.path
    : (classicPath(current, item.value?.hasOwnBackground ?? true) ?? composePath(current));
  return path && base + path;
});

/** 已经确认能加载的地址；换组合时先留着上一张，避免闪烁 */
const shown = ref<string>();
const failed = ref(false);
/** 画不出来是因为这个物品没有图标 */
const iconMissing = ref(false);
const copied = ref<string>();
watch(
  url,
  async (next) => {
    failed.value = false;
    copied.value = undefined;
    const icon = value.value.icon;
    const ok = next !== undefined && (await loadImage(next));
    const noIcon = !ok && next && icon ? !(await loadImage(`${base}/clean/${icon}_64.png`)) : false;
    if (url.value !== next) return;
    iconMissing.value = noIcon;
    shown.value = ok ? next : undefined;
    failed.value = next !== undefined && !ok;
  },
  { immediate: true },
);

const message = computed(() => {
  if (!isDrawable(value.value)) return t('icons.empty');
  if (failed.value) return t(iconMissing.value ? 'icons.iconMissing' : 'icons.failed');
  if (support.value === 'offline') return t('icons.offline');
  if (blockers.value.length) return t('icons.unsupported');
  return t('icons.loading');
});

const formats = computed(() => {
  const link = shown.value ?? '';
  const alt = itemName.value || 'EVE icon';
  const badge = badgePath(value.value);
  return [
    { key: 'url', text: link },
    { key: 'markdown', text: markdownImage(link, alt) },
    { key: 'html', text: htmlImage(link, alt, value.value.size) },
    ...(badge ? [{ key: 'badge', text: base + badge }] : []),
  ];
});
const copy = async (format: { key: string; text: string }) => {
  if (await copyText(format.text)) copied.value = format.key;
};
</script>

<style scoped>
.icons-body {
  display: flex;
  flex-direction: column;
  gap: var(--s6);
}
.icons-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--s6);
}
@media (max-width: 800px) {
  .icons-layout {
    grid-template-columns: minmax(0, 1fr);
  }
}
.icons-controls,
.icons-result,
.icons-badges {
  display: flex;
  flex-direction: column;
  gap: var(--s5);
  min-width: 0;
}
.icons-controls h2 {
  margin: 0 0 var(--s3);
  font-size: var(--t-md);
}
.icons-controls .icons-badges h2 {
  margin: 0;
}
.icons-item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s4);
  margin: var(--s3) 0 0;
}
.icons-switch {
  display: inline-flex;
  align-items: center;
  gap: var(--s3);
  margin-top: var(--s3);
  cursor: pointer;
}
.icons-note {
  margin: var(--s3) 0 0;
  font-size: var(--t-sm);
}
/* 棋盘格：看得出哪里是透明的 */
.icons-preview {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 288px;
  padding: var(--s5);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: repeating-conic-gradient(var(--panel-inset) 0% 25%, var(--panel-2) 0% 50%) 0 0 / 16px
    16px;
}
.icons-preview img {
  max-width: 100%;
  height: auto;
}
.icons-message {
  padding: var(--s3) var(--s5);
  text-align: center;
  background: var(--panel-2);
  border-radius: var(--radius);
}
.icons-message p {
  margin: 0;
}
.icons-message ul {
  margin: var(--s3) 0 0;
  padding-left: 1.2em;
  text-align: left;
}
.icons-output {
  display: grid;
  grid-template-columns: 6em minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--s4);
}
.icons-output code {
  overflow-x: auto;
  padding: var(--s3);
  white-space: nowrap;
  background: var(--panel-inset);
  border: 1px solid var(--line);
  border-radius: var(--radius);
}
</style>
