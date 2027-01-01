<template>
  <div class="eve-text-editor">
    <div v-if="mode !== 'readonly'" class="tools" role="toolbar" :aria-label="$t('eveText.tools')">
      <ToolButton
        v-for="[flag, sign] in FLAG_BUTTONS"
        :key="flag"
        :label="$t(`eveText.${flag}`)"
        :on="!!current.style[flag]"
        @click="run((state) => toggleFlag(state, flag))"
        ><span :class="`sign-${flag}`">{{ sign }}</span></ToolButton
      >
      <n-popover
        v-model:show="open.color"
        trigger="click"
        placement="bottom-start"
        scrollable
        class="et-pop"
      >
        <template #trigger>
          <ToolButton :label="$t('eveText.colorTool')">
            <span class="color-chip" :style="{ background: chip }"></span>
          </ToolButton>
        </template>
        <ColorPanel :value="current.style.color" clearable @pick="pickColor" />
      </n-popover>
      <n-select
        class="size"
        size="small"
        filterable
        tag
        :value="current.mixed.size ? null : (current.style.size ?? DEFAULT_FONT.size)"
        :options="sizeOptions"
        :placeholder="$t('eveText.mixed')"
        :input-props="{ 'aria-label': $t('eveText.size'), inputmode: 'numeric' }"
        :on-create="createSize"
        :consistent-menu-width="false"
        @update:value="pickSize"
      />
      <n-popover v-model:show="open.link" trigger="click" placement="bottom-start" class="et-pop">
        <template #trigger>
          <ToolButton :label="$t('eveText.link')" :on="!!link.href">{{
            $t('eveText.linkShort')
          }}</ToolButton>
        </template>
        <form class="pop" @submit.prevent="applyLink">
          <template v-if="link.href && !isWeb">
            <p class="fine">{{ $t('eveText.gameLink') }}</p>
            <code>{{ link.href }}</code>
          </template>
          <template v-else>
            <label
              >{{ $t('eveText.linkUrl')
              }}<n-input
                v-model:value="linkDraft.url"
                size="small"
                placeholder="https://"
                :status="linkDraft.url && !linkUrl ? 'error' : undefined"
            /></label>
            <label
              >{{ $t('eveText.linkText') }}<n-input v-model:value="linkDraft.text" size="small"
            /></label>
            <n-button size="small" type="primary" attr-type="submit" :disabled="!linkUrl">{{
              $t('eveText.apply')
            }}</n-button>
          </template>
          <n-button v-if="link.href" size="small" @click="dropLink">{{
            $t('eveText.removeLink')
          }}</n-button>
        </form>
      </n-popover>
      <!-- 用它的页面在这里放自己的链接按钮，配合 `insertLink` -->
      <slot name="links" />
      <ToolButton :label="$t('eveText.clearFormatHint')" @click="run(clearFormat)">{{
        $t('eveText.clearFormat')
      }}</ToolButton>
      <span class="divider"></span>
      <n-popover
        v-if="mode === 'full'"
        v-model:show="open.gradient"
        trigger="click"
        placement="bottom-start"
        scrollable
        class="et-pop"
      >
        <template #trigger>
          <ToolButton :label="$t('eveText.gradient')">{{ $t('eveText.gradient') }}</ToolButton>
        </template>
        <div class="pop wide">
          <p v-if="!hasSelection" class="fine">{{ $t('eveText.selectFirst') }}</p>
          <template v-else>
            <div class="ends">
              <button
                v-for="end in ENDS"
                :key="end"
                type="button"
                :class="{ on: gradientEnd === end }"
                @click="gradientEnd = end"
              >
                <span :style="{ background: cssColor(gradient[end]) }"></span
                >{{ $t(`eveText.gradientEnd.${end}`) }}
              </button>
            </div>
            <div class="ramp" :style="{ background: ramp }"></div>
            <ColorPanel
              :key="gradientEnd"
              :value="gradient[gradientEnd]"
              @pick="(color) => color && (gradient[gradientEnd] = color)"
            />
            <p class="fine">{{ $t('eveText.gradientCost', { count: number(gradientCost) }) }}</p>
            <n-button size="small" type="primary" @click="applyGradient">{{
              $t('eveText.gradientApply')
            }}</n-button>
          </template>
        </div>
      </n-popover>
      <n-popover
        v-if="mode === 'full'"
        v-model:show="open.align"
        trigger="click"
        placement="bottom-start"
        class="et-pop"
      >
        <template #trigger>
          <ToolButton :label="$t('eveText.align')">{{ $t('eveText.align') }}</ToolButton>
        </template>
        <div class="pop">
          <p class="fine">{{ $t('eveText.alignHint') }}</p>
          <n-checkbox v-model:checked="rightFirst">{{ $t('eveText.alignRight') }}</n-checkbox>
          <n-button size="small" type="primary" :disabled="!hasSelection" @click="applyAlign">{{
            hasSelection ? $t('eveText.apply') : $t('eveText.selectLines')
          }}</n-button>
        </div>
      </n-popover>
      <ToolButton
        v-if="mode === 'full'"
        :label="$t('eveText.find')"
        :on="finding"
        @click="finding = !finding"
        >{{ $t('eveText.find') }}</ToolButton
      >
      <span v-if="mode === 'full'" class="divider"></span>
      <ToolButton :label="$t('eveText.undo')" :disabled="!canUndo" @click="command(undo)"
        >↶</ToolButton
      >
      <ToolButton :label="$t('eveText.redo')" :disabled="!canRedo" @click="command(redo)"
        >↷</ToolButton
      >
      <ToolButton
        :label="$t('eveText.source')"
        :on="showSource"
        @click="showSource = !showSource"
        >{{ $t('eveText.source') }}</ToolButton
      >
      <span class="minify">
        <ToolButton
          :label="
            small.saved
              ? $t('eveText.minifySaves', { count: number(small.saved) })
              : $t('eveText.minifyNone')
          "
          :disabled="!small.saved"
          data-test="minify"
          @click="minify"
          >{{ $t('eveText.minify')
          }}<span v-if="small.saved" class="saves">−{{ number(small.saved) }}</span></ToolButton
        >
        <HelpHint :label="$t('eveText.minifyAbout')">
          <p>{{ $t('eveText.minifyHelp') }}</p>
          <p>{{ $t('eveText.minifyWhy') }}</p>
        </HelpHint>
      </span>
    </div>

    <form v-if="finding" class="find" role="search" @submit.prevent="step(1)">
      <n-input
        v-model:value="query"
        size="small"
        :placeholder="$t('eveText.findText')"
        :input-props="{ 'aria-label': $t('eveText.findText') }"
      />
      <n-input
        v-model:value="replacement"
        size="small"
        :placeholder="$t('eveText.replaceText')"
        :input-props="{ 'aria-label': $t('eveText.replaceText') }"
      />
      <n-checkbox v-model:checked="matchCase">{{ $t('eveText.matchCase') }}</n-checkbox>
      <span class="found">{{ matches.length ? `${at + 1} / ${matches.length}` : '0' }}</span>
      <n-button size="small" :disabled="!matches.length" @click="step(-1)">{{
        $t('eveText.previous')
      }}</n-button>
      <n-button size="small" attr-type="submit" :disabled="!matches.length">{{
        $t('eveText.next')
      }}</n-button>
      <n-button size="small" :disabled="!matches.length" @click="replaceOne">{{
        $t('eveText.replace')
      }}</n-button>
      <n-button size="small" :disabled="!matches.length" @click="replaceAll">{{
        $t('eveText.replaceAll')
      }}</n-button>
    </form>

    <div
      class="stage"
      :class="{ pink: spec.motd && (unformatted || motdDefault === 'pink'), 'as-viewed': asViewed }"
      :style="{
        '--et-bg': spec.background,
        '--et-mix': spec.blend === 'linear' ? 'srgb-linear' : 'srgb',
        fontFamily: FONT_FAMILY,
      }"
    >
      <div ref="place" class="paper" :style="{ width: `${width}px` }"></div>
    </div>

    <div v-if="showSource" class="source">
      <label :for="sourceId">{{ $t('eveText.source') }}</label>
      <textarea
        :id="sourceId"
        :value="source"
        rows="8"
        spellcheck="false"
        autocapitalize="off"
        @input="onSource"
      ></textarea>
      <p v-if="source !== markup" class="fine">
        {{ $t('eveText.sourceDiffers') }}
        <n-button size="tiny" @click="source = markup">{{ $t('eveText.sourceTidy') }}</n-button>
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * 游戏文字的所见即所得编辑器。只管编辑和显示；字数、复制、草稿由用它的页面处理。
 * 换一份文字时换 `key` 重新创建（撤销记录也重新开始）；要保留撤销记录用 `replace`。
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { closeHistory, redo, redoDepth, undo, undoDepth } from 'prosemirror-history';
import { TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { outboundHref } from '@/shared/link/outbound';
import HelpHint from '@/shared/ui/HelpHint.vue';
import ColorPanel from './ColorPanel.vue';
import ToolButton from './ToolButton.vue';
import {
  clearFormat,
  currentStyle,
  findMatches,
  insertLink,
  linkRange,
  removeLink,
  replaceDocument,
  replaceMatches,
  rewriteLines,
  setFont,
  setLink,
  toggleFlag,
  type Match,
} from './commands';
import { fromDocument, toDocument } from './document';
import {
  DEFAULT_FONT,
  isUnformatted,
  markupLength,
  type DroppedFormat,
  type EveText,
} from './format';
import { linkColor, type EveLink } from './links';
import { FONT_FAMILY, loadFonts, measureText } from './measure';
import { URL_COLOR, cssColor, rememberColor } from './palette';
import { minifyText } from './minify';
import { alignColumns, gradientLines } from './shape';
import { MOTD_PINK, markupFor, useSpec, type MotdDefault, type UseId } from './uses';
import { createEditor, extraKey, readMarkup } from './view';

const props = withDefaults(
  defineProps<{
    /** 开始时的内容，之后的改动只从 `change` 送出 */
    initial: EveText;
    use: UseId;
    /** 预览宽度（像素），窄屏上最多占满 */
    width: number;
    motdDefault?: MotdDefault;
    /** 按游戏的查看页显示：showinfo 链接和正文同色 */
    asViewed?: boolean;
    /** `compact` 少几个按钮，放在弹窗里；`readonly` 只显示，不能改 */
    mode?: 'full' | 'compact' | 'readonly';
  }>(),
  { motdDefault: 'white', mode: 'full' },
);
const emit = defineEmits<{ change: [text: EveText]; dropped: [formats: DroppedFormat[]] }>();

const { t, locale } = useI18n();
const number = (value: number) => value.toLocaleString(locale.value);
const spec = computed(() => useSpec(props.use));

const FLAG_BUTTONS = [
  ['bold', 'B'],
  ['italic', 'I'],
  ['underline', 'U'],
] as const;

const place = ref<HTMLElement>();
let view: EditorView | undefined;
const state = shallowRef<EditorState>();
const text = shallowRef(props.initial);
const markup = computed(() => markupFor(text.value, props.use, props.motdDefault));
const unformatted = computed(() => isUnformatted(text.value));
const hasSelection = computed(() => !!state.value && !state.value.selection.empty);
const current = computed(() =>
  state.value ? currentStyle(state.value) : { style: {}, mixed: { size: false, color: false } },
);
const canUndo = computed(() => !!state.value && undoDepth(state.value) > 0);
const canRedo = computed(() => !!state.value && redoDepth(state.value) > 0);

onMounted(() => {
  view = createEditor(place.value!, {
    text: props.initial,
    label: t('eveText.content'),
    readonly: props.mode === 'readonly',
    onChange(next, docChanged) {
      state.value = next;
      if (!docChanged) return;
      text.value = fromDocument(next.doc);
      emit('change', text.value);
    },
    onDropped: ({ dropped }) => dropped.length && emit('dropped', dropped),
  });
  state.value = view.state;
  void loadFonts();
});
onBeforeUnmount(() => view?.destroy());

/** 执行一个编辑动作，然后回到编辑区 */
function run(make: (state: EditorState) => Transaction) {
  if (!view) return;
  view.dispatch(make(view.state));
  view.focus();
}
function command(action: Command) {
  if (!view) return;
  action(view.state, view.dispatch);
  view.focus();
}

defineExpose({
  /** 换掉全部内容，可以撤销 */
  replace: (next: EveText) => run((s) => replaceDocument(s, next).scrollIntoView()),
  focus: () => view?.focus(),
  /** 选中的文字，跨行时带换行符；没有选中时为空 */
  selectedText: () => {
    if (!state.value) return '';
    const { from, to } = state.value.selection;
    return state.value.doc.textBetween(from, to, '\n');
  },
  /** 插入游戏内链接，按类型上色 */
  insertLink: (next: EveLink) =>
    run((s) => insertLink(s, { ...next, color: linkColor(next.href) }).scrollIntoView()),
});

const open = reactive({ color: false, link: false, gradient: false, align: false });

// ---------- 字号和颜色 ----------

const SIZES = [8, 10, 11, 12, 13, 14, 15, 16, 18, 24, 30, 36];
const sizeOptions = computed(() => {
  const size = current.value.style.size;
  const all = size && !SIZES.includes(size) ? [...SIZES, size].sort((a, b) => a - b) : SIZES;
  return all.map((value) => ({ label: String(value), value }));
});
const MAX_SIZE = 200;
const toSize = (value: unknown) => {
  const size = Math.round(Number(value));
  return size >= 1 && size <= MAX_SIZE ? size : undefined;
};
const createSize = (label: string) => {
  const size = toSize(label) ?? DEFAULT_FONT.size;
  return { label: String(size), value: size };
};
function pickSize(value: unknown) {
  const size = toSize(value);
  if (size) run((s) => setFont(s, { size }));
}

/** 色块按默认颜色显示没有指定的字 */
const chip = computed(() => {
  if (current.value.mixed.color) {
    return 'linear-gradient(135deg, #f33 0 33%, #3c3 33% 66%, #39f 66%)';
  }
  const pink = spec.value.motd && (unformatted.value || props.motdDefault === 'pink');
  return cssColor(current.value.style.color ?? (pink ? MOTD_PINK : DEFAULT_FONT.color));
});
function pickColor(color: string | null) {
  open.color = false;
  run((s) => setFont(s, { color }));
}

// ---------- 链接 ----------

const link = computed(() => (state.value ? linkRange(state.value) : { from: 0, to: 0 }));
const isWeb = computed(() => !!outboundHref(link.value.href));
const linkDraft = reactive({ url: '', text: '' });
watch(
  () => open.link,
  (shown) => {
    if (!shown || !state.value) return;
    const { from, to, href } = link.value;
    linkDraft.url = href ?? '';
    linkDraft.text = state.value.doc.textBetween(from, to, '\n');
  },
);
const linkUrl = computed(() => {
  const raw = linkDraft.url.trim();
  if (!raw) return undefined;
  return outboundHref(/^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`);
});
function applyLink() {
  const href = linkUrl.value;
  if (!href) return;
  open.link = false;
  run((s) => setLink(s, { href, text: linkDraft.text || href, color: URL_COLOR }));
}
function dropLink() {
  open.link = false;
  run(removeLink);
}

// ---------- 渐变、列对齐 ----------

const ENDS = ['from', 'to'] as const;
const gradientEnd = ref<(typeof ENDS)[number]>('from');
const gradient = reactive({ from: '#ff00ffff', to: '#ffff00ff' });
const ramp = computed(
  () => `linear-gradient(to right, ${cssColor(gradient.from)}, ${cssColor(gradient.to)})`,
);
const gradientChange = (s: EditorState) =>
  rewriteLines(s, (lines) => gradientLines(lines, gradient.from, gradient.to));
const gradientCost = computed(() => {
  if (!open.gradient || !state.value || !hasSelection.value) return 0;
  const after = markupFor(
    fromDocument(gradientChange(state.value).doc),
    props.use,
    props.motdDefault,
  );
  return markupLength(after) - markupLength(markup.value);
});
function applyGradient() {
  open.gradient = false;
  rememberColor(gradient.from);
  rememberColor(gradient.to);
  run(gradientChange);
}

const rightFirst = ref(false);
async function applyAlign() {
  open.align = false;
  await loadFonts();
  run((s) => rewriteLines(s, (lines) => alignColumns(lines, measureText, rightFirst.value), true));
}

// ---------- 压缩 ----------

const small = computed(() => minifyText(text.value, props.use, props.motdDefault));
/** 只少了行尾的空格，光标和选中的位置大致照旧 */
function minify() {
  const { text: next } = small.value;
  run((s) => {
    // 单独算一步撤销，不和刚打的字并在一起
    const tr = closeHistory(replaceDocument(s, next));
    const at = (pos: number) => tr.doc.resolve(Math.min(pos, tr.doc.content.size));
    return tr.setSelection(TextSelection.between(at(s.selection.anchor), at(s.selection.head)));
  });
}

// ---------- 查找替换 ----------

const finding = ref(false);
const query = ref('');
const replacement = ref('');
const matchCase = ref(false);
const at = ref(0);
const doc = computed(() => state.value?.doc);
/** 没在查找时总是同一个空数组：否则每打一个字都多更新一次，会把刚移动的光标拉回去 */
const NONE: Match[] = [];
const matches = computed(() =>
  finding.value && query.value && doc.value
    ? findMatches(doc.value, query.value, matchCase.value)
    : NONE,
);
watch([matches, at], () => {
  if (at.value >= matches.value.length) at.value = 0;
  // 组字时不动文档的显示，免得打断输入法
  if (!view || view.composing) return;
  view.dispatch(view.state.tr.setMeta(extraKey, { matches: matches.value, current: at.value }));
});
function step(by: number) {
  const { length } = matches.value;
  if (!length || !view) return;
  at.value = (at.value + by + length) % length;
  const { from, to } = matches.value[at.value]!;
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)).scrollIntoView(),
  );
}
function replaceOne() {
  const match = matches.value[at.value];
  if (match) view?.dispatch(replaceMatches(view.state, [match], replacement.value));
}
function replaceAll() {
  view?.dispatch(replaceMatches(view.state, matches.value, replacement.value));
}

// ---------- 源码 ----------

const sourceId = useId();
const showSource = ref(false);
const source = ref(markup.value);
let fromSource = false;
// 在源码里打字时保留原样，不边打边改写
watch(markup, (next) => {
  if (!fromSource) source.value = next;
  fromSource = false;
});
function onSource(event: Event) {
  source.value = (event.target as HTMLTextAreaElement).value;
  if (!view) return;
  const parsed = readMarkup(source.value);
  if (toDocument(parsed.text).eq(view.state.doc)) return;
  const before = markup.value;
  fromSource = true;
  view.dispatch(replaceDocument(view.state, parsed.text));
  if (markup.value === before) fromSource = false;
  if (parsed.dropped.length) emit('dropped', parsed.dropped);
}
</script>

<style>
/* 中日韩文字在游戏里加粗也看不出变化：只声明常规粗细，下面的 font-synthesis-weight 不让浏览器自己加粗 */
@font-face {
  font-family: 'EVE Text CJK';
  src:
    local('Noto Sans CJK SC'), local('NotoSansCJKsc-Regular'), local('Noto Sans SC'),
    local('Source Han Sans SC'), local('Microsoft YaHei'), local('PingFangSC-Regular'),
    local('PingFang SC'), local('Hiragino Sans GB'), local('Meiryo'), local('Malgun Gothic');
  font-weight: 400;
}

.et-content {
  min-height: inherit;
  padding: 10px 12px;
  outline: none;
  /* 截图里 15 号字的行距约 1.45 倍 */
  line-height: 1.45;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  white-space: break-spaces;
  font-variant-ligatures: none;
  font-synthesis-weight: none;
  caret-color: #fff;
}
.et-content p {
  margin: 0;
}
.et-content ::selection {
  background: rgb(85 183 212 / 35%);
  color: currentcolor;
}
.et-bold,
/* 客户端把链接里的西文画成粗体，原文没有 <b> */
.et-link {
  font-weight: bold;
}
.et-italic {
  font-style: italic;
}
.et-underline {
  text-decoration: underline;
}
.as-viewed .et-showinfo,
.as-viewed .et-showinfo * {
  color: color-mix(in var(--et-mix), #fff 74.9%, var(--et-bg)) !important;
}
.et-match {
  background: rgb(215 163 74 / 30%);
}
.et-match-current {
  background: rgb(215 163 74 / 65%);
}
.et-selected {
  background: rgb(85 183 212 / 30%);
}
.et-pop {
  max-width: calc(100vw - 24px);
  max-height: min(70vh, 640px);
}
</style>

<style scoped>
.eve-text-editor {
  display: grid;
  gap: var(--s4);
  min-width: 0;
}
.tools,
.find {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2);
}
.divider {
  width: 1px;
  height: 18px;
  margin: 0 var(--s2);
  background: var(--line);
}
.sign-bold {
  font-weight: bold;
}
.sign-italic {
  font-style: italic;
}
.sign-underline {
  text-decoration: underline;
}
.color-chip {
  width: 16px;
  height: 16px;
  border: 1px solid var(--line-strong);
}
.size {
  width: 78px;
}
.minify {
  display: inline-flex;
  align-items: center;
}
.saves {
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}
.find .n-input {
  width: 160px;
}
.found {
  min-width: 4em;
  color: var(--muted);
  font-size: var(--t-sm);
  text-align: center;
}
.stage {
  overflow: auto;
  border: 1px solid var(--line);
  background: var(--et-bg);
  color: color-mix(in var(--et-mix), #fff 74.9%, var(--et-bg));
}
.stage.pink {
  color: #a94a4a;
}
.paper {
  /* 放在弹窗里时由外层改小 */
  min-height: var(--et-min-height, 320px);
  max-width: 100%;
  border-right: 1px dashed var(--line-soft);
}
.source {
  display: grid;
  gap: var(--s2);
}
.source label {
  color: var(--muted);
  font-size: var(--t-sm);
}
.source textarea {
  width: 100%;
  resize: vertical;
  padding: var(--s4);
  border: 1px solid var(--line);
  background: var(--panel-inset);
  color: var(--text);
  font-family: var(--font-mono);
  font-size: var(--t-sm);
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.pop {
  display: grid;
  gap: var(--s4);
  width: 240px;
}
.pop label {
  display: grid;
  gap: var(--s2);
  font-size: var(--t-sm);
}
.pop code {
  overflow-wrap: anywhere;
}
.fine {
  margin: 0;
  color: var(--muted);
  font-size: var(--t-sm);
}
.ends {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--s2);
}
.ends button {
  display: flex;
  align-items: center;
  gap: var(--s3);
  padding: var(--s2) var(--s3);
  border: 1px solid var(--line);
  background: none;
  color: var(--text);
  font: inherit;
  font-size: var(--t-sm);
  cursor: pointer;
}
.ends button.on {
  border-color: var(--accent);
}
.ends span {
  width: 14px;
  height: 14px;
}
.ramp {
  height: 8px;
}
</style>
