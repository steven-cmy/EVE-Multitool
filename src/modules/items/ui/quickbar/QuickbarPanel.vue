<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { ChevronDown, ChevronRight, FolderPlus } from '@vicons/tabler';
import { useQuickbarStore } from '@/modules/items/store/QuickbarStore';
import QuickbarImport from './QuickbarImport.vue';
import QuickbarItem from './QuickbarItem.vue';
import { copyMultibuy, sendToAppraisal } from './quickbarExport';

/** 市场快捷栏：和游戏里一样，把常看的物品收在这里，可以建文件夹整理 */
const i18n = useI18n();
const router = useRouter();
const store = useQuickbarStore();

const notice = ref<string>();
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
const flash = (text: string) => {
  notice.value = text;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (notice.value = undefined), 3000);
};
onBeforeUnmount(() => clearTimeout(noticeTimer));
const importing = ref(false);
const importFolder = ref<string>();
const startImport = (folderId?: string) => {
  importFolder.value = folderId;
  importing.value = true;
};
const copy = async (entries: { typeId: number; qty: number }[]) => {
  const ok = await copyMultibuy(entries).catch(() => false);
  flash(i18n.t(ok ? 'quickbar.copied' : entries.length ? 'quickbar.copyFailed' : 'quickbar.nothing'));
};

const editing = ref<string>();
const draft = ref('');
const editor = ref<HTMLInputElement[] | HTMLInputElement>();

const open = (typeId: number) => {
  void router.push({ name: 'types-showinfo', params: { typeid: typeId }, query: { tab: 'market' } });
};

const onFolderMenu = (
  key: string,
  id: string,
  name: string,
  items: { typeId: number; qty: number }[],
) => {
  if (key === 'multibuy') void copy(items);
  else if (key === 'appraise') void sendToAppraisal(items);
  else if (key === 'import') startImport(id);
  else if (key === 'rename') void startEdit(id, name);
  else if (key === 'delete') store.deleteFolder(id);
};

const startEdit = async (id: string, name: string) => {
  editing.value = id;
  draft.value = name;
  await nextTick();
  const input = Array.isArray(editor.value) ? editor.value[0] : editor.value;
  input?.focus();
  input?.select();
};

const addFolder = () => {
  const id = store.createFolder(i18n.t('quickbar.newFolderName'));
  void startEdit(id, i18n.t('quickbar.newFolderName'));
};

const commit = () => {
  if (editing.value) store.renameFolder(editing.value, draft.value);
  editing.value = undefined;
};
</script>

<template>
  <div class="qb">
    <div class="qb-bar">
      <button type="button" class="qb-new" @click="addFolder">
        <n-icon size="16"><FolderPlus /></n-icon>
        <span>{{ i18n.t('quickbar.newFolder') }}</span>
      </button>
      <button type="button" class="qb-new" @click="startImport()">{{ i18n.t('quickbar.import') }}</button>
      <button type="button" class="qb-new" @click="copy(store.allEntries)">
        {{ i18n.t('quickbar.copyMultibuy') }}
      </button>
      <button type="button" class="qb-new" @click="sendToAppraisal(store.allEntries)">
        {{ i18n.t('quickbar.appraise') }}
      </button>
    </div>

    <p v-if="notice" class="qb-notice" role="status">{{ notice }}</p>
    <p v-if="!store.state.items.length && !store.state.folders.length" class="qb-empty">
      {{ i18n.t('quickbar.empty') }}
    </p>

    <ul v-if="store.pinnedEntries.length" class="qb-list qb-pinned" :aria-label="i18n.t('quickbar.pinned')">
      <li v-for="entry in store.pinnedEntries" :key="entry.typeId">
        <QuickbarItem
          :type-id="entry.typeId"
          :qty="entry.qty"
          :folder-id="entry.folderId"
          @open="open"
          @notice="flash"
        />
      </li>
    </ul>
    <ul class="qb-list">
      <li v-for="folder in store.state.folders" :key="folder.id" class="qb-folder">
        <div class="qb-folder-head">
          <button type="button" class="qb-caret" @click="store.toggleFolder(folder.id)">
            <n-icon size="14"><ChevronRight v-if="folder.collapsed" /><ChevronDown v-else /></n-icon>
          </button>
          <input
            v-if="editing === folder.id"
            ref="editor"
            v-model="draft"
            class="qb-edit"
            maxlength="40"
            @blur="commit"
            @keydown.enter.prevent="commit"
            @keydown.esc.prevent="editing = undefined"
          />
          <button v-else type="button" class="qb-folder-name" @click="store.toggleFolder(folder.id)">
            {{ folder.name }}
            <span class="qb-count">{{ folder.items.length }}</span>
          </button>
          <n-dropdown
            trigger="click"
            :options="[
              { label: i18n.t('quickbar.copyMultibuy'), key: 'multibuy' },
              { label: i18n.t('quickbar.appraise'), key: 'appraise' },
              { label: i18n.t('quickbar.importHere'), key: 'import' },
              { label: i18n.t('quickbar.rename'), key: 'rename' },
              { label: i18n.t('quickbar.deleteFolder'), key: 'delete' },
            ]"
            @select="(key: string) => onFolderMenu(key, folder.id, folder.name, folder.items)"
          >
            <button type="button" class="qb-menu" :aria-label="i18n.t('quickbar.menu')">⋯</button>
          </n-dropdown>
        </div>
        <div v-if="!folder.collapsed" class="qb-children">
          <QuickbarItem
            v-for="entry in folder.items"
            :key="entry.typeId"
            :type-id="entry.typeId"
            :qty="entry.qty"
            :folder-id="folder.id"
            @open="open"
            @notice="flash"
          />
        </div>
      </li>
      <li v-for="entry in store.unpinnedItems" :key="entry.typeId">
        <QuickbarItem :type-id="entry.typeId" :qty="entry.qty" @open="open" @notice="flash" />
      </li>
    </ul>
    <QuickbarImport v-model:show="importing" :folder-id="importFolder" />
  </div>
</template>

<style scoped>
.qb {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
}

.qb-bar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
  padding: var(--s3);
  border-bottom: 1px solid var(--line-soft);
}

.qb-new {
  display: inline-flex;
  align-items: center;
  gap: var(--s2);
  padding: var(--s1) var(--s3);
  border: 1px solid var(--line-soft);
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: var(--t-sm);
  cursor: pointer;
}

.qb-new:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.qb-notice {
  margin: 0;
  padding: var(--s2) var(--s4);
  color: var(--accent);
  font-size: var(--t-xs);
}

.qb-empty {
  margin: 0;
  padding: var(--s5);
  color: var(--muted);
  font-size: var(--t-sm);
}

.qb-list {
  margin: 0;
  padding: var(--s2) 0;
  list-style: none;
}

/* 钉住的物品置顶，和下面的文件夹隔开 */
.qb-pinned {
  border-bottom: 1px solid var(--line-soft);
}

.qb-folder-head {
  display: flex;
  align-items: center;
}

.qb-caret,
.qb-menu {
  flex: none;
  width: 24px;
  height: 26px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
}

.qb-menu:hover {
  color: var(--accent);
}

.qb-folder-name {
  flex: 1;
  min-width: 0;
  padding: 3px var(--s2);
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}

.qb-count {
  margin-left: var(--s2);
  color: var(--muted);
  font-weight: 400;
  font-size: var(--t-xs);
}

.qb-edit {
  flex: 1;
  min-width: 0;
  padding: 2px var(--s2);
  border: 1px solid var(--accent);
  background: var(--panel-inset);
  color: var(--text);
  font: inherit;
}

.qb-children {
  padding-left: var(--s6);
}
</style>
