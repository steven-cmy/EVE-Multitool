<template>
  <div class="type-picker">
    <n-select
      :value="value ?? null"
      :options="options"
      :loading="loading"
      :placeholder="placeholder ?? i18n.t('search.placeholder')"
      :render-label="renderLabel"
      filterable
      remote
      clearable
      @focus="preload"
      @search="onSearch"
      @update:show="onUpdateShow"
      @update:value="onUpdateValue"
    />
    <n-text v-if="error" type="error" class="type-picker-error">
      {{ i18n.t('search.indexMissing') }}
    </n-text>
  </div>
</template>

<script setup lang="ts">
import { computed, h, onBeforeUnmount, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { SelectOption } from 'naive-ui';
import TypeImage from '@/components/Type/TypeImage.vue';
import { preloadSearchIndex, searchRowName, searchTypes, type SdeSearchRow } from '@/api/sde';
import { useLanguageStore } from '@/stores/LanguageStore';
import { resolveLocalized } from '@/i18n/community';

const props = defineProps<{
  value?: number | null;
  placeholder?: string;
  filter?: (row: SdeSearchRow) => boolean;
  /** 搜索结果上限（过滤在上限之后做，过滤很严时调大），默认 50 */
  limit?: number;
}>();

const emit = defineEmits<{
  'update:value': [value: number | null];
  select: [row: SdeSearchRow];
}>();

interface TypePickerOption extends SelectOption {
  row: SdeSearchRow;
}

const i18n = useI18n();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const rows = ref<SdeSearchRow[]>([]);
const loading = ref(false);
const error = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
let requestId = 0;

const primaryName = (row: SdeSearchRow): string =>
  resolveLocalized({
    official: row[5]?.[lang.value],
    communityKey: `type:${row[0]}`,
    own: searchRowName(row, lang.value),
    language: lang.value,
    fallback: String(row[0]),
  });

const secondaryName = (row: SdeSearchRow): string =>
  (lang.value === 'zh' ? row[1] : row[2]) || row[5]?.en || row[5]?.zh || '';

const options = computed<TypePickerOption[]>(() =>
  rows.value.map((row) => ({
    value: row[0],
    label: primaryName(row),
    row,
  })),
);

const renderLabel = (option: SelectOption) => {
  const row = (option as TypePickerOption).row;
  const primary = primaryName(row);
  const secondary = secondaryName(row);

  return h('div', { class: 'type-picker-label' }, [
    h('span', { class: 'type-picker-icon' }, [h(TypeImage, { typeid: row[0] })]),
    h('span', { class: 'type-picker-names' }, [
      h('span', { class: 'type-picker-primary' }, primary),
      secondary && secondary !== primary
        ? h('span', { class: 'type-picker-secondary' }, secondary)
        : null,
    ]),
  ]);
};

const runSearch = async (query: string) => {
  const normalized = query.trim();
  if (normalized.length < 1) {
    rows.value = [];
    loading.value = false;
    return;
  }

  const id = ++requestId;
  loading.value = true;
  error.value = false;

  try {
    const result = await searchTypes(normalized, props.limit ?? 50);
    if (id !== requestId) {
      return;
    }
    rows.value = props.filter ? result.filter(props.filter) : result;
  } catch (searchError) {
    if (id === requestId) {
      console.warn('[sde] search failed:', searchError);
      rows.value = [];
      error.value = true;
    }
  } finally {
    if (id === requestId) {
      loading.value = false;
    }
  }
};

const onSearch = (query: string) => {
  if (timer) {
    clearTimeout(timer);
  }
  timer = setTimeout(() => void runSearch(query), 150);
};

const preloaded = ref(false);
/** 第一次聚焦（或第一次展开下拉）时预加载索引 */
const preload = () => {
  if (preloaded.value) {
    return;
  }
  preloaded.value = true;
  preloadSearchIndex().catch((loadError) => {
    console.warn('[sde] search index preload failed:', loadError);
    error.value = true;
  });
};

const onUpdateShow = (show: boolean) => {
  if (show && !preloaded.value) {
    preload();
  }
};

const onUpdateValue = (next: string | number | null) => {
  const id = typeof next === 'number' ? next : null;
  emit('update:value', id);
  if (id === null) {
    return;
  }
  const row = rows.value.find((item) => item[0] === id);
  if (row) {
    emit('select', row);
  }
};

onBeforeUnmount(() => {
  if (timer) {
    clearTimeout(timer);
  }
});
</script>

<style>
.type-picker {
  width: 100%;
  min-width: 0;
}

.type-picker-label {
  display: flex;
  align-items: center;
  gap: var(--s3);
  min-width: 0;
}

.type-picker-icon {
  display: inline-flex;
  flex: none;
  width: 32px;
  height: 32px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  overflow: hidden;
  background: var(--panel-inset);
}

.type-picker-icon img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.type-picker-names {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.2;
}

.type-picker-primary {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.type-picker-secondary {
  font-size: var(--t-xs);
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.type-picker-error {
  display: block;
  margin-top: var(--s2);
  font-size: var(--t-sm);
}
</style>
