<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  getSearchRowMap,
  listAllGroups,
  pickLocale,
  searchRowName,
  type SdeSearchRow,
} from '@/core/sde';
import { romanLevel } from '@/core/sde/format';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import type { UsageEntry, UsageSection } from '@/modules/items/domain/usage';
import { formatAmount } from '@/modules/items/domain/refinedFrom';

/**
 * Used by / Used with 共用的列表：按物品组分块，物品名用 TypeLabel。
 * 名称来自已发布物品的搜索索引，未发布的物品不会出现在列表里。
 */
const props = defineProps<{ sections: UsageSection[]; sectionPrefix: string }>();

const i18n = useI18n();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

/** 一个区块最多先显示多少条，超出的点“显示更多” */
const PAGE_SIZE = 150;

const rows = ref<Map<number, SdeSearchRow>>(new Map());
const groupNames = ref<Map<number, Record<string, string>>>(new Map());
const loading = ref(true);
const error = ref<string>();
const limits = ref<Record<string, number>>({});

watch(
  () => props.sections,
  async () => {
    loading.value = true;
    error.value = undefined;
    limits.value = {};
    try {
      const [map, groups] = await Promise.all([getSearchRowMap(), listAllGroups()]);
      rows.value = map;
      groupNames.value = new Map(groups.map((group) => [group.groupID, group.name as Record<string, string>]));
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err);
    } finally {
      loading.value = false;
    }
  },
  { immediate: true },
);

interface Block {
  key: string;
  title: string;
  total: number;
  groups: { groupID: number; title: string; entries: (UsageEntry & { name: string })[] }[];
  hidden: number;
}

const blocks = computed<Block[]>(() =>
  props.sections
    .map((section) => {
      const resolved = section.entries
        .map((entry) => {
          const row = rows.value.get(entry.typeID);
          return row ? { ...entry, name: searchRowName(row, lang.value), groupID: row[3] } : undefined;
        })
        .filter((entry): entry is UsageEntry & { name: string; groupID: number } => !!entry);
      const limit = limits.value[section.key] ?? PAGE_SIZE;
      const byGroup = new Map<number, (UsageEntry & { name: string })[]>();
      for (const entry of resolved) {
        const list = byGroup.get(entry.groupID) ?? [];
        list.push(entry);
        byGroup.set(entry.groupID, list);
      }
      const groups = [...byGroup.entries()]
        .map(([groupID, entries]) => ({
          groupID,
          title: pickLocale(groupNames.value.get(groupID), lang.value) || String(groupID),
          entries: entries.sort((a, b) => a.name.localeCompare(b.name, lang.value)),
        }))
        .sort((a, b) => a.title.localeCompare(b.title, lang.value));

      // 超过上限时按组顺序截断，保证同一组尽量连在一起
      let remaining = limit;
      const shown = [];
      for (const group of groups) {
        if (remaining <= 0) {
          break;
        }
        const entries = group.entries.slice(0, remaining);
        remaining -= entries.length;
        shown.push({ ...group, entries });
      }
      return {
        key: section.key,
        title: i18n.t(`${props.sectionPrefix}.${section.key}`),
        total: resolved.length,
        groups: shown,
        hidden: Math.max(0, resolved.length - limit),
      };
    })
    .filter((block) => block.total > 0),
);

const amountText = (entry: UsageEntry) => {
  const text = `×${formatAmount(entry, i18n.locale.value)}`;
  return (entry.portion ?? 1) > 1 ? `${i18n.t('types.refined.per', { count: entry.portion })} ${text}` : text;
};

const showMore = (key: string) => {
  limits.value = { ...limits.value, [key]: (limits.value[key] ?? PAGE_SIZE) + PAGE_SIZE };
};
</script>

<template>
  <n-spin v-if="loading" size="small" />
  <n-alert v-else-if="error" type="error" :show-icon="false">{{ error }}</n-alert>
  <n-empty v-else-if="blocks.length === 0" :description="$t('types.usage.empty')" />
  <div v-else class="usage">
    <section v-for="block in blocks" :key="block.key" class="usage-section">
      <h3 class="usage-title">
        {{ block.title }}
        <span class="usage-count num">{{ block.total }}</span>
      </h3>
      <div v-for="group in block.groups" :key="group.groupID" class="usage-group">
        <h4 class="usage-group-title">{{ group.title }}</h4>
        <ul class="usage-items">
          <li v-for="entry in group.entries" :key="entry.typeID">
            <TypeLabel :type-id="entry.typeID" :name="entry.name" />
            <span v-if="entry.level" class="usage-meta num">{{ romanLevel(entry.level) }}</span>
            <span v-else-if="entry.quantity" class="usage-meta num">{{ amountText(entry) }}</span>
          </li>
        </ul>
      </div>
      <n-button v-if="block.hidden > 0" size="small" @click="showMore(block.key)">
        {{ $t('types.usage.showMore', { count: block.hidden }) }}
      </n-button>
    </section>
  </div>
</template>

<style scoped>
.usage {
  display: flex;
  flex-direction: column;
  gap: var(--s7);
}

.usage-title {
  display: flex;
  align-items: baseline;
  gap: var(--s3);
  margin: 0 0 var(--s4);
  font-size: var(--t-md);
  letter-spacing: 0.06em;
}

.usage-count {
  font-size: var(--t-xs);
  color: var(--dim);
}

.usage-group {
  margin-bottom: var(--s5);
}

.usage-group-title {
  margin: 0 0 var(--s2);
  font-size: var(--t-xs);
  font-weight: 600;
  letter-spacing: 0.08em;
  color: var(--warn);
  text-transform: uppercase;
}

.usage-items {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 16rem), 1fr));
  gap: var(--s2) var(--s6);
  margin: 0;
  padding: 0;
  list-style: none;
}

.usage-items li {
  display: flex;
  align-items: center;
  gap: var(--s3);
  min-width: 0;
}

.usage-meta {
  color: var(--muted);
  font-size: var(--t-xs);
}
</style>
