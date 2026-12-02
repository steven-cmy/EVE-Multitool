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
        <span v-if="truncated" class="compare-note">
          {{ i18n.t('types.compare.truncated', { count: columns.length }) }}
        </span>
      </div>

      <div class="compare-scroll">
        <table class="compare-table">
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
                <TypeLabel :type-id="column.typeID" :name="column.name" :icon="false" />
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
              <th class="compare-label" scope="row">{{ row.name }}</th>
              <td
                v-for="(cell, index) in row.cells"
                :key="columns[index]!.typeID"
                class="compare-cell num"
                :class="{ 'is-current': columns[index]!.typeID === type?.typeID }"
              >
                <template v-if="!cell">—</template>
                <ResistBar v-else-if="cell.resist" :values="cell.resist" class="compare-resist" />
                <template v-else-if="cell.sensor">
                  <SensorIcon :type="cell.sensor.type" />{{ cell.value }}
                </template>
                <RouterLink
                  v-else-if="cell.link"
                  class="compare-link"
                  :to="{ name: cell.link.name, params: cell.link.params }"
                >
                  {{ cell.value }}
                </RouterLink>
                <template v-else>{{ cell.value }}</template>
              </td>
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
  getSearchRowMap,
  getTypeDogma,
  pickLocale,
  type SdeSearchRow,
  type SdeType,
} from '@/api/sde';
import { useLanguageStore } from '@/stores/LanguageStore';
import ResistBar from './ResistBar.vue';
import SensorIcon from './SensorIcon.vue';
import TypeLabel from './TypeLabel.vue';
import { buildAttributeGroups, resolveLinkedNames } from './attributeModel';
import {
  mergeColumns,
  onlyDifferent,
  pickCompareCandidates,
  sortColumns,
  type CompareColumn,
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

interface Loaded {
  typeID: number;
  row: SdeSearchRow | undefined;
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
  if (!type || !type.marketGroupID) {
    return;
  }
  loading.value = true;
  try {
    const [rows, attributes, units, categories] = await Promise.all([
      getSearchRowMap(),
      getDogmaAttributes(),
      getDogmaUnits(),
      getDogmaAttributeCategories(),
    ]);
    const picked = pickCompareCandidates(
      rows.values(),
      type.typeID,
      type.groupID,
      type.marketGroupID,
    );
    const dogmas = await Promise.all(
      picked.ids.map((id) => getTypeDogma(id).catch(() => undefined)),
    );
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
      row: rows.get(id),
      dogma: dogmas[index],
    }));
    truncated.value = picked.truncated;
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

const nameOf = (item: Loaded): string => {
  if (item.typeID === props.type?.typeID) {
    return pickLocale(props.type.name, lang.value) || String(item.typeID);
  }
  const row = item.row;
  if (!row) {
    return String(item.typeID);
  }
  const names = row[5] as Record<string, string> | undefined;
  return (lang.value === 'zh' ? row[2] : names?.[lang.value]) || row[1] || String(item.typeID);
};

const valueOf = (dogma: Loaded['dogma'], attributeID: number): number | undefined =>
  dogma?.dogmaAttributes.find((entry) => entry.attributeID === attributeID)?.value;

const columns = computed<CompareColumn[]>(() => {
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
        metaGroupID: valueOf(item.dogma, META_GROUP),
        groups: buildAttributeGroups(item.dogma, {
          attributes: ctx.attributes,
          units: ctx.units,
          categoryNames: ctx.categoryNames,
          lang: lang.value,
          labels: labelMaps.value.get(item.typeID) ?? new Map(),
          t: (key) => i18n.t(key),
        }),
      })),
  );
});

const groups = computed(() => mergeColumns(columns.value));
const visibleGroups = computed(() => (onlyDiff.value ? onlyDifferent(groups.value) : groups.value));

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

.compare-cell {
  text-align: right;
  white-space: nowrap;
}

.compare-cell.is-current {
  background: rgba(255, 255, 255, 0.03);
}

.compare-resist {
  max-width: 180px;
}

.compare-link {
  color: var(--accent);
  text-decoration: none;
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
