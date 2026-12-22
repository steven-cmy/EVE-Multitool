<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { getType, pickLocale } from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useQuickbarStore } from '@/modules/items/store/QuickbarStore';
import TypeImage from '@/shared/type/TypeImage.vue';

/** 快捷栏里的一个物品：点击在市场页打开它的市场标签；右侧菜单可移到文件夹或移除 */
const props = defineProps<{ typeId: number; folderId?: string }>();
const emit = defineEmits<{ open: [typeId: number] }>();

const i18n = useI18n();
const store = useQuickbarStore();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');
const name = ref('');

watch(
  () => props.typeId,
  async (id) => {
    const type = await getType(id).catch(() => undefined);
    name.value = type ? pickLocale(type.name, lang.value) : String(id);
  },
  { immediate: true },
);

const options = computed(() => [
  ...(props.folderId !== undefined
    ? [{ label: `${i18n.t('quickbar.moveTo')}: ${i18n.t('quickbar.root')}`, key: 'move:' }]
    : []),
  ...store.state.folders
    .filter((folder) => folder.id !== props.folderId)
    .map((folder) => ({ label: `${i18n.t('quickbar.moveTo')}: ${folder.name}`, key: `move:${folder.id}` })),
  { label: i18n.t('quickbar.remove'), key: 'remove' },
]);

const onSelect = (key: string) => {
  if (key === 'remove') store.remove(props.typeId, props.folderId);
  else if (key.startsWith('move:')) store.move(props.typeId, props.folderId, key.slice(5) || undefined);
};
</script>

<template>
  <div class="qb-item">
    <button type="button" class="qb-open" :title="name" @click="emit('open', typeId)">
      <span class="qb-icon" aria-hidden="true"><TypeImage :typeid="typeId" /></span>
      <span class="qb-name">{{ name }}</span>
    </button>
    <n-dropdown trigger="click" :options="options" @select="onSelect">
      <button type="button" class="qb-menu" :aria-label="i18n.t('quickbar.menu')">⋯</button>
    </n-dropdown>
  </div>
</template>

<style scoped>
.qb-item {
  display: flex;
  align-items: center;
  min-width: 0;
}

.qb-open {
  display: flex;
  flex: 1;
  align-items: center;
  gap: var(--s3);
  min-width: 0;
  padding: 3px var(--s2);
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.qb-open:hover {
  color: var(--accent);
}

.qb-icon {
  flex: none;
  width: 20px;
  height: 20px;
  overflow: hidden;
}

.qb-icon :deep(.n-image),
.qb-icon :deep(img) {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.qb-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.qb-menu {
  flex: none;
  width: 24px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
}

.qb-menu:hover {
  color: var(--accent);
}
</style>
