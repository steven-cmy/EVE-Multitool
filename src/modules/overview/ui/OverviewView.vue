<template>
  <section class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ $t('overview.kicker') }}</span>
      <h1>{{ $t('overview.title') }}</h1>
    </header>
    <div class="panel-body body" @dragover.prevent @drop.prevent="onDrop">
      <div class="toolbar">
        <n-button size="small" type="primary" @click="picker?.click()">{{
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
          <n-button size="small" type="primary" @click="download">{{
            $t('overview.export')
          }}</n-button>
        </template>
      </div>

      <n-alert v-if="problem" type="error" closable @close="problem = ''">{{ problem }}</n-alert>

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
          </n-tabs>
        </div>
        <PreviewPanel
          :profile="profile"
          :active="active"
          :groups="groups"
          :show-all="showAll"
          @activate="activate"
        />
      </div>
      <p v-if="profile" class="hint">{{ $t('overview.step3') }} {{ $t('overview.privacy') }}</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { OverviewError, serializeProfile } from '@/modules/overview/domain/profile';
import { buildStarter } from '@/modules/overview/domain/starter';
import AppearanceEditor from './AppearanceEditor.vue';
import ColumnsEditor from './ColumnsEditor.vue';
import LabelsEditor from './LabelsEditor.vue';
import PresetEditor from './PresetEditor.vue';
import PreviewPanel from './PreviewPanel.vue';
import TabsEditor from './TabsEditor.vue';
import { useEditor } from './useEditor';
import { useGroups } from './useGroups';
import { useShowAll } from './useShowAll';

const { t } = useI18n();
const { profile, fileName, open, openText, edit, undo, redo, canUndo, canRedo } = useEditor();
const groups = useGroups();
const showAll = useShowAll(profile, edit);

const section = ref('tabs');
const picker = ref<HTMLInputElement>();
const problem = ref('');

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

async function read(file: File | undefined) {
  if (!file) return;
  problem.value = '';
  if (file.size > MAX_BYTES) {
    problem.value = t('overview.error.tooLarge');
    return;
  }
  try {
    openText(await file.text(), file.name.replace(/\.ya?ml$/i, ''));
    activate(0);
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
const onDrop = (event: DragEvent) => void read(event.dataTransfer?.files[0]);

function startNew() {
  problem.value = '';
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
}
</script>

<style scoped>
.body {
  display: grid;
  gap: var(--s6);
}
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s4);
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
  align-items: start;
}
/* 预览跟着滚动，改设置时一直看得到 */
.columns > :last-child {
  position: sticky;
  top: var(--s6);
  max-height: calc(100vh - 2 * var(--s6));
  overflow-y: auto;
}
.edit {
  min-width: 0;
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
  .columns > :last-child {
    position: static;
    max-height: none;
  }
}
</style>

<style>
/* 色标和背景的闪烁，编辑器和预览共用 */
.overview-blink {
  animation: overview-blink 1s steps(2, jump-none) infinite;
}
@keyframes overview-blink {
  to {
    opacity: 0.1;
  }
}
@media (prefers-reduced-motion: reduce) {
  .overview-blink {
    animation: none;
  }
}
</style>
