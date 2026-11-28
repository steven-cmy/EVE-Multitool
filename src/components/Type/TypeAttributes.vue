<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  getDogmaAttributeCategories,
  getDogmaAttributes,
  getDogmaUnits,
  getTypeDogma,
  pickLocale,
  type SdeDogmaAttribute,
  type SdeDogmaUnit,
  type SdeType,
  type SdeTypeDogma,
} from '@/api/sde';
import { useLanguageStore } from '@/stores/LanguageStore';
import EVEMarkup from '../EVEMarkup.vue';

const i18n = useI18n();
const langStore = useLanguageStore();
const props = defineProps({
  type: {
    type: Object as () => SdeType | undefined,
    default: undefined,
  },
});

const OTHER_CATEGORY = -1;

const lang = computed(() => langStore.getShortLocale() ?? 'en');
const description = computed(() =>
  props.type ? pickLocale(props.type.description, lang.value) : '',
);

const loading = ref(false);
const dogma = ref<SdeTypeDogma>();
const attributes = ref<Map<number, SdeDogmaAttribute>>(new Map());
const units = ref<Map<number, SdeDogmaUnit>>(new Map());
const categoryNames = ref<Map<number, string>>(new Map());

interface AttributeRow {
  attributeID: number;
  name: string;
  value: string;
  unit: string;
}

interface AttributeGroup {
  key: string;
  title: string;
  rows: AttributeRow[];
}

const hasAttributes = computed(() => (dogma.value?.dogmaAttributes.length ?? 0) > 0);

const groups = computed<AttributeGroup[]>(() => {
  const byCategory = new Map<number, AttributeRow[]>();

  for (const entry of dogma.value?.dogmaAttributes ?? []) {
    const attribute = attributes.value.get(entry.attributeID);
    if (!attribute || !attribute.published) {
      continue;
    }
    const categoryID = attribute.attributeCategoryID ?? OTHER_CATEGORY;
    const rows = byCategory.get(categoryID) ?? [];
    rows.push({
      attributeID: attribute.attributeID,
      name: pickLocale(attribute.displayName, lang.value) || attribute.name,
      value: Number.isFinite(entry.value) ? entry.value.toLocaleString(lang.value) : String(entry.value),
      unit: attribute.unitID
        ? pickLocale(units.value.get(attribute.unitID)?.displayName, lang.value)
        : '',
    });
    byCategory.set(categoryID, rows);
  }

  return [...byCategory.entries()]
    .sort((a, b) => {
      if (a[0] === OTHER_CATEGORY) return 1;
      if (b[0] === OTHER_CATEGORY) return -1;
      return a[0] - b[0];
    })
    .map(([categoryID, rows]) => ({
      key: String(categoryID),
      title:
        categoryID === OTHER_CATEGORY
          ? i18n.t('types.attributes.other')
          : (categoryNames.value.get(categoryID) ?? String(categoryID)),
      rows,
    }));
});

const load = async () => {
  dogma.value = undefined;
  if (!props.type) {
    return;
  }
  loading.value = true;
  try {
    const typeID = props.type.typeID;
    const [typeDogma, attributeMap, unitMap, categoryMap] = await Promise.all([
      getTypeDogma(typeID),
      getDogmaAttributes(),
      getDogmaUnits(),
      getDogmaAttributeCategories(),
    ]);
    dogma.value = typeDogma;
    attributes.value = attributeMap;
    units.value = unitMap;
    categoryNames.value = new Map(
      [...categoryMap.values()].map((category) => [category.categoryID, category.name]),
    );
  } catch (error) {
    console.error('SDE doctrine query failed:', error);
  } finally {
    loading.value = false;
  }
};

watch(() => props.type?.typeID, load, { immediate: true });
</script>
<template>
  <n-tabs type="card" animated>
    <n-tab-pane name="description" :tab="i18n.t('types.attributes.description')">
      <EVEMarkup :html="description" />
    </n-tab-pane>
    <n-tab-pane name="attributes" :tab="i18n.t('types.attributes.attributes')">
      <n-spin v-if="loading" size="small" />
      <n-empty
        v-else-if="!hasAttributes"
        :description="i18n.t('types.attributes.attributes')"
      />
      <n-collapse v-else :default-expanded-names="groups.map((group) => group.key)">
        <n-collapse-item v-for="group in groups" :key="group.key" :title="group.title" :name="group.key">
          <div v-for="row in group.rows" :key="row.attributeID" class="attribute-row">
            <span>{{ row.name }}</span>
            <span class="attribute-value">{{ row.value }}</span>
            <span class="attribute-unit">{{ row.unit }}</span>
          </div>
        </n-collapse-item>
      </n-collapse>
    </n-tab-pane>
    <n-tab-pane name="raw" tab="RAW">
      <pre>{{ JSON.stringify(type, null, 2) }}</pre>
      <hr />
      <pre>{{ JSON.stringify(dogma, null, 2) }}</pre>
    </n-tab-pane>
  </n-tabs>
</template>

<style scoped>
.attribute-row {
  display: grid;
  grid-template-columns: 2fr 1fr 1fr;
  gap: 1rem;
  padding: 2px 0;
}
.attribute-value {
  text-align: end;
}
.attribute-unit {
  opacity: 0.7;
}
</style>
