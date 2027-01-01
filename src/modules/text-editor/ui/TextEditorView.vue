<template>
  <section class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ $t('textEditor.kicker') }}</span>
      <h1>{{ $t('textEditor.title') }}</h1>
    </header>
    <div class="panel-body body">
      <div class="row">
        <label class="field use"
          >{{ $t('textEditor.use')
          }}<n-select v-model:value="draft.use" size="small" :options="useOptions"
        /></label>
        <label class="field width"
          >{{ $t('textEditor.width')
          }}<n-input-number
            v-model:value="width"
            size="small"
            :min="200"
            :max="1600"
            :step="10"
            @blur="width ??= spec.width"
        /></label>
        <div v-if="spec.motd" class="field">
          <span>{{ $t('textEditor.motdDefault') }}</span>
          <n-radio-group v-model:value="draft.motdDefault" size="small">
            <n-radio-button value="white">{{ $t('textEditor.motdWhite') }}</n-radio-button>
            <n-radio-button value="pink">{{ $t('textEditor.motdPink') }}</n-radio-button>
          </n-radio-group>
        </div>
        <div v-if="spec.viewPage" class="field">
          <span>{{ $t('textEditor.view') }}</span>
          <n-radio-group v-model:value="asViewed" size="small">
            <n-radio-button :value="false">{{ $t('textEditor.viewEdit') }}</n-radio-button>
            <n-radio-button :value="true">{{ $t('textEditor.viewPage') }}</n-radio-button>
          </n-radio-group>
        </div>
        <span class="spacer"></span>
        <n-popover
          v-model:show="draftsOpen"
          trigger="click"
          placement="bottom-end"
          scrollable
          class="drafts-pop"
        >
          <template #trigger>
            <n-button size="small">{{
              $t('textEditor.drafts', { count: drafts.length })
            }}</n-button>
          </template>
          <div class="drafts">
            <p class="fine">{{ $t('textEditor.draftsLocal') }}</p>
            <div
              v-for="item in drafts"
              :key="item.id"
              class="draft"
              :class="{ on: item.id === draft.id }"
            >
              <button type="button" @click="openDraft(item.id)">
                <b>{{ titleOf(item) }}</b>
                <small>{{ $t(`eveText.use.${item.use}`) }} · {{ when(item.updated) }}</small>
              </button>
              <n-popconfirm @positive-click="removeDraft(item.id)">
                <template #trigger>
                  <n-button size="tiny" quaternary>{{ $t('textEditor.delete') }}</n-button>
                </template>
                {{ $t('textEditor.deleteAsk') }}
              </n-popconfirm>
            </div>
          </div>
        </n-popover>
        <n-button size="small" @click="startBlank">{{ $t('textEditor.newDraft') }}</n-button>
      </div>

      <div class="row">
        <form class="load" @submit.prevent="load">
          <n-input
            v-model:value="who"
            size="small"
            :placeholder="$t('textEditor.who')"
            :input-props="{ 'aria-label': $t('textEditor.who') }"
          />
          <n-button size="small" attr-type="submit" :loading="loading" :disabled="!who.trim()">{{
            $t('textEditor.load')
          }}</n-button>
        </form>
        <n-dropdown trigger="click" :options="templateOptions" @select="applyTemplate">
          <n-button size="small">{{ $t('textEditor.templates') }}</n-button>
        </n-dropdown>
        <span class="spacer"></span>
        <n-input
          v-model:value="draft.name"
          class="name"
          size="small"
          :placeholder="$t('textEditor.name')"
          :input-props="{ 'aria-label': $t('textEditor.name') }"
        />
      </div>
      <p class="fine">
        {{ $t('textEditor.loadShort') }}
        <HelpHint :label="$t('help.about')">{{ $t('textEditor.loadNote') }}</HelpHint>
      </p>

      <EveTextEditor
        :key="editorKey"
        ref="editor"
        v-model:short="draft.short"
        :initial="draft.text"
        :use="draft.use"
        :width="width ?? spec.width"
        :motd-default="draft.motdDefault"
        :as-viewed="!!spec.viewPage && asViewed"
        @change="(text) => (draft.text = text)"
        @dropped="onDropped"
      >
        <template #links>
          <ToolButton :label="$t('textEditor.links.title')" @click="openLinks">{{
            $t('textEditor.links.button')
          }}</ToolButton>
        </template>
      </EveTextEditor>
      <LinkDialog
        v-model:show="linking"
        :selected="selected"
        @insert="(link) => editor?.insertLink(link)"
        @closed="editor?.focus()"
      />

      <div class="row foot">
        <div class="counts" :class="{ over }" role="status">
          <b>{{ $t('textEditor.count', { used: number(used), limit: number(spec.limit) }) }}</b>
          <span>{{ $t('textEditor.visible', { count: number(visible) }) }}</span>
          <span v-if="over">{{ $t('textEditor.over', { count: number(used - spec.limit) }) }}</span>
          <span v-else-if="spec.limitKind !== 'exact'" class="fine">{{
            $t(`textEditor.limit.${spec.limitKind}`, { limit: number(spec.limit) })
          }}</span>
        </div>
        <span class="spacer"></span>
        <n-button v-if="sendable" :disabled="empty" @click="openSend()">{{
          $t(`textEditor.send.button.${sendable}`)
        }}</n-button>
        <n-button v-if="wayBack" type="primary" @click="bringBack">{{
          $t('textEditor.send.bringBack')
        }}</n-button>
        <n-button :type="wayBack ? 'default' : 'primary'" :disabled="empty" @click="copy">{{
          $t('textEditor.copy')
        }}</n-button>
      </div>
      <p class="fine">{{ $t(`textEditor.where.${draft.use}`) }}</p>
      <p class="fine">
        {{ $t('help.about') }}
        <HelpHint :label="$t('help.about')">{{ $t('textEditor.about') }}</HelpHint>
      </p>
    </div>

    <component
      :is="sendable === 'mail' ? MailDialog : FleetMotdDialog"
      v-if="sending && sendable"
      show
      :text="draft.text"
      :markup="markup"
      :motd-default="sendable === 'mail' ? undefined : draft.motdDefault"
      :form="sendForm"
      @update:show="sending = false"
      @done="(text: string) => (notice = text)"
    />

    <n-modal
      preset="dialog"
      type="warning"
      :show="!!incoming"
      :title="$t('textEditor.replaceTitle')"
      @update:show="incoming = undefined"
    >
      {{ $t('textEditor.replaceText') }}
      <template #action>
        <n-button size="small" @click="incoming = undefined">{{
          $t('textEditor.cancel')
        }}</n-button>
        <n-button size="small" @click="take(false)">{{ $t('textEditor.replaceHere') }}</n-button>
        <n-button size="small" type="primary" @click="take(true)">{{
          $t('textEditor.replaceNew')
        }}</n-button>
      </template>
    </n-modal>
    <n-modal
      preset="dialog"
      :show="!!choices"
      :title="$t('textEditor.chooseTitle')"
      @update:show="choices = undefined"
    >
      <template #action>
        <n-button v-for="item in choices" :key="item.id" size="small" @click="choose(item)">{{
          $t(`textEditor.kind.${item.kind}`, { name: item.name })
        }}</n-button>
      </template>
    </n-modal>
    <FloatingNotice v-if="notice" @close="notice = ''">{{ notice }}</FloatingNotice>
  </section>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, onBeforeUnmount, onMounted, ref, shallowReactive, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { useAuthResume } from '@/core/sso/authPrompt';
import { IntelError } from '@/modules/intel';
import { copyText } from '@/shared/copyText';
import EveTextEditor from '@/shared/eve-text/EveTextEditor.vue';
import {
  DEFAULT_FONT,
  markupLength,
  visibleLength,
  type DroppedFormat,
  type EveText,
} from '@/shared/eve-text/format';
import ToolButton from '@/shared/eve-text/ToolButton.vue';
import { returnText, takeTextForEditor } from '@/shared/eve-text/handoff';
import { loadFonts, measureText } from '@/shared/eve-text/measure';
import { outputFor } from '@/shared/eve-text/minify';
import { markupUnlessSame, useIds, useSpec, type UseId } from '@/shared/eve-text/uses';
import { readMarkup } from '@/shared/eve-text/view';
import FloatingNotice from '@/shared/ui/FloatingNotice.vue';
import {
  deleteDraft,
  listDrafts,
  newDraft,
  readDraft,
  rememberCurrent,
  saveDraft,
  startingDraft,
  type Draft,
} from '../domain/drafts';
import { findDescriptions, type Found } from '../domain/load';
import { buildTemplate, templateIds, templateUse, type TemplateId } from '../domain/templates';
import { forgetOrigin, readOrigin, saveOrigin } from '../domain/origin';
import FleetMotdDialog from './FleetMotdDialog.vue';
import LinkDialog from './LinkDialog.vue';
import MailDialog, { type MailForm } from './MailDialog.vue';
import { SEND_RESUME } from './useSend';

const { t, locale } = useI18n();
const number = (value: number) => value.toLocaleString(locale.value);
const when = (time: number) =>
  new Date(time).toLocaleString(locale.value, { dateStyle: 'short', timeStyle: 'short' });

const blank = (): EveText => ({ lines: [{ runs: [] }], base: DEFAULT_FONT });
const notice = ref('');

// ---------- 草稿 ----------

/** 正文整份替换，不深入监听 */
const draft = shallowReactive<Draft>(startingDraft() ?? newDraft('bio', blank()));
const drafts = shallowRef(listDrafts());
const draftsOpen = ref(false);
const editor = ref<InstanceType<typeof EveTextEditor>>();
/** 换一份草稿时重建编辑器；另存成新的一份时不重建，免得丢掉光标 */
const editorKey = ref(0);

const empty = computed(() => draft.text.lines.every(({ runs }) => !runs.length));
const firstWords = ({ text }: Draft) =>
  text.lines
    .map(({ runs }) =>
      runs
        .map((run) => run.text)
        .join('')
        .trim(),
    )
    .find(Boolean)
    ?.slice(0, 40);
const titleOf = (item: Draft) => item.name || firstWords(item) || t('textEditor.untitled');

/** 这份草稿是从哪个页面带来的 */
const origin = shallowRef(readOrigin());
function keepOrigin(next: typeof origin.value) {
  origin.value = next;
  if (next) saveOrigin(next);
  else forgetOrigin();
}

const SAVE_DELAY = 400;
let timer: ReturnType<typeof setTimeout> | undefined;
let dirty = false;
/** 正在换成另一份草稿，不算改动 */
let switching = false;
function save() {
  clearTimeout(timer);
  if (!dirty) return;
  dirty = false;
  // 还没写过东西的空白页不占一份草稿
  if (!draft.rev && empty.value && !draft.name) return;
  const result = saveDraft({ ...draft });
  if (result.kind === 'failed') {
    dirty = true;
    notice.value = t('textEditor.saveFailed');
    return;
  }
  // 另存成新的一份时，“带回”跟着正在写的这份走
  if (origin.value?.draftId === draft.id) keepOrigin({ ...origin.value, draftId: result.draft.id });
  draft.id = result.draft.id;
  draft.rev = result.draft.rev;
  draft.updated = result.draft.updated;
  rememberCurrent(draft.id);
  drafts.value = listDrafts();
  if (result.kind === 'copied') notice.value = t('textEditor.copiedDraft');
}
watch(
  () => [draft.text, draft.name, draft.use, draft.motdDefault, draft.short],
  () => {
    if (switching) return;
    dirty = true;
    clearTimeout(timer);
    timer = setTimeout(save, SAVE_DELAY);
  },
  { flush: 'sync' },
);

function show(next: Draft) {
  save();
  switching = true;
  Object.assign(draft, next);
  switching = false;
  rememberCurrent(next.id);
  editorKey.value++;
  draftsOpen.value = false;
}
const openDraft = (id: string) => {
  const found = readDraft(id);
  if (found) show(found);
  drafts.value = listDrafts();
};
const startBlank = () => show(newDraft(draft.use, blank()));
function removeDraft(id: string) {
  deleteDraft(id);
  if (id === draft.id) {
    dirty = false;
    clearTimeout(timer);
    show(newDraft(draft.use, blank()));
  }
  drafts.value = listDrafts();
}

const onHide = () => document.visibilityState === 'hidden' && save();
const onStorage = () => (drafts.value = listDrafts());
onMounted(() => {
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', save);
  window.addEventListener('storage', onStorage);
});
onBeforeUnmount(() => {
  save();
  document.removeEventListener('visibilitychange', onHide);
  window.removeEventListener('pagehide', save);
  window.removeEventListener('storage', onStorage);
});

// ---------- 游戏内链接 ----------

const linking = ref(false);
/** 打开对话框时选中的文字 */
const selected = ref('');
function openLinks() {
  selected.value = editor.value?.selectedText() ?? '';
  linking.value = true;
}

// ---------- 用途和预览 ----------

const useOptions = computed(() =>
  useIds.map((value) => ({ value, label: t(`eveText.use.${value}`) })),
);
const spec = computed(() => useSpec(draft.use));
const width = ref<number | null>(spec.value.width);
watch(
  () => draft.use,
  () => (width.value = spec.value.width),
);
const asViewed = ref(false);

const markup = computed(() => outputFor(draft.text, draft.use, draft.motdDefault, draft.short));
const used = computed(() => (empty.value ? 0 : markupLength(markup.value)));
const visible = computed(() => visibleLength(draft.text));
const over = computed(() => used.value > spec.value.limit);

async function copy() {
  const done = await copyText(markup.value);
  if (!done) notice.value = t('textEditor.copyFailed');
  else if (over.value) notice.value = t('textEditor.copiedOver');
  else notice.value = t('textEditor.copied');
}

/** 游戏不保留的格式，每打开一份只提示一次 */
let told = -1;
function onDropped(formats: DroppedFormat[]) {
  if (told === editorKey.value) return;
  told = editorKey.value;
  notice.value = t('textEditor.dropped', {
    formats: formats
      .map((format) => t(`textEditor.droppedFormat.${format}`))
      .join(t('textEditor.separator')),
  });
}

// ---------- 写进游戏 ----------

const sendable = computed(() =>
  draft.use === 'mail' ? 'mail' : draft.use === 'fleetMotd' ? 'fleet' : undefined,
);
const sending = ref(false);
const sendForm = shallowRef<MailForm>();
function openSend(form?: MailForm) {
  sendForm.value = form;
  sending.value = true;
}
useAuthResume<MailForm>(SEND_RESUME, openSend, () => !!sendable.value && !empty.value);

// ---------- 从别的页面带来的文字 ----------

const router = useRouter();
const wayBack = computed(() => (origin.value?.draftId === draft.id ? origin.value : undefined));
function bringBack() {
  const from = wayBack.value;
  if (!from) return;
  save();
  keepOrigin(undefined);
  void returnText(
    router,
    from.back,
    draft.short ? markup.value : markupUnlessSame(from.markup, draft.text, from.use),
  );
}
onMounted(() => {
  const arrived = takeTextForEditor();
  if (!arrived) return;
  const { text, dropped } = readMarkup(arrived.markup);
  // 总是另建一份，不动正在写的
  show(newDraft(arrived.use, text));
  draft.name = arrived.name;
  if (arrived.back) {
    keepOrigin({ draftId: draft.id, markup: arrived.markup, use: arrived.use, back: arrived.back });
  }
  // 马上存一次：刷新页面不会丢，也不会跳回上一份草稿
  dirty = true;
  save();
  if (dropped.length) onDropped(dropped);
});

// ---------- 读入和模板 ----------

interface Incoming {
  text: EveText;
  use: UseId;
  name?: string;
  dropped?: DroppedFormat[];
}
/** 当前有内容，等用户决定放哪里 */
const incoming = shallowRef<Incoming>();
const choices = shallowRef<Found[]>();

function receive(next: Incoming) {
  incoming.value = next;
  if (empty.value) take(false);
}
function take(asNew: boolean) {
  const next = incoming.value;
  incoming.value = undefined;
  if (!next) return;
  if (asNew) show(newDraft(next.use, next.text));
  else editor.value?.replace(next.text);
  draft.use = next.use;
  if (next.name && !draft.name) draft.name = next.name;
  if (asNew) draft.text = { ...next.text };
  if (next.dropped?.length) onDropped(next.dropped);
}

const who = ref('');
const loading = ref(false);
async function load() {
  if (loading.value || !who.value.trim()) return;
  loading.value = true;
  try {
    const found = await findDescriptions(who.value);
    if (!found.length) notice.value = t('textEditor.noDescription');
    else if (found.length > 1) choices.value = found;
    else choose(found[0]!);
  } catch (error) {
    notice.value =
      error instanceof IntelError && error.kind === 'notFound'
        ? t('textEditor.notFound')
        : t('textEditor.loadFailed');
  } finally {
    loading.value = false;
  }
}
function choose({ parsed, use, name }: Found) {
  choices.value = undefined;
  if (parsed.text.lines.every(({ runs }) => !runs.length)) {
    notice.value = t('textEditor.emptyDescription', { name });
    return;
  }
  receive({ text: parsed.text, use, name, dropped: parsed.dropped });
}

const templateOptions = computed(() =>
  templateIds.map((key) => ({ key, label: t(`textEditor.template.${key}.label`) })),
);
async function applyTemplate(id: TemplateId) {
  await loadFonts();
  receive({
    text: buildTemplate(id, (key) => t(`textEditor.template.${id}.${key}`), measureText),
    use: templateUse[id],
  });
}
</script>

<style>
.drafts-pop {
  max-width: calc(100vw - 24px);
  max-height: 60vh;
}
</style>

<style scoped>
.body {
  display: grid;
  gap: var(--s6);
}
.row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--s6);
}
.field {
  display: grid;
  gap: var(--s2);
  color: var(--muted);
  font-size: var(--t-sm);
}
.use {
  width: 240px;
}
.width {
  width: 110px;
}
.spacer {
  flex: 1;
}
.load {
  display: flex;
  gap: var(--s4);
  width: 320px;
  max-width: 100%;
}
.name {
  width: 220px;
}
.fine {
  color: var(--muted);
  font-size: var(--t-sm);
}
.foot {
  align-items: center;
}
.counts {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--s2) var(--s6);
}
.counts.over {
  color: var(--danger);
}
.drafts {
  display: grid;
  gap: var(--s2);
  width: 300px;
}
.draft {
  display: flex;
  align-items: center;
  border: 1px solid transparent;
}
.draft.on {
  border-color: var(--accent-dim);
}
.draft button:first-child {
  flex: 1;
  display: grid;
  min-width: 0;
  padding: var(--s3);
  border: 0;
  background: none;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.draft button:first-child:hover {
  background: var(--row-hover);
}
.draft b {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.draft small {
  color: var(--muted);
}
</style>
