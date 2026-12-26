<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  getSearchRowMap,
  groupByMeta,
  listAllGroups,
  loadVariationIndex,
  metaGroupRank,
  pickLocale,
  searchRowName,
  type MetaSection,
  type SdeSearchRow,
  type VariationIndex,
} from '@/core/sde';
import { romanLevel } from '@/core/sde/format';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import type { UsageEntry, UsageSection } from '@/modules/items/domain/usage';
import { formatAmount } from '@/modules/items/domain/refinedFrom';

/**
 * Used by / Used with 共用的列表：按物品组分块，组里有几种元组时再按元组分开，物品名用 TypeLabel。
 * 名称来自已发布物品的搜索索引，未发布的物品不会出现在列表里。
 */
const props = defineProps<{ sections: UsageSection[]; sectionPrefix: string }>();

const i18n = useI18n();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getNameLang());

/** 一个区块最多先显示多少条，超出的点“显示更多” */
const PAGE_SIZE = 150;

const rows = ref<Map<number, SdeSearchRow>>(new Map());
const metaIndex = shallowRef<VariationIndex>();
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
      const [map, groups, meta] = await Promise.all([
        getSearchRowMap(),
        listAllGroups(),
        // 读不到时只是不按元组分开，列表照常显示
        loadVariationIndex().catch((err: unknown) => {
          console.error('[usage] cannot read type-variations.json:', err);
          return undefined;
        }),
      ]);
      metaIndex.value = meta;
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

type Entry = UsageEntry & { name: string; groupID: number; metaGroupID: number };

/** SDE 没写元组的按科技等级；都没有是 0 */
const metaOf = (row: SdeSearchRow): number => row[7] || metaIndex.value?.techGroups.get(row[0]) || 0;
const metaTitle = (metaGroupID: number): string =>
  pickLocale(metaIndex.value?.metaGroups.get(metaGroupID), lang.value) || i18n.t('types.attributes.other');
const metaOrder = (metaGroupID: number) => (metaGroupID === 0 ? Number.MAX_SAFE_INTEGER : metaGroupRank(metaGroupID));

interface Block {
  key: string;
  title: string;
  total: number;
  groups: { groupID: number; title: string; metas: (MetaSection<Entry> & { title?: string })[] }[];
  hidden: number;
}

const blocks = computed<Block[]>(() =>
  props.sections
    .map((section) => {
      const resolved = section.entries
        .map((entry) => {
          const row = rows.value.get(entry.typeID);
          return row ? { ...entry, name: searchRowName(row, lang.value), groupID: row[3], metaGroupID: metaIndex.value ? metaOf(row) : 0 } : undefined;
        })
        .filter((entry): entry is Entry => !!entry);
      const limit = limits.value[section.key] ?? PAGE_SIZE;
      const byGroup = new Map<number, Entry[]>();
      for (const entry of resolved) {
        const list = byGroup.get(entry.groupID) ?? [];
        list.push(entry);
        byGroup.set(entry.groupID, list);
      }
      const groups = [...byGroup.entries()]
        .map(([groupID, entries]) => ({
          groupID,
          title: pickLocale(groupNames.value.get(groupID), lang.value) || String(groupID),
          mixed: entries.some((entry) => entry.metaGroupID !== entries[0]!.metaGroupID),
          entries: entries.sort(
            (a, b) =>
              metaOrder(a.metaGroupID) - metaOrder(b.metaGroupID) || a.name.localeCompare(b.name, lang.value),
          ),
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
        shown.push({
          groupID: group.groupID,
          title: group.title,
          // 只有一种元组时不加小标题
          metas: groupByMeta(entries, (entry) => entry.metaGroupID).map((meta) => ({
            ...meta,
            title: group.mixed ? metaTitle(meta.metaGroupID) : undefined,
          })),
        });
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
        <div v-for="meta in group.metas" :key="meta.metaGroupID" class="usage-tier">
          <h5 v-if="meta.title" class="usage-tier-title">{{ meta.title }}</h5>
          <ul class="usage-items">
            <li v-for="entry in meta.entries" :key="entry.typeID">
              <TypeLabel :type-id="entry.typeID" :name="entry.name" />
              <span v-if="entry.level" class="usage-meta num">{{ romanLevel(entry.level) }}</span>
              <span v-else-if="entry.quantity" class="usage-meta num">{{ amountText(entry) }}</span>
            </li>
          </ul>
        </div>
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

.usage-tier + .usage-tier {
  margin-top: var(--s3);
}

.usage-tier-title {
  margin: 0 0 var(--s1);
  font-size: var(--t-xs);
  font-weight: 500;
  color: var(--muted);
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
