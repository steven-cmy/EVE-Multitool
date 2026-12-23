<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useQuickbarStore } from '@/modules/items/store/QuickbarStore';
import { parseImport } from './quickbarExport';

/**
 * 导入：粘贴物品清单、EFT 配装、资产列表等，识别后加入快捷栏（保留个数）。
 * 没指定文件夹时自动新建一个放进去，不和已有的物品混在一起；一种物品都没认出来就不建。
 */
const props = defineProps<{ show: boolean; folderId?: string }>();
const emit = defineEmits<{ 'update:show': [value: boolean] }>();

const i18n = useI18n();
const store = useQuickbarStore();
const text = ref('');
const busy = ref(false);
const result = ref<string>();

const target = computed(() =>
  props.folderId ? store.state.folders.find((folder) => folder.id === props.folderId)?.name : undefined,
);

watch(
  () => props.show,
  (open) => {
    if (open) {
      text.value = '';
      result.value = undefined;
    }
  },
);

const newFolder = (): string => {
  const time = new Date().toLocaleString(i18n.locale.value, { dateStyle: 'short', timeStyle: 'short' });
  return store.createFolder(store.uniqueFolderName(i18n.t('quickbar.importFolderName', { time })));
};

const run = async () => {
  if (!text.value.trim()) return;
  busy.value = true;
  try {
    const { entries, unrecognized } = await parseImport(text.value);
    if (entries.length > 0) store.importEntries(entries, props.folderId ?? newFolder());
    result.value = i18n.t('quickbar.importDone', { count: entries.length, skipped: unrecognized.length });
    if (unrecognized.length === 0) emit('update:show', false);
  } catch (error) {
    result.value = error instanceof Error ? error.message : String(error);
  } finally {
    busy.value = false;
  }
};
</script>

<template>
  <n-modal
    :show="show"
    preset="card"
    :title="i18n.t('quickbar.importTitle') + (target ? ` · ${target}` : '')"
    style="width: min(520px, calc(100vw - 32px))"
    @update:show="emit('update:show', $event)"
  >
    <p class="import-hint">{{ i18n.t(folderId ? 'quickbar.importHereHint' : 'quickbar.importHint') }}</p>
    <n-input
      v-model:value="text"
      type="textarea"
      :rows="10"
      :placeholder="i18n.t('quickbar.importPlaceholder')"
    />
    <p v-if="result" class="import-hint" role="status">{{ result }}</p>
    <template #footer>
      <n-button type="primary" :loading="busy" :disabled="!text.trim()" @click="run">
        {{ i18n.t('quickbar.importDo') }}
      </n-button>
    </template>
  </n-modal>
</template>

<style scoped>
.import-hint {
  margin: 0 0 var(--s3);
  color: var(--muted);
  font-size: var(--t-sm);
}
</style>
