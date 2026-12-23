<script setup lang="ts">
/** 多份计划：切换、新建、改名、复制、删除、导出和导入 */
import { computed, h, nextTick, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { SavedPlan } from '@/modules/industry/domain/plan/plans';
import { usePlanStore } from '@/modules/industry/store/PlanStore';

const props = defineProps<{ nameOf: (typeID: number) => string }>();
const i18n = useI18n();
const store = usePlanStore();

/** 没起名字的按产物显示 */
const titleOf = (entry: SavedPlan): string => {
  if (entry.name) return entry.name;
  const targets = entry.id === store.activeId ? store.state.targets : entry.state.targets;
  const first = targets[0];
  if (!first) return i18n.t('plan.saved.untitled');
  const title = `${props.nameOf(first.typeID)} × ${i18n.n(first.quantity)}`;
  return targets.length > 1 ? i18n.t('plan.saved.more', { name: title, count: targets.length }) : title;
};
const title = computed(() => (store.active ? titleOf(store.active) : ''));
const options = computed(() =>
  [...store.plans]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((entry) => ({
      value: entry.id,
      label: titleOf(entry),
      time: new Date(entry.updatedAt).toLocaleString(i18n.locale.value, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
    })),
);
/** 同名的靠最近改动的时间区分 */
const renderLabel = (option: { label?: unknown; time?: unknown }) =>
  h('span', { style: 'display: flex; justify-content: space-between; gap: 12px' }, [
    h('span', { style: 'overflow: hidden; text-overflow: ellipsis' }, String(option.label ?? '')),
    h('span', { style: 'color: var(--muted); flex: none' }, String(option.time ?? '')),
  ]);

const renaming = ref(false);
const name = ref('');
const nameInput = ref<{ focus: () => void }>();
const startRename = async () => {
  name.value = store.active?.name ?? '';
  renaming.value = true;
  await nextTick();
  nameInput.value?.focus();
};
const rename = async () => {
  if (!renaming.value) return;
  renaming.value = false;
  await store.renamePlan(name.value);
};

const message = ref('');
const download = async (all: boolean) => {
  const text = await store.exportPlans(all);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const base = all ? 'plans' : title.value.replace(/[\\/:*?"<>|\s]+/g, '-');
  link.download = `${base}-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
};
const importing = ref(false);
const importText = ref('');
const failed = ref(false);
const read = async (text: string) => {
  message.value = '';
  try {
    const count = await store.importPlans(text);
    failed.value = false;
    importing.value = false;
    importText.value = '';
    message.value = i18n.t('plan.saved.imported', { count });
  } catch {
    failed.value = true;
  }
};
const onFile = async (event: Event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) await read(await file.text());
  input.value = '';
};

const actions = computed(() => [
  { key: 'export', label: i18n.t('plan.saved.export') },
  { key: 'exportAll', label: i18n.t('plan.saved.exportAll'), disabled: store.plans.length < 2 },
  { key: 'import', label: i18n.t('plan.saved.import') },
]);
const act = (key: string) => {
  if (key === 'import') {
    failed.value = false;
    importing.value = true;
  } else void download(key === 'exportAll');
};
</script>

<template>
  <div class="plan-switcher">
    <div class="bp-row plan-switcher-row">
      <n-input
        v-if="renaming"
        ref="nameInput"
        v-model:value="name"
        size="small"
        :maxlength="80"
        :placeholder="i18n.t('plan.saved.nameHint')"
        class="plan-switcher-pick"
        @keyup.enter="rename"
        @keyup.esc="renaming = false"
        @blur="rename"
      />
      <n-select
        v-else
        :value="store.activeId"
        :options="options"
        :render-label="renderLabel"
        size="small"
        class="plan-switcher-pick"
        :aria-label="i18n.t('plan.saved.label')"
        @update:value="(id: string) => store.openPlan(id)"
      />
      <n-button size="small" @click="store.createPlan()">{{ i18n.t('plan.saved.create') }}</n-button>
      <n-button size="small" quaternary @click="startRename">{{ i18n.t('plan.saved.rename') }}</n-button>
      <n-button size="small" quaternary @click="store.duplicatePlan(i18n.t('plan.saved.copyOf', { name: title }))">{{ i18n.t('plan.saved.duplicate') }}</n-button>
      <n-popconfirm @positive-click="store.deletePlan()">
        <template #trigger>
          <n-button size="small" quaternary>{{ i18n.t('plan.saved.delete') }}</n-button>
        </template>
        {{ i18n.t('plan.saved.deleteConfirm', { name: title }) }}
      </n-popconfirm>
      <n-dropdown trigger="click" :options="actions" @select="act">
        <n-button size="small" quaternary>{{ i18n.t('plan.saved.files') }}</n-button>
      </n-dropdown>
    </div>
    <n-alert v-if="store.saveFailed" type="warning" :show-icon="false">{{ i18n.t('plan.saved.saveFailed') }}</n-alert>
    <p v-if="message" class="bp-note" role="status">{{ message }}</p>

    <n-modal v-model:show="importing" preset="card" :title="i18n.t('plan.saved.import')" style="width: min(560px, 96vw)">
      <div class="bp-body">
        <p class="bp-note">{{ i18n.t('plan.saved.importNote') }}</p>
        <input type="file" accept="application/json,.json" :aria-label="i18n.t('plan.saved.import')" @change="onFile" />
        <n-input v-model:value="importText" type="textarea" :rows="4" :placeholder="i18n.t('plan.saved.importHint')" />
        <div class="bp-row">
          <n-button size="small" type="primary" :disabled="!importText.trim()" @click="read(importText)">{{ i18n.t('plan.saved.importApply') }}</n-button>
          <span v-if="failed" class="bp-warn" role="alert">{{ i18n.t('plan.saved.importError') }}</span>
        </div>
      </div>
    </n-modal>
  </div>
</template>

<style scoped>
.plan-switcher {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
.plan-switcher-row {
  align-items: center;
}
.plan-switcher-pick {
  flex: 1 1 240px;
  max-width: 420px;
}
</style>
