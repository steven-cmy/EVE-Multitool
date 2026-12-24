<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import TabError from './TabError.vue';
import UsageList from './UsageList.vue';
import {
  getCompressedTypeMap,
  getSearchRowMap,
  listGroupsByCategory,
  listTypeMaterials,
  loadSdeLists,
  loadTypeRelations,
  searchRowName,
  type SdeSearchRow,
  type SdeType,
} from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { formatAmount, refinedFrom, type OreKind, type OreSource, type RefinedFrom } from '@/modules/items/domain/refinedFrom';
import { formatQuantity } from '@/shared/price/format';
import { ASTEROID_CATEGORY_ID, kindOfAsteroidGroup } from '@/shared/refining/catalog';
import TypeLabel from '@/shared/type/TypeLabel.vue';

/** 精炼来源：本物品可以由哪些物品精炼得到 */
const props = defineProps<{ type: SdeType }>();

const { locale } = useI18n();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

/** 每种矿先显示多少行（每 m³ 得到最多的在前） */
const ORE_ROWS = 20;

const data = shallowRef<RefinedFrom>();
const names = shallowRef<Map<number, SdeSearchRow>>(new Map());
const expanded = ref<Partial<Record<OreKind, boolean>>>({});
const loading = ref(true);
const error = ref<string>();

const load = async () => {
  const typeID = props.type.typeID;
  loading.value = true;
  error.value = undefined;
  data.value = undefined;
  expanded.value = {};
  try {
    const [records, rows, groups, compressed, relations] = await Promise.all([
      listTypeMaterials(),
      getSearchRowMap(),
      listGroupsByCategory(ASTEROID_CATEGORY_ID),
      getCompressedTypeMap(),
      loadTypeRelations(),
      loadSdeLists(),
    ]);
    if (props.type.typeID !== typeID) return;
    // 没有每份个数时数量会差 100 倍，宁可报错
    if (!relations.portions) throw new Error('type-relations.json: outdated, run npm run sde:index');
    const asteroidGroups = new Set(groups.map((group) => group.groupID));
    names.value = rows;
    data.value = refinedFrom({
      typeID,
      records,
      rows,
      kindOf: (groupID) => (asteroidGroups.has(groupID) ? kindOfAsteroidGroup(groupID) : undefined),
      compressed,
      portions: relations.portions,
    });
  } catch (err) {
    if (props.type.typeID === typeID) error.value = err instanceof Error ? err.message : String(err);
  } finally {
    if (props.type.typeID === typeID) loading.value = false;
  }
};

watch(() => props.type.typeID, load, { immediate: true });

const nameOf = (typeID: number) => {
  const row = names.value.get(typeID);
  return row ? searchRowName(row, lang.value) : String(typeID);
};
const shown = (kind: OreKind, rows: OreSource[]) => (expanded.value[kind] ? rows : rows.slice(0, ORE_ROWS));
const hasMain = computed(() => !!data.value && data.value.ores.length + data.value.others.length > 0);
const isEmpty = computed(() => !hasMain.value && !data.value?.items.length);
const itemCount = computed(() => data.value?.items[0]?.entries.length ?? 0);
const oreRows = computed(() => data.value?.ores.flatMap((group) => group.rows) ?? []);
const hasRandom = computed(() =>
  [...oreRows.value, ...(data.value?.others.flatMap((section) => section.entries) ?? [])].some(
    (entry) => entry.quantityMax !== undefined,
  ),
);
const oneOfMany = computed(() => oreRows.value.filter((row) => row.oneOfMany));
</script>

<template>
  <n-spin v-if="loading" size="small" />
  <TabError v-else-if="error" :message="error" @retry="load" />
  <n-empty v-else-if="!data || isEmpty" :description="$t('types.refined.empty')" />
  <div v-else class="refined">
    <p class="refined-note">
      {{ $t('types.refined.note') }}
      <template v-if="data.ores.length">{{ $t('types.refined.perM3Note') }}</template>
      <template v-if="hasRandom">{{ $t('types.refined.random') }}</template>
      <template v-for="row in oneOfMany" :key="row.typeID">
        {{ $t('types.refined.oneOf', { name: nameOf(row.typeID) }) }}
      </template>
    </p>

    <section v-for="group in data.ores" :key="group.kind">
      <h3 class="refined-title">
        {{ $t(`types.refined.${group.kind}`) }}
        <span class="refined-count num">{{ group.rows.length }}</span>
      </h3>
      <div class="refined-scroll">
        <n-table size="small" :single-line="false">
          <thead>
            <tr>
              <th>{{ $t('types.refined.item') }}</th>
              <th class="refined-number">{{ $t('types.refined.portion') }}</th>
              <th class="refined-number">{{ $t('types.refined.amount') }}</th>
              <th class="refined-number refined-unit">{{ $t('types.refined.perM3') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in shown(group.kind, group.rows)" :key="row.typeID">
              <td>
                <div class="refined-names">
                  <TypeLabel :type-id="row.typeID" :name="nameOf(row.typeID)" />
                  <TypeLabel v-if="row.compressedID" :type-id="row.compressedID" :name="nameOf(row.compressedID)" />
                </div>
              </td>
              <td class="refined-number num">{{ formatQuantity(row.portion, locale) }}</td>
              <td class="refined-number num">{{ formatAmount(row, locale) }}</td>
              <td class="refined-number num">
                {{ formatQuantity(row.perM3, locale, 3) }}
              </td>
            </tr>
          </tbody>
        </n-table>
      </div>
      <n-button
        v-if="group.rows.length > ORE_ROWS && !expanded[group.kind]"
        size="small"
        class="refined-more"
        @click="expanded = { ...expanded, [group.kind]: true }"
      >
        {{ $t('types.usage.showMore', { count: group.rows.length - ORE_ROWS }) }}
      </n-button>
    </section>

    <UsageList v-if="data.others.length" :sections="data.others" section-prefix="types.refined" />

    <template v-if="data.items.length">
      <!-- 有矿石等主要来源时收起，展开才渲染；只有这一类时直接列出 -->
      <n-collapse v-if="hasMain">
        <n-collapse-item :title="`${$t('types.refined.items')} (${formatQuantity(itemCount, locale)})`" name="items">
          <p class="refined-note">{{ $t('types.refined.itemsNote') }}</p>
          <UsageList :sections="data.items" section-prefix="types.refined" />
        </n-collapse-item>
      </n-collapse>
      <template v-else>
        <p class="refined-note">{{ $t('types.refined.itemsNote') }}</p>
        <UsageList :sections="data.items" section-prefix="types.refined" />
      </template>
    </template>
  </div>
</template>

<style scoped>
.refined {
  display: flex;
  flex-direction: column;
  gap: var(--s6);
}

.refined-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}

.refined-title {
  display: flex;
  align-items: baseline;
  gap: var(--s3);
  margin: 0 0 var(--s4);
  font-size: var(--t-md);
  letter-spacing: 0.06em;
}

.refined-count {
  font-size: var(--t-xs);
  color: var(--dim);
}

.refined-scroll {
  overflow-x: auto;
}

.refined-names {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2) var(--s6);
}

.refined-number {
  text-align: right;
  white-space: nowrap;
}

/* 表头默认全大写，m³ 要保持小写 */
.refined-scroll :deep(.refined-unit) {
  text-transform: none;
}

.refined-more {
  margin-top: var(--s3);
}
</style>
