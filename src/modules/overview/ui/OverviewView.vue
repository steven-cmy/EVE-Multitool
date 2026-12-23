<template>
  <section class="panel" :class="{ 'page-fill tall': fill }">
    <header class="panel-head">
      <span class="panel-kicker">{{ $t('overview.kicker') }}</span>
      <h1>{{ $t('overview.title') }}</h1>
    </header>
    <div class="panel-body body" @dragover.prevent @drop.prevent="onDrop">
      <div class="top">
        <div class="toolbar">
          <n-button size="small" type="primary" @click="importFile">{{
            $t('overview.import')
          }}</n-button>
          <input
            ref="picker"
            type="file"
            accept=".yaml,.yml"
            class="file"
            :aria-label="$t('overview.import')"
            @change="onPick"
          />
          <n-button size="small" :disabled="!groups.groups.value.length" @click="startNew">{{
            $t('overview.new')
          }}</n-button>
          <template v-if="profile">
            <n-button size="small" :disabled="!canUndo" @click="undo">{{
              $t('overview.undo')
            }}</n-button>
            <n-button size="small" :disabled="!canRedo" @click="redo">{{
              $t('overview.redo')
            }}</n-button>
            <span class="spacer"></span>
            <n-input
              v-model:value="fileName"
              size="small"
              class="file-name"
              :aria-label="$t('overview.fileName')"
            >
              <template #suffix>.yaml</template>
            </n-input>
            <n-button
              v-if="disk.name.value"
              size="small"
              class="save"
              type="primary"
              :disabled="!disk.dirty.value"
              @click="save()"
              >{{ $t('overview.save', { name: disk.name.value }) }}</n-button
            >
            <n-button
              size="small"
              :type="disk.name.value ? 'default' : 'primary'"
              @click="download"
              >{{ $t('overview.export') }}</n-button
            >
          </template>
        </div>

        <n-alert v-if="problem" type="error" closable @close="problem = ''">{{ problem }}</n-alert>

        <n-alert v-if="conflict" type="warning" closable @close="conflict = false">
          {{ $t('overview.saveChanged', { name: disk.name.value }) }}
          <n-button size="tiny" @click="save(true)">{{ $t('overview.saveAnyway') }}</n-button>
        </n-alert>
      </div>
      <n-modal
        preset="dialog"
        type="warning"
        :show="replacing !== undefined"
        :title="$t('overview.discard.title')"
        :content="$t('overview.discard.text')"
        :positive-text="$t('overview.discard.ok')"
        :negative-text="$t('overview.discard.cancel')"
        @positive-click="replacing?.()"
        @update:show="replacing = undefined"
      />

      <div v-if="!profile" class="intro">
        <p>{{ $t('overview.intro') }}</p>
        <ol>
          <li>{{ $t('overview.step1') }}</li>
          <li>{{ $t('overview.step2') }}</li>
          <li>{{ $t('overview.step3') }}</li>
        </ol>
        <p class="hint">{{ $t('overview.privacy') }}</p>
      </div>

      <div v-else class="columns">
        <div class="edit">
          <n-tabs v-model:value="section" size="small" type="line">
            <n-tab-pane name="tabs" :tab="$t('overview.section.tabs')">
              <TabsEditor
                :profile="profile"
                :active="active"
                :edit="edit"
                :show-all="showAll"
                @activate="activate"
              />
            </n-tab-pane>
            <n-tab-pane name="presets" :tab="$t('overview.section.presets')">
              <PresetEditor
                :profile="profile"
                :selected-name="presetName"
                :edit="edit"
                :groups="groups"
                @select="presetName = $event"
              />
            </n-tab-pane>
            <n-tab-pane name="appearance" :tab="$t('overview.section.appearance')">
              <AppearanceEditor :profile="profile" :edit="edit" />
            </n-tab-pane>
            <n-tab-pane name="labels" :tab="$t('overview.section.labels')">
              <LabelsEditor :profile="profile" :edit="edit" />
            </n-tab-pane>
            <n-tab-pane name="columns" :tab="$t('overview.section.columns')">
              <ColumnsEditor :profile="profile" :active="active" :edit="edit" />
            </n-tab-pane>
            <n-tab-pane name="options" :tab="$t('overview.section.options')">
              <OptionsEditor :profile="profile" :edit="edit" />
            </n-tab-pane>
          </n-tabs>
          <p class="hint">{{ $t('overview.step3') }} {{ $t('overview.privacy') }}</p>
        </div>
        <PreviewPanel
          :profile="profile"
          :active="active"
          :groups="groups"
          :show-all="showAll"
          :fill="fill"
          @activate="activate"
        />
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { OverviewError, parseProfile, serializeProfile } from '@/modules/overview/domain/profile';
import { buildStarter } from '@/modules/overview/domain/starter';
import AppearanceEditor from './AppearanceEditor.vue';
import ColumnsEditor from './ColumnsEditor.vue';
import LabelsEditor from './LabelsEditor.vue';
import OptionsEditor from './OptionsEditor.vue';
import PresetEditor from './PresetEditor.vue';
import PreviewPanel from './PreviewPanel.vue';
import TabsEditor from './TabsEditor.vue';
import { canSaveInPlace } from './filePicker';
import { useDiskFile } from './useDiskFile';
import { useEditor } from './useEditor';
import { useGroups } from './useGroups';
import { useShowAll } from './useShowAll';

const { t } = useI18n();
const { profile, fileName, open, settle, unsaved, edit, undo, redo, canUndo, canRedo } =
  useEditor();
const disk = useDiskFile(profile);
const groups = useGroups();
const showAll = useShowAll(profile, edit);

const section = ref('tabs');
const picker = ref<HTMLInputElement>();
const problem = ref('');
/** 要保存时发现文件在外面被改过，等用户决定 */
const conflict = ref(false);

/** 两栏时占满一屏，左边的设置自己滚动；窄屏上下排列，整页滚动 */
const wide = ref(false);
const fill = computed(() => wide.value && profile.value !== undefined);
const media = window.matchMedia?.('(min-width: 1101px)');
const onWidth = () => (wide.value = media?.matches ?? false);
onMounted(() => {
  onWidth();
  media?.addEventListener('change', onWidth);
});
onBeforeUnmount(() => media?.removeEventListener('change', onWidth));

/** 等用户确认的替换。打开别的配置会连撤销记录一起清掉，有没保存的改动时先问 */
const replacing = shallowRef<() => void>();
function replace(run: () => void) {
  if (unsaved.value) replacing.value = run;
  else run();
}

const wantedTab = ref(0);
// 撤销可能让标签页变少，序号要跟着收回来
const active = computed(() =>
  Math.max(0, Math.min(wantedTab.value, (profile.value?.tabs.length ?? 1) - 1)),
);
const presetName = ref<string>();

/** 切换标签页时，预设编辑器也跳到它用的预设 */
function activate(index: number) {
  wantedTab.value = index;
  const name = profile.value?.tabs[index]?.overview;
  if (name && profile.value?.presets.some((preset) => preset.name === name))
    presetName.value = name;
}

/** 总览文件通常几十 KB；明显过大的不读，免得卡死页面 */
const MAX_BYTES = 5_000_000;

/** 有 handle 时，之后可以直接保存回这个文件 */
async function read(file: File | undefined, handle?: FileSystemFileHandle) {
  if (!file) return;
  problem.value = '';
  if (file.size > MAX_BYTES) {
    problem.value = t('overview.error.tooLarge');
    return;
  }
  try {
    const text = await file.text();
    // 先确认读得懂，再问要不要替换
    const next = parseProfile(text);
    replace(() => {
      conflict.value = false;
      open(next, file.name.replace(/\.ya?ml$/i, ''));
      disk.bind(handle, text);
      activate(0);
    });
  } catch (error) {
    problem.value =
      error instanceof OverviewError
        ? t(`overview.error.${error.code}`, { detail: error.detail })
        : t('overview.error.syntax', { detail: String(error) });
  }
}
function onPick(event: Event) {
  const input = event.target as HTMLInputElement;
  void read(input.files?.[0]);
  // 清空，才能再次选同一个文件
  input.value = '';
}
async function importFile() {
  if (!canSaveInPlace()) {
    picker.value?.click();
    return;
  }
  try {
    const handle = await disk.pick();
    if (handle) await read(await handle.getFile(), handle);
  } catch (error) {
    console.warn('[overview] file picker failed:', error);
    picker.value?.click();
  }
}
async function onDrop(event: DragEvent) {
  const file = event.dataTransfer?.files[0];
  const item = event.dataTransfer?.items[0] as
    | (DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> })
    | undefined;
  // 要在事件处理的同一轮里取，之后 dataTransfer 就清空了
  const handle = await item?.getAsFileSystemHandle?.().catch(() => null);
  await read(file, handle?.kind === 'file' ? (handle as FileSystemFileHandle) : undefined);
}

async function save(force = false) {
  problem.value = '';
  conflict.value = false;
  const current = profile.value;
  const result = await disk.save(force);
  if (result === 'saved' && current) settle(current);
  else if (result === 'changed') conflict.value = true;
  else if (result !== 'saved')
    problem.value = t(`overview.error.${result}`, { name: disk.name.value ?? '' });
}

const startNew = () => replace(openStarter);
function openStarter() {
  problem.value = '';
  conflict.value = false;
  open(
    buildStarter(groups.groups.value, {
      all: t('overview.starter.all'),
      ships: t('overview.starter.ships'),
      pve: t('overview.starter.pve'),
      travel: t('overview.starter.travel'),
      mining: t('overview.starter.mining'),
    }),
    'overview',
  );
  disk.bind(undefined);
  activate(0);
}

function download() {
  if (!profile.value) return;
  const blob = new Blob([serializeProfile(profile.value)], { type: 'text/yaml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${fileName.value.replace(/[\\/:*?"<>|]/g, '_').trim() || 'overview'}.yaml`;
  link.click();
  URL.revokeObjectURL(url);
  settle(profile.value);
}
</script>

<style scoped>
.body {
  display: grid;
  gap: var(--s6);
}
.top {
  display: grid;
  gap: var(--s4);
}
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s4);
}
/* 文件名保持原来的大小写 */
.save {
  text-transform: none;
}
.spacer {
  flex: 1;
}
.file {
  display: none;
}
.file-name {
  width: 220px;
}
.columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--s8);
}
.edit {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  gap: var(--s4);
  min-width: 0;
}
/* 占满一屏：预览撑满高度，设置在标签页下面自己滚动 */
.page-fill,
.page-fill .edit {
  display: flex;
  flex-direction: column;
}
/* 预览从标题栏下面一直到底，工具栏只占左边 */
.page-fill .body {
  flex: 1;
  grid-template: auto minmax(0, 1fr) / minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--s4) var(--s8);
  min-height: 0;
}
.page-fill .columns {
  display: contents;
}
.page-fill .columns > :last-child {
  grid-area: 1 / 2 / 3 / 3;
}
.page-fill .edit {
  min-height: 0;
}
.page-fill .edit > :deep(.n-tabs) {
  flex: 1;
  min-height: 0;
}
.page-fill .edit > :deep(.n-tabs > .n-tab-pane) {
  flex: 1;
  min-height: 0;
  padding-right: var(--s4);
  overflow-y: auto;
}
.hint {
  margin: 0;
  color: var(--muted);
  font-size: var(--t-sm);
}
@media (max-width: 1100px) {
  .columns {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

<style>
/* 色标和背景的闪烁，编辑器和预览共用；和客户端一样是渐隐渐现，不是一亮一灭 */
.overview-blink {
  animation: overview-blink 0.375s ease-in-out infinite alternate;
}
@keyframes overview-blink {
  to {
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .overview-blink {
    animation: none;
  }
}
</style>
