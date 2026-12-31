<script setup lang="ts">
import { computed, provide, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { EyeOff } from '@vicons/tabler';
import {
  getDogmaAttributeCategories,
  getDogmaAttributes,
  getDogmaUnits,
  getGroup,
  getRequiredSkills,
  getTypeBonus,
  getTypeDogma,
  pickText,
  type SdeDogmaAttribute,
  type SdeDogmaUnit,
  type SdeType,
  type SdeTypeBonus,
  type SdeTypeDogma,
} from '@/core/sde';
import { getVariantIds } from '@/core/sde/variations';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useBrowseStore } from '@/modules/items/store/BrowseStore';
import EveHtml from '@/shared/ui/EveHtml.vue';
import { TypeMarketPanel } from '@/modules/market';
import { isMarketTradable } from '@/modules/market';
import TypeBonuses from './TypeBonuses.vue';
import { cssColor, TRAIT_COLORS } from '@/shared/eve-text/palette';
import { highlightImplant } from '../domain/implantBonus';
import ResistBar from '@/shared/fit/ResistBar.vue';
import SensorIcon from '@/shared/type/SensorIcon.vue';
import {
  buildAttributeGroups,
  resolveLinkedNames,
  type ResolvedLabel,
} from './attributeModel';
import TypeCompare from './TypeCompare.vue';
import TypeSkills from './TypeSkills.vue';
import TypeRawData from './TypeRawData.vue';
import TypeIdTag from '@/shared/type/TypeIdTag.vue';
import { SHOW_UNPUBLISHED } from '@/shared/type/showUnpublished';
import { keepOnBack } from '@/shared/back/pageMemory';

const i18n = useI18n();
const langStore = useLanguageStore();
const browse = useBrowseStore();
const props = defineProps({
  type: {
    type: Object as () => SdeType | undefined,
    default: undefined,
  },
  /** 打开时先显示的标签（市场页的按钮用）；这个物品没有那个标签时退回描述 */
  initialTab: {
    type: String,
    default: 'description',
  },
});

// 详情页里（所有标签）的物品名后面都带 typeID 角标
provide(SHOW_UNPUBLISHED, true);

const lang = computed(() => langStore.getNameLang());
/** 数字格式和说明文字跟随界面语言 */
const uiLang = computed(() => langStore.getShortLocale() ?? 'en');

/** 当前标签；换物品时回到第一个（描述），避免停在新物品没有的标签上 */
const activeTab = ref(props.initialTab);
const keptTab = keepOnBack(`item.tab.${props.type?.typeID}`, activeTab);
watch(() => props.type?.typeID, () => (activeTab.value = props.initialTab));
// 物品的主要标签要等登记表判断完才知道；用户已经换过标签就不再动
watch(
  () => props.initialTab,
  (next, previous) => {
    if (activeTab.value === previous && !keptTab()) activeTab.value = next;
  },
);
/** 植入体和增效剂所在的分类 */
const IMPLANT_CATEGORY = 20;
const isImplant = ref(false);
watch(
  () => props.type?.groupID,
  async (groupID) => {
    const group = groupID ? await getGroup(groupID).catch(() => undefined) : undefined;
    if (props.type?.groupID === groupID) isImplant.value = group?.categoryID === IMPLANT_CATEGORY;
  },
  { immediate: true },
);
const description = computed(() => {
  const text = props.type ? pickText(props.type.description, uiLang.value) : '';
  return isImplant.value ? highlightImplant(text) : text;
});

const loading = ref(false);
const dogma = ref<SdeTypeDogma>();
const bonus = ref<SdeTypeBonus>();
const attributes = ref<Map<number, SdeDogmaAttribute>>(new Map());
const units = ref<Map<number, SdeDogmaUnit>>(new Map());
const categoryNames = ref<Map<number, string>>(new Map());

const resolvedLabels = ref<Map<string, ResolvedLabel>>(new Map());

/** SDE 里有变体关系（同一变种家族不止自己）才显示对比标签 */
const hasVariants = ref(false);
watch(
  () => props.type?.typeID,
  async (typeID) => {
    hasVariants.value = false;
    if (typeID === undefined) {
      return;
    }
    try {
      const ids = await getVariantIds(typeID);
      if (props.type?.typeID === typeID) {
        hasVariants.value = ids.length > 1;
      }
    } catch {
      hasVariants.value = false;
    }
  },
  { immediate: true },
);

const tradable = computed(() => isMarketTradable(props.type));
const canCompare = computed(
  () => hasVariants.value && (dogma.value?.dogmaAttributes.length ?? 0) > 0,
);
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

const groups = computed(() =>
  buildAttributeGroups(dogma.value, {
    attributes: attributes.value,
    units: units.value,
    categoryNames: categoryNames.value,
    lang: uiLang.value,
    nameLang: lang.value,
    labels: resolvedLabels.value,
    showUnpublished: browse.showUnpublished,
    t: (key) => i18n.t(key),
  }),
);
/** 有能显示的属性才有“属性”标签：虫洞等物品的属性全是未发布的 */
const hasAttributes = computed(() => groups.value.length > 0);

const resolveLabels = async () => {
  const source = dogma.value;
  const labels = await resolveLinkedNames(source, attributes.value, browse.showUnpublished);
  if (source === dogma.value) resolvedLabels.value = labels;
};
watch(
  () => browse.showUnpublished,
  () =>
    resolveLabels().catch((error) => console.error('SDE linked names failed:', error)),
);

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
    await resolveLabels();
  } catch (error) {
    console.error('SDE doctrine query failed:', error);
  } finally {
    loading.value = false;
  }
};

watch(() => props.type?.typeID, load, { immediate: true });

// 要求的标签这个物品没有（没有可对比的变体、没有属性）时退回描述
watch([loading, canCompare, hasAttributes], () => {
  if (loading.value) return;
  const missing =
    (activeTab.value === 'compare' && !canCompare.value) ||
    (activeTab.value === 'attributes' && !hasAttributes.value);
  if (missing) activeTab.value = 'description';
});

/** 换行照原文 */
const descriptionStyle = { color: cssColor(TRAIT_COLORS.description), whiteSpace: 'pre-wrap' as const };
</script>

<template>
  <n-tabs v-model:value="activeTab" type="line" animated>
    <!-- 固定在标签行最右，标签多到要横向滚动时也不动 -->
    <template #suffix><TypeRawData :type="type" /></template>

    <n-tab-pane name="description" :tab="i18n.t('types.attributes.overview')">
      <div class="type-overview">
        <div class="prose" :style="descriptionStyle">
          <EveHtml :text="description" />
        </div>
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
          <div v-for="row in group.rows" :key="row.id" class="field-row" :class="{ 'attr-raw': row.unpublished }">
            <span class="field-label"
              >{{ row.name
              }}<n-icon
                v-if="row.unpublished"
                class="attr-unpublished"
                role="img"
                :title="i18n.t('types.unpublished')"
                :aria-label="i18n.t('types.unpublished')"
                ><EyeOff /></n-icon
            ></span>
            <ResistBar v-if="row.resist" class="attr-value attr-resist" :values="row.resist" />
            <span v-else-if="row.sensor" class="field-value attr-value num">
              <SensorIcon :type="row.sensor.type" />
              {{ row.value }}
            </span>
            <RouterLink
              v-else-if="row.link"
              class="field-value attr-value num attr-link"
              :to="{ name: row.link.name, params: row.link.params }"
            >
              {{ row.value
              }}<TypeIdTag
                v-if="row.link.name === 'types-showinfo'"
                :type-id="Number(row.link.params.typeid)"
              />
            </RouterLink>
            <span v-else class="field-value attr-value num">{{ row.value }}</span>
          </div>
        </div>
      </div>
    </n-tab-pane>

    <n-tab-pane v-if="hasSkills" name="skills" :tab="i18n.t('types.attributes.skills')">
      <TypeSkills :dogma="dogma" />
    </n-tab-pane>

    <!-- 注册表标签（被使用、配合使用、工业、流程…）与上面的标签并列，由 MarketView 通过插槽传入 -->
    <slot name="extra" />

    <!-- 点开对比标签才挂载并读取同组变体的 dogma -->
    <n-tab-pane
      v-if="canCompare"
      name="compare"
      :tab="i18n.t('types.compare.tab')"
      display-directive="show:lazy"
    >
      <TypeCompare :type="type" />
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
.attr-value {
  justify-self: end;
  text-align: right;
}

/* 未发布属性多是没有空格的英文名，名称占满剩余宽度，不从中间断开 */
.attr-raw {
  grid-template-columns: minmax(0, 1fr) auto;
}

.attr-unpublished {
  margin-left: 0.3em;
  color: var(--warn);
  vertical-align: -0.125em;
}

.attr-resist {
  width: 200px;
  max-width: 100%;
}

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
