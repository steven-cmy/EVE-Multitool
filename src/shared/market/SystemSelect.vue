<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { TRADE_HUBS } from '@/core/capabilities/prices/hubs';
import { getSystemRow, searchSystems, systemRowName, type SdeSystemSearchRow } from '@/core/industry';
import { useLanguageStore } from '@/core/settings/LanguageStore';

/** 选任意星系：输入名称（任一语言）或星系 ID 搜索；没输入时列出几个交易中心 */
const props = defineProps<{ modelValue: number; size?: 'small' | 'medium' }>();
const emit = defineEmits<{ 'update:modelValue': [id: number] }>();

const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const found = ref<SdeSystemSearchRow[]>([]);
const known = ref(new Map<number, SdeSystemSearchRow>());
const loading = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;

const remember = (rows: SdeSystemSearchRow[]) => {
  const next = new Map(known.value);
  for (const row of rows) next.set(row[0], row);
  known.value = next;
};

const loadSelected = async (id: number) => {
  if (known.value.has(id)) return;
  const row = await getSystemRow(id).catch(() => undefined);
  if (row) remember([row]);
};

const onSearch = (query: string) => {
  clearTimeout(timer);
  if (!query.trim()) {
    found.value = [];
    return;
  }
  timer = setTimeout(async () => {
    loading.value = true;
    try {
      const rows = await searchSystems(query.trim());
      remember(rows);
      found.value = rows;
    } catch {
      found.value = [];
    } finally {
      loading.value = false;
    }
  }, 200);
};

const options = computed(() => {
  const rows = found.value.length
    ? found.value
    : TRADE_HUBS.map((hub) => known.value.get(hub.systemId)).filter((row): row is SdeSystemSearchRow => !!row);
  return rows.map((row) => ({ value: row[0], label: systemRowName(row, lang.value) }));
});

/**
 * 当前星系不在候选里时，名字从这里取。
 * 不把它塞进候选：下拉会预选当前值，搜索后按回车就选不到第一条结果。
 * remote 模式会记住第一次给出的选项，所以名字查到之前不给（先用占位文字显示 ID），换语言时重建
 */
const currentOption = (value: string | number) => {
  const row = known.value.get(Number(value));
  return { value, label: row ? systemRowName(row, lang.value) : String(value) };
};

onMounted(async () => {
  await Promise.all([...TRADE_HUBS.map((hub) => hub.systemId), props.modelValue].map(loadSelected));
});
watch(() => props.modelValue, (id) => void loadSelected(id));
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <n-select
    :value="modelValue"
    :options="options"
    :key="lang"
    :fallback-option="known.has(modelValue) ? currentOption : false"
    :placeholder="String(modelValue)"
    :size="size ?? 'small'"
    :loading="loading"
    filterable
    remote
    :clear-filter-after-select="true"
    class="system-select"
    @search="onSearch"
    @update:value="(id: number) => emit('update:modelValue', id)"
  />
</template>

<style scoped>
.system-select {
  min-width: 200px;
  max-width: 320px;
}
</style>
