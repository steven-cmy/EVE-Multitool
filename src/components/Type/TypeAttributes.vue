<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  getDogmaAttributeCategories,
  getDogmaAttributes,
  getDogmaUnits,
  getGroup,
  getRequiredSkills,
  getType,
  getTypeBonus,
  getTypeDogma,
  pickLocale,
  type Localized,
  type SdeDogmaAttribute,
  type SdeDogmaUnit,
  type SdeType,
  type SdeTypeBonus,
  type SdeTypeDogma,
} from '@/api/sde';
import { formatAttributeValue, type AttributeLink } from '@/api/sde/format';
import { useLanguageStore } from '@/stores/LanguageStore';
import EveHtml from '@/components/EveHtml.vue';
import TypeMarketPanel from '@/components/Market/TypeMarketPanel.vue';
import { isMarketTradable } from '@/components/Market/tradable';
import TypeBonuses from './TypeBonuses.vue';
import TypeSkills from './TypeSkills.vue';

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
const bonus = ref<SdeTypeBonus>();
const attributes = ref<Map<number, SdeDogmaAttribute>>(new Map());
const units = ref<Map<number, SdeDogmaUnit>>(new Map());
const categoryNames = ref<Map<number, string>>(new Map());

interface ResolvedLabel {
  localized?: Localized;
  fallback?: string;
}

const resolvedLabels = ref<Map<string, ResolvedLabel>>(new Map());

interface AttributeRow {
  attributeID: number;
  name: string;
  value: string;
  link?: AttributeLink;
}

interface AttributeGroup {
  key: string;
  title: string;
  rows: AttributeRow[];
}

const tradable = computed(() => isMarketTradable(props.type));
const hasAttributes = computed(() => (dogma.value?.dogmaAttributes.length ?? 0) > 0);
const hasSkills = computed(() => getRequiredSkills(dogma.value).length > 0);
const hasBonuses = computed(() => {
  const data = bonus.value;
  if (!data) {
    return false;
  }
  return Boolean(
    data.types?.length || data.roleBonuses?.length || data.miscBonuses?.length,
  );
});

const labelFor = (key: string, fallback: string): string => {
  const resolved = resolvedLabels.value.get(key);
  if (!resolved) {
    return fallback;
  }
  const localized = pickLocale(resolved.localized, lang.value);
  return localized || resolved.fallback || fallback;
};

const groups = computed<AttributeGroup[]>(() => {
  const byCategory = new Map<number, AttributeRow[]>();

  for (const entry of dogma.value?.dogmaAttributes ?? []) {
    const attribute = attributes.value.get(entry.attributeID);
    if (!attribute || !attribute.published) {
      continue;
    }

    const categoryID = attribute.attributeCategoryID ?? OTHER_CATEGORY;
    const rows = byCategory.get(categoryID) ?? [];
    const unitName = pickLocale(units.value.get(attribute.unitID ?? -1)?.displayName, lang.value);
    const formatted = formatAttributeValue(
      entry.value,
      attribute.unitID,
      lang.value,
      unitName,
    );
    const needsName =
      attribute.unitID === 115 || attribute.unitID === 116 || attribute.unitID === 119;
    const valueKey = attribute.unitID ? `${attribute.unitID}:${entry.value}` : '';

    rows.push({
      attributeID: attribute.attributeID,
      name: pickLocale(attribute.displayName, lang.value) || attribute.name,
      value: needsName ? labelFor(valueKey, formatted.text) : formatted.text,
      link: needsName ? formatted.link : undefined,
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

const resolveLinkedNames = async (
  typeDogma: SdeTypeDogma | undefined,
  attributeMap: Map<number, SdeDogmaAttribute>,
): Promise<Map<string, ResolvedLabel>> => {
  const resolved = new Map<string, ResolvedLabel>();
  if (!typeDogma) {
    return resolved;
  }

  const tasks: Promise<void>[] = [];

  for (const entry of typeDogma.dogmaAttributes) {
    const attribute = attributeMap.get(entry.attributeID);
    if (!attribute?.published || !attribute.unitID) {
      continue;
    }
    const key = `${attribute.unitID}:${entry.value}`;

    if (attribute.unitID === 115) {
      tasks.push(
        getGroup(entry.value).then((group) => {
          if (group) {
            resolved.set(key, { localized: group.name });
          }
        }),
      );
    } else if (attribute.unitID === 116) {
      tasks.push(
        getType(entry.value).then((type) => {
          if (type) {
            resolved.set(key, { localized: type.name });
          }
        }),
      );
    } else if (attribute.unitID === 119) {
      const target = attributeMap.get(entry.value);
      if (target) {
        resolved.set(key, { localized: target.displayName, fallback: target.name });
      }
    }
  }

  await Promise.all(tasks);
  return resolved;
};

const load = async () => {
  dogma.value = undefined;
  bonus.value = undefined;
  resolvedLabels.value = new Map();
  if (!props.type) {
    return;
  }
  loading.value = true;
  try {
    const typeID = props.type.typeID;
    const [typeDogma, typeBonus, attributeMap, unitMap, categoryMap] = await Promise.all([
      getTypeDogma(typeID),
      getTypeBonus(typeID),
      getDogmaAttributes(),
      getDogmaUnits(),
      getDogmaAttributeCategories(),
    ]);
    dogma.value = typeDogma;
    bonus.value = typeBonus;
    attributes.value = attributeMap;
    units.value = unitMap;
    categoryNames.value = new Map(
      [...categoryMap.values()].map((category) => [category.categoryID, category.name]),
    );
    resolvedLabels.value = await resolveLinkedNames(typeDogma, attributeMap);
  } catch (error) {
    console.error('SDE doctrine query failed:', error);
  } finally {
    loading.value = false;
  }
};

watch(() => props.type?.typeID, load, { immediate: true });
</script>

<template>
  <n-tabs type="line" animated>
    <n-tab-pane name="description" :tab="i18n.t('types.attributes.overview')">
      <div class="type-overview">
        <div class="prose"><EveHtml :text="description" /></div>
        <TypeBonuses v-if="hasBonuses" class="type-overview-bonuses" :bonus="bonus" :units="units" />
      </div>
    </n-tab-pane>

    <n-tab-pane
      v-if="hasAttributes"
      name="attributes"
      :tab="i18n.t('types.attributes.attributes')"
    >
      <n-spin v-if="loading" size="small" />
      <div v-else class="attr-groups">
        <div v-for="group in groups" :key="group.key" class="attr-group">
          <div class="attr-group-title">
            <span>{{ group.title }}</span>
            <span class="attr-group-count">{{ group.rows.length }}</span>
          </div>
          <div
            v-for="row in group.rows"
            :key="row.attributeID"
            class="field-row"
          >
            <span class="field-label">{{ row.name }}</span>
            <RouterLink
              v-if="row.link"
              class="field-value num attr-link"
              :to="{ name: row.link.name, params: row.link.params }"
            >
              {{ row.value }}
            </RouterLink>
            <span v-else class="field-value num">{{ row.value }}</span>
          </div>
        </div>
      </div>
    </n-tab-pane>

    <n-tab-pane v-if="hasSkills" name="skills" :tab="i18n.t('types.attributes.skills')">
      <TypeSkills :dogma="dogma" />
    </n-tab-pane>

    <!-- 点开市场标签才挂载（订单与统计随之加载），看过之后保留状态 -->
    <n-tab-pane
      v-if="tradable"
      name="market"
      :tab="i18n.t('types.attributes.market')"
      display-directive="show:lazy"
    >
      <TypeMarketPanel :type="type" />
    </n-tab-pane>
  </n-tabs>
</template>

<style scoped>
.attr-link {
  color: var(--accent);
  text-decoration: none;
}

.type-overview {
  display: flex;
  flex-direction: column;
  gap: var(--s5);
}

.type-overview-bonuses {
  padding-top: var(--s3);
  border-top: 1px solid var(--line-soft);
}

.attr-link:hover {
  text-decoration: underline;
}
</style>
