<template>
  <div class="compare">
    <n-spin v-if="loading" size="small" />
    <n-alert v-else-if="failed" type="error" :show-icon="false">
      {{ i18n.t('types.compare.failed') }}
    </n-alert>
    <p v-else-if="columns.length < 2" class="compare-note">{{ i18n.t('types.compare.empty') }}</p>
    <template v-else>
      <div class="compare-bar">
        <label class="compare-switch">
          <n-switch v-model:value="onlyDiff" size="small" />
          <span>{{ i18n.t('types.compare.onlyDiff') }}</span>
        </label>
        <n-radio-group v-model:value="layout" size="small" name="compare-layout">
          <n-radio-button value="vertical">{{ i18n.t('types.compare.layoutVertical') }}</n-radio-button>
          <n-radio-button value="horizontal">{{ i18n.t('types.compare.layoutHorizontal') }}</n-radio-button>
        </n-radio-group>
        <PriceBasisPicker v-model="priceBasis" />
        <span v-if="truncated" class="compare-note">
          {{ i18n.t('types.compare.truncated', { count: columns.length }) }}
        </span>
      </div>

      <p class="compare-legend">
        <span class="legend-chip is-good">▲ {{ i18n.t('types.compare.best') }}</span>
        <span class="legend-chip is-bad">▼ {{ i18n.t('types.compare.worst') }}</span>
        <span class="compare-note">{{ i18n.t('types.compare.legend') }}</span>
      </p>

      <div class="compare-scroll">
        <table v-if="layout === 'vertical'" class="compare-table">
          <thead>
            <tr>
              <th class="compare-corner" scope="col">{{ i18n.t('types.compare.attribute') }}</th>
              <th
                v-for="column in columns"
                :key="column.typeID"
                scope="col"
                class="compare-head"
                :class="{ 'is-current': column.typeID === type?.typeID }"
              >
                <TypeLabel :type-id="column.typeID" :name="column.name" />
                <span class="compare-meta">{{ metaText(column) }}</span>
                <span v-if="column.typeID === type?.typeID" class="compare-current">
                  {{ i18n.t('types.compare.current') }}
                </span>
              </th>
            </tr>
          </thead>
          <tbody v-for="group in visibleGroups" :key="group.key">
            <tr class="compare-group">
              <th :colspan="columns.length + 1" scope="colgroup">{{ group.title }}</th>
            </tr>
            <tr v-for="row in group.rows" :key="row.id">
              <th class="compare-label" scope="row" :aria-sort="ariaSort(`${group.key}/${row.id}`)">
                <button type="button" class="compare-sort" :title="i18n.t('types.compare.sortBy', { name: row.name })" @click="toggleSort(`${group.key}/${row.id}`)">
                  {{ row.name }}<span class="compare-sort-mark" aria-hidden="true">{{ sortMark(`${group.key}/${row.id}`) }}</span>
                </button>
              </th>
              <CompareCell
                v-for="(cell, index) in row.cells"
                :key="columns[index]!.typeID"
                :cell="cell"
                :tone="tonesOf(group.key, row)[index]"
                :current="columns[index]!.typeID === type?.typeID"
              />
            </tr>
          </tbody>
        </table>

        <!-- 横向：物品一行，属性一列；首列（物品名）固定，表头固定，整体可横向滚动 -->
        <table v-else class="compare-table is-horizontal">
          <thead>
            <tr>
              <th class="compare-corner" scope="col">{{ i18n.t('types.compare.item') }}</th>
              <th v-for="attr in flatRows" :key="attr.key" scope="col" class="compare-head" :aria-sort="ariaSort(attr.key)">
                <span class="compare-meta">{{ attr.groupTitle }}</span>
                <button type="button" class="compare-sort compare-attr-name" :title="i18n.t('types.compare.sortBy', { name: attr.row.name })" @click="toggleSort(attr.key)">
                  {{ attr.row.name }}<span class="compare-sort-mark" aria-hidden="true">{{ sortMark(attr.key) }}</span>
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(column, index) in columns" :key="column.typeID">
              <th
                class="compare-label compare-item"
                :class="{ 'is-current': column.typeID === type?.typeID }"
                scope="row"
              >
                <TypeLabel :type-id="column.typeID" :name="column.name" />
                <span class="compare-meta">{{ metaText(column) }}</span>
              </th>
              <CompareCell
                v-for="attr in flatRows"
                :key="attr.key"
                :cell="attr.row.cells[index]"
                :tone="attr.tones[index]"
                :current="column.typeID === type?.typeID"
              />
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  getDogmaAttributeCategories,
  getDogmaAttributes,
  getDogmaUnits,
  getType,
  getTypeDogma,
  pickLocale,
  type SdeType,
} from '@/api/sde';
import { getVariantIds } from '@/api/sde/fittingIndex';
import { useLanguageStore } from '@/stores/LanguageStore';
import { getMarketStatsBatch, type MarketStats } from '@/api/market';
import PriceBasisPicker from '@/components/Market/PriceBasisPicker.vue';
import { usePriceBasis } from '@/composables/usePriceBasis';
import { useMarketStore } from '@/stores/MarketStore';
import { basisPrice } from '@/tools/market/priceBasis';
import CompareCell from './CompareCell.vue';
import TypeLabel from './TypeLabel.vue';
import { buildAttributeGroups, resolveLinkedNames, type AttributeGroup } from './attributeModel';
import {
  mergeColumns,
  nextSort,
  onlyDifferent,
  parseSort,
  permuteGroups,
  PRICE_GROUP_KEY,
  PRICE_ROW_ID,
  sortOrder,
  type CompareSort,
  limitVariants,
  rowTones,
  sortColumns,
  type CompareColumn,
  type CompareRow,
} from './compareModel';

/**
 * 对比标签页：同物品组 + 同市场分组下的其他变体（T1 / Meta / T2 等）的属性并排显示。
 * 只在打开标签后才挂载并请求（dogma 读取走 SDE 客户端的限流和缓存）。
 */
const props = defineProps<{ type?: SdeType }>();

const i18n = useI18n();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const META_LEVEL = 633;
const META_GROUP = 1692;

const loading = ref(false);
const failed = ref(false);
const truncated = ref(false);
const onlyDiff = ref(false);

type Layout = 'vertical' | 'horizontal';
const LAYOUT_KEY = 'compare-layout';
const readLayout = (): Layout => {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'horizontal' ? 'horizontal' : 'vertical';
  } catch {
    return 'vertical';
  }
};
const layout = ref<Layout>(readLayout());
watch(layout, (value) => {
  try {
    localStorage.setItem(LAYOUT_KEY, value);
  } catch {
    // 存储不可用（隐私模式等）时只是不记住选择
  }
});

const SORT_KEY = 'compare-sort';
const readSort = (): CompareSort | undefined => {
  try {
    return parseSort(localStorage.getItem(SORT_KEY));
  } catch {
    return undefined;
  }
};
const sort = ref<CompareSort | undefined>(readSort());
watch(sort, (value) => {
  try {
    if (value) {
      localStorage.setItem(SORT_KEY, JSON.stringify(value));
    } else {
      localStorage.removeItem(SORT_KEY);
    }
  } catch {
    // 存储不可用时只是不记住排序
  }
});
const toggleSort = (key: string) => {
  sort.value = nextSort(sort.value, key);
};
const sortMark = (key: string): string =>
  sort.value?.key === key ? (sort.value.dir === 'asc' ? ' ▲' : ' ▼') : '';
const ariaSort = (key: string): 'ascending' | 'descending' | 'none' =>
  sort.value?.key === key ? (sort.value.dir === 'asc' ? 'ascending' : 'descending') : 'none';

/** 估价：全站统一价格口径，按需懒加载（走市场统计的缓存与限流） */
const priceBasis = usePriceBasis('compare-price-basis', 'sellBest');
const marketStore = useMarketStore();
const stats = ref<Map<number, MarketStats>>(new Map());
let priceRun = 0;
const loadPrices = async (ids: number[]) => {
  const current = ++priceRun;
  if (ids.length === 0) {
    stats.value = new Map();
    return;
  }
  const result = await getMarketStatsBatch(marketStore.location, ids).catch(
    () => new Map<number, MarketStats>(),
  );
  if (current === priceRun) {
    stats.value = result;
  }
};
watch(
  () => [marketStore.mode, marketStore.hubKey, marketStore.regionId],
  () => void loadPrices(loaded.value.map((item) => item.typeID)),
);

interface Loaded {
  typeID: number;
  type: SdeType | undefined;
  dogma: Awaited<ReturnType<typeof getTypeDogma>>;
}

const loaded = ref<Loaded[]>([]);
const context = ref<{
  attributes: Awaited<ReturnType<typeof getDogmaAttributes>>;
  units: Awaited<ReturnType<typeof getDogmaUnits>>;
  categoryNames: Map<number, string>;
}>();
const labelMaps = ref<Map<number, Awaited<ReturnType<typeof resolveLinkedNames>>>>(new Map());

let run = 0;
const load = async () => {
  const type = props.type;
  const current = ++run;
  loaded.value = [];
  failed.value = false;
  truncated.value = false;
  if (!type) {
    return;
  }
  loading.value = true;
  try {
    // 只对比 SDE 明确的变体（同一 variationParentTypeID 家族），不按物品组凑
    const variants = await getVariantIds(type.typeID);
    if (variants.length < 2) {
      return;
    }
    const picked = limitVariants(variants, type.typeID);
    const [types, dogmas, attributes, units, categories] = await Promise.all([
      Promise.all(picked.ids.map((id) => getType(id).catch(() => undefined))),
      Promise.all(picked.ids.map((id) => getTypeDogma(id).catch(() => undefined))),
      getDogmaAttributes(),
      getDogmaUnits(),
      getDogmaAttributeCategories(),
    ]);
    const labels = await Promise.all(dogmas.map((dogma) => resolveLinkedNames(dogma, attributes)));
    if (current !== run) {
      return;
    }
    context.value = {
      attributes,
      units,
      categoryNames: new Map([...categories.values()].map((c) => [c.categoryID, c.name])),
    };
    labelMaps.value = new Map(picked.ids.map((id, index) => [id, labels[index]!]));
    loaded.value = picked.ids.map((id, index) => ({
      typeID: id,
      type: types[index],
      dogma: dogmas[index],
    }));
    truncated.value = picked.truncated;
    void loadPrices(picked.ids);
  } catch (error) {
    if (current === run) {
      console.error('type compare failed:', error);
      failed.value = true;
    }
  } finally {
    if (current === run) {
      loading.value = false;
    }
  }
};

watch(() => props.type?.typeID, load, { immediate: true });

const nameOf = (item: Loaded): string =>
  pickLocale(item.type?.name, lang.value) || String(item.typeID);

const valueOf = (dogma: Loaded['dogma'], attributeID: number): number | undefined =>
  dogma?.dogmaAttributes.find((entry) => entry.attributeID === attributeID)?.value;

const priceGroup = (typeID: number): AttributeGroup[] => {
  const price = basisPrice(stats.value.get(typeID), priceBasis.value);
  if (!(price > 0)) {
    return [];
  }
  const name = i18n.t('types.compare.price');
  return [
    {
      key: PRICE_GROUP_KEY,
      title: name,
      rows: [
        {
          id: PRICE_ROW_ID,
          name,
          kind: 'text',
          value: String(price),
          cmpKey: String(price),
          num: price,
          highIsGood: false,
          price,
        },
      ],
    },
  ];
};

const baseColumns = computed<CompareColumn[]>(() => {
  const ctx = context.value;
  if (!ctx) {
    return [];
  }
  return sortColumns(
    loaded.value
      .filter((item) => item.dogma)
      .map((item) => ({
        typeID: item.typeID,
        name: nameOf(item),
        metaLevel: valueOf(item.dogma, META_LEVEL),
        metaGroupID: item.type?.metaGroupID ?? valueOf(item.dogma, META_GROUP),
        groups: [...priceGroup(item.typeID), ...buildAttributeGroups(item.dogma, {
          attributes: ctx.attributes,
          units: ctx.units,
          categoryNames: ctx.categoryNames,
          lang: lang.value,
          labels: labelMaps.value.get(item.typeID) ?? new Map(),
          t: (key) => i18n.t(key),
        })],
      })),
  );
});

const baseGroups = computed(() => mergeColumns(baseColumns.value));
/** 按选中的属性给物品排序；纵向是列顺序、横向是行顺序 */
const order = computed(() => sortOrder(baseGroups.value, sort.value, baseColumns.value.length));
const columns = computed(() => order.value.map((index) => baseColumns.value[index]!));
const groups = computed(() => permuteGroups(baseGroups.value, order.value));
const visibleGroups = computed(() => (onlyDiff.value ? onlyDifferent(groups.value) : groups.value));

/** 每个属性的着色在渲染两种排版时共用，按（分组, 行）缓存 */
const toneCache = computed(() => {
  const map = new Map<string, ReturnType<typeof rowTones>>();
  for (const group of groups.value) {
    for (const row of group.rows) {
      map.set(`${group.key}/${row.id}`, rowTones(row));
    }
  }
  return map;
});
const tonesOf = (groupKey: string, row: CompareRow) => toneCache.value.get(`${groupKey}/${row.id}`) ?? [];

const flatRows = computed(() =>
  visibleGroups.value.flatMap((group) =>
    group.rows.map((row) => ({
      key: `${group.key}/${row.id}`,
      groupTitle: group.title,
      row,
      tones: tonesOf(group.key, row),
    })),
  ),
);

const metaText = (column: CompareColumn): string => {
  const parts: string[] = [];
  if (column.metaGroupID !== undefined && i18n.te(`types.compare.meta.${column.metaGroupID}`)) {
    parts.push(i18n.t(`types.compare.meta.${column.metaGroupID}`));
  }
  if (column.metaLevel !== undefined) {
    parts.push(i18n.t('types.compare.metaLevel', { level: column.metaLevel }));
  }
  return parts.join(' · ');
};
</script>

<style scoped>
.compare-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s4) var(--s6);
  margin-bottom: var(--s4);
}

.compare-switch {
  display: inline-flex;
  align-items: center;
  gap: var(--s3);
  cursor: pointer;
}

.compare-note {
  margin: 0;
  color: var(--muted);
  font-size: 0.85em;
}

.compare-scroll {
  overflow-x: auto;
}

.compare-table {
  width: 100%;
  border-collapse: collapse;
}

.compare-table th,
.compare-table td {
  padding: var(--s3) var(--s4);
  border-bottom: 1px solid var(--line-soft);
}

.compare-corner,
.compare-label {
  position: sticky;
  left: 0;
  z-index: 1;
  min-width: 120px;
  max-width: 180px;
  background: var(--panel, #11161a);
  color: var(--muted);
  font-weight: normal;
  text-align: left;
}

.compare-head {
  min-width: 120px;
  vertical-align: bottom;
  text-align: right;
  font-weight: normal;
}

.compare-head.is-current {
  box-shadow: inset 0 -2px 0 var(--accent);
}

.compare-head > * {
  display: block;
}

.compare-meta,
.compare-current {
  color: var(--muted);
  font-size: var(--t-xs);
}

.compare-current {
  color: var(--accent);
}

.compare-group th {
  padding-top: var(--s5);
  color: var(--muted);
  font-size: var(--t-xs);
  font-weight: normal;
  letter-spacing: 0.08em;
  text-align: left;
  text-transform: uppercase;
}

.compare-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s3) var(--s4);
  margin: 0 0 var(--s4);
}

.legend-chip {
  font-size: var(--t-xs);
  font-weight: 600;
}

.legend-chip.is-good {
  color: rgb(88, 196, 120);
}

.legend-chip.is-bad {
  color: rgb(240, 104, 96);
}

.is-horizontal .compare-head {
  min-width: 96px;
  vertical-align: bottom;
}

.is-horizontal thead .compare-head,
.is-horizontal thead .compare-corner {
  position: sticky;
  top: 0;
  background: var(--panel, #11161a);
}

.is-horizontal thead .compare-corner {
  z-index: 2;
}

.compare-sort {
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: inherit;
  cursor: pointer;
}

.compare-sort:hover {
  color: var(--accent);
}

.compare-sort-mark {
  color: var(--accent);
}

.compare-attr-name {
  color: var(--text);
}

.compare-item > * {
  display: block;
}

.compare-item.is-current {
  box-shadow: inset 2px 0 0 var(--accent);
}

@media (width <= 600px) {
  .compare-corner,
  .compare-label {
    min-width: 88px;
    max-width: 104px;
    font-size: 0.9em;
  }

  .compare-head {
    min-width: 104px;
  }
}
</style>
