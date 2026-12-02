<template>
  <section class="panel industry-page">
    <header class="industry-page-head">
      <div class="industry-page-title">
        <span class="industry-kicker">{{ i18n.t('industry.kicker') }}</span>
        <h1>{{ i18n.t('industry.title') }}</h1>
      </div>
    </header>

    <div class="industry-eve-body">
      <IndustrySchematic
        :activity="industryActivity"
        :title="schematicTitle"
        :rows="schematicRows"
        :blueprint-type-i-d="blueprint?.blueprintTypeID"
        :runs="runs"
        :max-runs="maxRuns"
        :max-runs-label="industryActivity === 'manufacturing' ? i18n.t('industry.maxRuns') : i18n.t('industry.runsRemaining')"
        :me="me"
        :te="te"
        :facility-name="facilityLabel"
        :facility-type-i-d="facilityTypeID"
        :product="schematicProduct"
        :outcomes="inventionOutcomes"
        :outcome-index="outcomeIndex"
        :probability="industryActivity === 'invention' ? outcomeProbability : undefined"
        :outcome-runs="inventionResult?.runs"
        :outcome-me="inventionResult?.me"
        :outcome-te="inventionResult?.te"
        :duration-text="schematicDuration"
        :cost="schematicCost"
        :available="activityAvailable"
        @update:runs="(value: number) => (runs = value)"
        @update:me="(value: number) => (me = value)"
        @update:te="(value: number) => (te = value)"
        @select-outcome="(value: number) => (outcomeIndex = value)"
        @select-activity="onActivitySelect"
        @appraise="onAppraise"
      />

      <nav class="industry-tabs">
  <button type="button" class="eve-tab" :class="{ 'is-active': industryTab === 'blueprints' }" @click="industryTab = 'blueprints'">{{ i18n.t('industry.tabs.blueprints') }}</button>
  <button type="button" class="eve-tab" :class="{ 'is-active': industryTab === 'facilities' }" @click="industryTab = 'facilities'">{{ i18n.t('industry.tabs.facilities') }}</button>
  <button type="button" class="eve-tab" :class="{ 'is-active': industryTab === 'jobs' }" @click="industryTab = 'jobs'">{{ i18n.t('industry.tabs.jobs') }}</button>
  <button type="button" class="eve-tab" :class="{ 'is-active': industryTab === 'research' }" @click="industryTab = 'research'">{{ i18n.t('industry.tabs.research') }}</button>
</nav>

<section v-show="industryTab === 'blueprints'" class="industry-tab-panel">
<div class="industry-controls">
  <TypePicker class="industry-product" :placeholder="i18n.t('industry.pickProduct')" @select="onProductSelected" />
  <label class="industry-field"><span>{{ i18n.t('industry.runs') }}</span><n-input-number v-model:value="runs" :min="1" :max="maxRuns" size="small" /></label>
  <label class="industry-field"><span>{{ i18n.t('industry.me') }}</span><n-input-number v-model:value="me" :min="0" :max="10" size="small" /></label>
  <label class="industry-field"><span>{{ i18n.t('industry.te') }}</span><n-input-number v-model:value="te" :min="0" :max="20" size="small" /></label>
</div>
      <n-alert v-if="error" type="error" :title="i18n.t('types.loadFailed')">{{ error }}</n-alert>
      <n-alert v-else-if="!loadingProduct && !blueprint" type="info">
        {{ i18n.t('industry.noBlueprint') }}
      </n-alert>

      <n-skeleton v-if="loadingProduct" text :repeat="4" />

        <template v-if="result && blueprint">
        <div class="industry-cards">
          <div class="industry-card">
            <span class="industry-card-title">{{ i18n.t('industry.jobCost') }}</span>
            <b class="industry-stat num"><PriceText :value="result.jobCost" /></b>
            <details class="industry-breakdown">
              <summary>{{ i18n.t('industry.breakdown') }}</summary>
              <div class="industry-breakdown-row"><span>EIV</span><span class="num"><PriceText :value="result.eiv" /></span></div>
              <div class="industry-breakdown-row"><span>{{ i18n.t('industry.costIndex') }}</span><span class="num"><PriceText :value="result.costBreakdown.costIndexPart" /></span></div>
              <div class="industry-breakdown-row"><span>{{ i18n.t('industry.facilityTax') }}</span><span class="num"><PriceText :value="result.costBreakdown.facilityTax" /></span></div>
              <div class="industry-breakdown-row"><span>{{ i18n.t('industry.scc') }}</span><span class="num"><PriceText :value="result.costBreakdown.sccSurcharge" /></span></div>
              <div class="industry-breakdown-row"><span>{{ i18n.t('industry.alphaTax') }}</span><span class="num"><PriceText :value="result.costBreakdown.alphaTax" /></span></div>
            </details>
          </div>

          <div class="industry-card">
            <span class="industry-card-title">{{ i18n.t('industry.profit') }}</span>
            <b class="industry-stat num" :class="{ 'is-negative': result.profit < 0 }">
              <PriceText :value="result.profit" />
            </b>
            <span class="industry-card-note">
              {{ i18n.t('industry.materialCost') }} <PriceText inline :value="result.materialCost" />
            </span>
          </div>
        </div>
        <div class="industry-materials">
          <h3>{{ i18n.t('industry.materials') }}</h3>
          <div class="industry-material-grid">
            <div
              v-for="material in result.materials"
              :key="material.typeID"
              class="industry-material"
              :class="{ 'is-missing': !materialPrices.has(material.typeID) }"
              :title="materialTooltip(material)"
            >
              <TypeImage :typeid="material.typeID" />
              <span class="industry-material-qty num">{{ formatCompact(material.quantity) }}</span>
              <TypeLabel class="industry-material-name" :type-id="material.typeID" :name="materialName(material.typeID)" :icon="false" />
            </div>
          </div>
        </div>
        </template>
</section>

<section v-show="industryTab === 'facilities'" class="industry-tab-panel">
      <MarketLocationPicker />
      <div class="industry-controls">
        <label class="industry-field">
          <span>{{ i18n.t('industry.facility') }}</span>
          <n-select v-model:value="structureKind" :options="structureOptions" size="small" />
        </label>
        <label class="industry-field industry-field-wide">
          <span>{{ i18n.t('industry.system') }}</span>
          <n-select
            v-model:value="systemId"
            :options="systemOptions"
            size="small"
            filterable
            remote
            :loading="systemLoading"
            :placeholder="i18n.t('industry.systemPlaceholder')"
            @search="onSystemSearch"
          />
        </label>
        <label class="industry-field">
          <span>{{ i18n.t('industry.tax') }}</span>
          <n-input-number v-model:value="taxPercent" :min="0" :max="100" :precision="4" size="small">
            <template #suffix>%</template>
          </n-input-number>
        </label>
        <label class="industry-field">
          <span>{{ i18n.t('industry.industrySkill') }}</span>
          <n-input-number v-model:value="industrySkill" :min="0" :max="5" size="small" />
        </label>
        <label class="industry-field">
          <span>{{ i18n.t('industry.advancedIndustrySkill') }}</span>
          <n-input-number v-model:value="advancedIndustrySkill" :min="0" :max="5" size="small" />
        </label>
        <label class="industry-field industry-check">
          <span>{{ i18n.t('industry.alpha') }}</span>
          <n-switch v-model:value="alpha" size="small" />
        </label>
        <div class="industry-field">
          <span>{{ i18n.t('industry.materialPrice') }}</span>
          <PriceBasisPicker v-model="materialBasis" />
        </div>
        <div class="industry-field">
          <span>{{ i18n.t('industry.productPrice') }}</span>
          <PriceBasisPicker v-model="productBasis" />
        </div>
      </div>
</section>

<section v-show="industryTab === 'jobs'" class="industry-tab-panel">
        <div class="industry-tree" v-if="productType">
          <div class="industry-tree-head">
            <h3>{{ i18n.t('industry.tree.title') }}</h3>
            <span v-if="tree" class="industry-tree-total num"><PriceText :value="tree.totalCost" /></span>
            <n-button v-if="tree" size="tiny" @click="copyPurchases">{{ i18n.t('industry.tree.copy') }}</n-button>
            <span v-if="treeCopied" class="industry-card-note">{{ i18n.t('industry.tree.copied') }}</span>
          </div>

          <div class="industry-tree-controls">
            <label>{{ i18n.t('industry.tree.depth') }}
              <n-input-number v-model:value="treeDepth" size="tiny" :min="1" :max="6" />
            </label>
            <label>ME
              <n-input-number v-model:value="treeMe" size="tiny" :min="0" :max="10" />
            </label>
            <label>TE
              <n-input-number v-model:value="treeTe" size="tiny" :min="0" :max="20" />
            </label>
            <n-button size="tiny" type="primary" :loading="treeLoading" @click="buildManufacturingTree">
              {{ i18n.t('industry.tree.build') }}
            </n-button>
            <span v-if="treeError" class="industry-card-note is-negative">{{ treeError }}</span>
          </div>

          <div v-if="tree" class="industry-tree-list">
            <div
              v-for="row in treeRows"
              :key="row.key"
              class="industry-tree-row"
              :style="{ paddingLeft: `${row.depth * 18}px` }"
            >
              <span class="industry-tree-name">
                {{ row.leaf ? '🛒' : '🏭' }}
                <TypeLabel :type-id="row.typeID" :name="treeName(row.typeID)" :icon="false" />
              </span>
              <span class="num">×{{ row.quantity }}</span>
              <span v-if="row.extra > 0" class="industry-tree-extra">
                {{ i18n.t('industry.tree.extra', { count: row.extra }) }}
              </span>
              <span class="num industry-tree-cost"><PriceText :value="row.cost" /></span>
            </div>
          </div>

          <div v-if="tree && tree.purchases.length > 0" class="industry-tree-purchases">
            <h4>{{ i18n.t('industry.tree.purchases') }}</h4>
            <div v-for="entry in tree.purchases" :key="entry.typeID" class="industry-tree-row">
              <span class="industry-tree-name"><TypeLabel :type-id="entry.typeID" :name="treeName(entry.typeID)" :icon="false" /></span>
              <span class="num">×{{ entry.quantity }}</span>
              <span class="num industry-tree-cost"><PriceText :value="entry.cost" /></span>
            </div>
          </div>
        </div>

</section>

<section v-show="industryTab === 'research'" class="industry-tab-panel">
        <div class="industry-tree industry-invention" v-if="inventionData?.products?.length">
          <div class="industry-tree-head">
            <h3>{{ i18n.t('industry.invention.title') }}</h3>
            <span v-if="inventionResult" class="industry-tree-total num">
              {{ i18n.t('industry.invention.chance') }}
              {{ (inventionResult.probability * 100).toFixed(1) }}%
            </span>
          </div>

          <div class="industry-tree-controls">
            <label :title="invSkillNames[0]">
              {{ i18n.t('industry.invention.encryption') }}
              <n-input-number v-model:value="invEncryption" size="tiny" :min="0" :max="5" />
            </label>
            <label :title="invSkillNames[1]">
              {{ i18n.t('industry.invention.science1') }}
              <n-input-number v-model:value="invScience1" size="tiny" :min="0" :max="5" />
            </label>
            <label :title="invSkillNames[2]">
              {{ i18n.t('industry.invention.science2') }}
              <n-input-number v-model:value="invScience2" size="tiny" :min="0" :max="5" />
            </label>
            <TypePicker
              :value="decryptorTypeID"
              :filter="(row: SdeSearchRow) => row[4] === 35"
              :placeholder="i18n.t('industry.invention.decryptor')"
              class="industry-decryptor"
              @select="selectDecryptor"
            />
          </div>

          <div v-if="inventionResult" class="industry-invention-grid">
            <div class="industry-card">
              <span class="industry-card-title">{{ i18n.t('industry.invention.runs') }}</span>
              <b class="industry-stat num">{{ inventionResult.runs }}</b>
            </div>
            <div class="industry-card">
              <span class="industry-card-title">ME / TE</span>
              <b class="industry-stat num">{{ inventionResult.me }} / {{ inventionResult.te }}</b>
            </div>
            <div class="industry-card">
              <span class="industry-card-title">{{ i18n.t('industry.invention.attempt') }}</span>
              <b class="industry-stat num"><PriceText :value="inventionResult.attemptCost" /></b>
            </div>
            <div class="industry-card">
              <span class="industry-card-title">{{ i18n.t('industry.invention.expected') }}</span>
              <b class="industry-stat num"><PriceText :value="inventionResult.expectedCostPerBpc" /></b>
            </div>
          </div>
        </div>
        <div v-else class="eve-empty">{{ i18n.t('industry.noInvention') }}</div>

        <div class="industry-tree industry-esi-bp">
          <div class="industry-tree-head">
            <h3>{{ i18n.t('industry.esiBp.title') }}</h3>
          </div>
          <div class="industry-tree-controls">
            <n-input v-model:value="esiBpToken" size="tiny" type="password" :placeholder="i18n.t('fitting.editor.esi.token')" class="industry-token" />
            <n-input-number v-model:value="esiBpCharacterID" size="tiny" :placeholder="i18n.t('fitting.editor.esi.character')" />
            <n-button size="tiny" :loading="esiBpLoading" @click="fetchEsiBlueprints">
              {{ i18n.t('industry.esiBp.fetch') }}
            </n-button>
            <span v-if="esiBpError" class="industry-card-note is-negative">{{ esiBpError }}</span>
          </div>
          <div v-if="esiBpList.length > 0" class="industry-tree-list">
            <div v-for="entry in esiBpList.slice(0, 100)" :key="entry.item_id" class="industry-tree-row">
              <span class="industry-tree-name"><TypeLabel :type-id="entry.type_id" :name="String(esiBpNames.get(entry.type_id) ?? entry.type_id)" :icon="false" /></span>
              <span class="num">ME{{ entry.material_efficiency }} / TE{{ entry.time_efficiency }}</span>
              <span class="num">{{ i18n.t('industry.runs') }} {{ entry.runs === -1 ? '∞' : entry.runs }}</span>
              <n-button size="tiny" @click="useEsiBlueprint(entry)">{{ i18n.t('industry.esiBp.use') }}</n-button>
            </div>
          </div>
        </div>

</section>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { parseIndustryImport, type IndustryImport } from '@/tools/industry/importLink';
import { setPendingAppraisal } from '@/tools/appraisal/queue';
import {
  getBlueprint,
  getBlueprintByProduct,
  getEngineeringBonuses,
  getIndustrySystems,
  getSkillBonus,
  searchSystems,
  getSystemRow,
  systemRowName,
  type BlueprintActivity,
  type SdeBlueprint,
  type SdeSystemSearchRow,
} from '@/api/industry';
import type { SdeSearchRow } from '@/api/sde';
import { getGroup, getType, getTypeDogma, pickLocale, type SdeType } from '@/api/sde';
import { getMarketStatsBatch, getReferencePrices, type MarketStats } from '@/api/market';
import TypeImage from '@/components/Type/TypeImage.vue';
import PriceText from '@/components/Price/PriceText.vue';
import { formatPrice } from '@/components/Price/format';
import TypeLabel from '@/components/Type/TypeLabel.vue';
import TypePicker from '@/components/Type/TypePicker.vue';
import MarketLocationPicker from '@/components/Market/MarketLocationPicker.vue';
import PriceBasisPicker from '@/components/Market/PriceBasisPicker.vue';
import { basisPrice, parsePriceBasis, type PriceBasis } from '@/tools/market/priceBasis';
import type { ActivityKey, IndustryActivity } from '@/components/Industry/IndustryActivityBar.vue';
import IndustrySchematic, {
  type SchematicOutcome,
  type SchematicRow,
  type SchematicTile,
} from '@/components/Industry/IndustrySchematic.vue';
import { formatJobDuration } from '@/components/Industry/format';
import { useLanguageStore } from '@/stores/LanguageStore';
import { useMarketStore } from '@/stores/MarketStore';
import {
  ALPHA_TAX,
  FACILITY_TAX_NPC_DEFAULT,
  INDUSTRY_SKILL_TYPE_ID,
  INDUSTRY_TIME_ATTRIBUTE_ID,
  ADVANCED_INDUSTRY_SKILL_TYPE_ID,
  ADVANCED_INDUSTRY_TIME_ATTRIBUTE_ID,
  SCC_SURCHARGE,
  STRUCTURE_TYPE_IDS,
  type StructureKind,
} from '@/tools/industry/constants';
import { computeManufacturing, jobCost } from '@/tools/industry/manufacturing';
import { buildTree, formatPurchaseLine, type BuildNode, type BuildTreeResult, type TreeBlueprint } from '@/tools/industry/buildTree';
import {
  computeInvention,
  DECRYPTOR_ATTRIBUTES,
  type Decryptor,
} from '@/tools/industry/invention';
import {
  fetchCharacterBlueprints,
  type EsiBlueprint,
} from '@/api/esi/character';

const i18n = useI18n();
const router = useRouter();
const route = useRoute();

const onAppraise = (items: { typeID?: number; name: string; quantity: number }[]) => {
  if (items.length === 0) {
    return;
  }
  setPendingAppraisal(items);
  void router.push({ name: 'appraisal' });
};
const langStore = useLanguageStore();
const marketStore = useMarketStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const STORAGE_KEY = 'industry-params';

const productType = ref<SdeType>();
const blueprint = ref<SdeBlueprint>();
const baseMaterials = ref<{ typeID: number; quantity: number }[]>([]);
const baseTimeSeconds = ref(0);
const baseQuantity = ref(1);
const maxRuns = ref(1);
const runs = ref(1);
const me = ref(0);
const te = ref(0);
const structureKind = ref<StructureKind>('npc');
const systemId = ref<number>(30000142);
const systemRows = ref<SdeSystemSearchRow[]>([]);
const selectedSystemRow = ref<SdeSystemSearchRow>();
const systemLoading = ref(false);
const taxPercent = ref(FACILITY_TAX_NPC_DEFAULT * 100);
const alpha = ref(false);
const industrySkill = ref(5);
const advancedIndustrySkill = ref(5);
const materialBasis = ref<PriceBasis>('sellBest');
const productBasis = ref<PriceBasis>('sellBest');

const structureBonuses = ref({ material: 1, cost: 1, time: 1 });
const industryPerLevel = ref(-4);
const advancedPerLevel = ref(-3);

const materialTypes = ref<Map<number, SdeType>>(new Map());
const stats = ref<Map<number, MarketStats>>(new Map());
const adjustedPrices = ref<Map<number, number>>(new Map());
const costIndex = ref(0.1714);
const loadingProduct = ref(false);
const error = ref<string>();

const structureOptions = computed(() => [
  { value: 'npc', label: i18n.t('industry.facilityNpc') },
  { value: 'raitaru', label: 'Raitaru' },
  { value: 'azbel', label: 'Azbel' },
  { value: 'sotiyo', label: 'Sotiyo' },
]);

const systemOptions = computed(() =>
  // 搜索结果里不一定包含当前选中的星系，补上它，否则选择框只能显示 ID
  [
    ...(selectedSystemRow.value &&
    !systemRows.value.some((row) => row[0] === selectedSystemRow.value?.[0])
      ? [selectedSystemRow.value]
      : []),
    ...systemRows.value,
  ].map((row) => ({
    value: row[0],
    label: `${systemRowName(row, lang.value)} (${row[4].toFixed(2)})`,
  })),
);

const productName = computed(() =>
  productType.value ? pickLocale(productType.value.name, lang.value) : '',
);

const materialPrices = computed(() => {
  const prices = new Map<number, number>();
  for (const material of baseMaterials.value) {
    const entry = stats.value.get(material.typeID);
    if (entry) {
      prices.set(material.typeID, basisPrice(entry, materialBasis.value));
    }
  }
  return prices;
});

const result = computed(() => {
  if (!blueprint.value || baseMaterials.value.length === 0) {
    return undefined;
  }

  const computedResult = computeManufacturing({
    baseMaterials: baseMaterials.value,
    runs: runs.value,
    me: me.value,
    te: te.value,
    baseTimeSeconds: baseTimeSeconds.value,
    materialBonus: structureBonuses.value.material,
    costBonus: structureBonuses.value.cost,
    timeBonus: structureBonuses.value.time,
    skills: {
      industry: industrySkill.value,
      advancedIndustry: advancedIndustrySkill.value,
      industryPerLevel: industryPerLevel.value,
      advancedIndustryPerLevel: advancedPerLevel.value,
    },
    facilityTax: taxPercent.value / 100,
    sccSurcharge: SCC_SURCHARGE,
    alphaTax: ALPHA_TAX,
    alpha: alpha.value,
    costIndex: costIndex.value,
    adjustedPrices: adjustedPrices.value,
    materialPrices: materialPrices.value,
  });

  const productPrice = productType.value
    ? basisPrice(stats.value.get(productType.value.typeID), productBasis.value)
    : 0;
  const productValue = productPrice * baseQuantity.value * runs.value;

  return {
    ...computedResult,
    baseQuantity: baseQuantity.value,
    baseTimeSeconds: baseTimeSeconds.value,
    productValue,
    profit: productValue - computedResult.materialCost - computedResult.jobCost,
  };
});

const industryTab = ref<'blueprints' | 'facilities' | 'jobs' | 'research'>('blueprints');

const industryActivity = ref<IndustryActivity>('manufacturing');
/** typeID → 所属分类（用来把材料分到游戏里的三组） */
const materialCategories = ref<Map<number, { groupID: number; categoryID: number }>>(new Map());
/** 发明的数据核心 / 产物蓝图的名称缓存 */
const inventionTypes = ref<Map<number, SdeType>>(new Map());

/**
 * 材料分行规则（量自游戏截图，按顺序匹配，第一条命中即归入该行）：
 *  - 行星商品（分类 43）          → 行星行
 *  - 建筑组件等（组 334 …）       → 组件行
 *  - 矿物等其他材料（分类 4）     → 材料行（组 1996 深渊材料除外）
 *  - 其余（装备、工具、深渊材料） → 物品行
 */
const PLANETARY_CATEGORY_ID = 43;
const COMPONENT_GROUP_IDS = new Set([334, 873, 913, 428, 429, 1136]);
const MATERIAL_CATEGORY_ID = 4;
const ABYSSAL_GROUP_ID = 1996;

type ManufacturingRowKey = 'items' | 'minerals' | 'planetary' | 'components';

const classifyMaterial = (typeID: number): ManufacturingRowKey => {
  const info = materialCategories.value.get(typeID);
  if (!info) {
    return 'minerals';
  }
  if (info.categoryID === PLANETARY_CATEGORY_ID) {
    return 'planetary';
  }
  if (COMPONENT_GROUP_IDS.has(info.groupID)) {
    return 'components';
  }
  if (info.categoryID === MATERIAL_CATEGORY_ID && info.groupID !== ABYSSAL_GROUP_ID) {
    return 'minerals';
  }
  return 'items';
};

const unitPriceOf = (typeID: number): number | undefined => {
  const entry = stats.value.get(typeID);
  if (entry) {
    const best = basisPrice(entry, materialBasis.value);
    if (best > 0) {
      return best;
    }
  }
  return adjustedPrices.value.get(typeID);
};

const volumeOf = (typeID: number): number | undefined =>
  materialTypes.value.get(typeID)?.volume ?? inventionTypes.value.get(typeID)?.volume;

const makeTile = (typeID: number, quantity: number, name?: string): SchematicTile => ({
  typeID,
  quantity,
  name,
  unitPrice: unitPriceOf(typeID),
  volume: volumeOf(typeID),
});

const manufacturingRows = computed<SchematicRow[]>(() => {
  const order: ManufacturingRowKey[] = ['items', 'minerals', 'planetary', 'components'];
  const buckets = new Map<ManufacturingRowKey, SchematicTile[]>(order.map((key) => [key, []]));
  for (const material of result.value?.materials ?? []) {
    buckets
      .get(classifyMaterial(material.typeID))!
      .push(makeTile(material.typeID, material.quantity, materialName(material.typeID)));
  }
  return order.map((key, index) => ({
    key,
    icon: key,
    label: i18n.t(`industry.tip.${key}`),
    tiles: buckets.get(key)!,
    flex: index === 0 || index === order.length - 1,
  }));
});

const inventionRows = computed<SchematicRow[]>(() => {
  const materials = blueprint.value?.activities.invention?.materials ?? [];
  const cores = materials.map((material) => {
    const type = inventionTypes.value.get(material.typeID);
    return makeTile(material.typeID, material.quantity * runs.value, type ? pickLocale(type.name, lang.value) : undefined);
  });
  const optional: SchematicTile[] = decryptor.value
    ? [makeTile(decryptor.value.typeID, 1, decryptor.value.name)]
    : [{ typeID: 0, quantity: 0, placeholder: true }];
  return [
    { key: 'datacores', icon: 'datacores', label: i18n.t('industry.tip.datacores'), tiles: cores, flex: true },
    { key: 'optional', icon: 'optional', label: i18n.t('industry.tip.optional'), tiles: optional, flex: true },
  ];
});

const schematicRows = computed(() =>
  industryActivity.value === 'invention' ? inventionRows.value : manufacturingRows.value,
);

const outcomeIndex = ref(-1);
const inventionOutcomes = computed<SchematicOutcome[]>(() =>
  (inventionData.value?.products ?? []).map((product) => {
    const type = inventionTypes.value.get(product.typeID);
    return {
      typeID: product.typeID,
      name: type ? pickLocale(type.name, lang.value) : String(product.typeID),
      probability: product.probability,
    };
  }),
);

const outcomeProbability = computed(() => inventionResult.value?.probability);

const productCategoryID = ref(0);
const SHIP_CATEGORY_ID = 6;

const schematicTitle = computed(() => {
  if (!blueprint.value) {
    return i18n.t('industry.pickProduct');
  }
  return `${productName.value} ${i18n.t('industry.blueprintSuffix')}`;
});

const schematicProduct = computed(() => {
  if (industryActivity.value === 'invention') {
    const selected = inventionOutcomes.value[outcomeIndex.value];
    return {
      typeID: selected?.typeID,
      name: selected?.name ?? '',
      quantity: runs.value,
      isShip: false,
    };
  }
  const typeID = productType.value?.typeID;
  return {
    typeID,
    name: productName.value,
    quantity: result.value ? result.value.baseQuantity * runs.value : 1,
    isShip: productCategoryID.value === SHIP_CATEGORY_ID,
    unitPrice: typeID ? unitPriceOf(typeID) : undefined,
    volume: productType.value?.volume,
  };
});

const activityAvailable = computed<Record<ActivityKey, boolean>>(() => {
  const activities = blueprint.value?.activities ?? {};
  return {
    manufacturing: Boolean(activities.manufacturing),
    me: Boolean(activities.research_material),
    te: Boolean(activities.research_time),
    copying: Boolean(activities.copying),
    invention: Boolean(activities.invention),
    reaction: Boolean(activities.reaction),
  };
});

const inventionDurationSeconds = computed(() => {
  const base = blueprint.value?.activities.invention?.time ?? 0;
  return base * structureBonuses.value.time;
});

const schematicDuration = computed(() => {
  if (industryActivity.value === 'invention') {
    return blueprint.value ? formatJobDuration(inventionDurationSeconds.value) : '—';
  }
  return result.value ? formatJobDuration(result.value.timeSeconds) : '—';
});

const schematicCost = computed(() => {
  if (industryActivity.value === 'invention') {
    return inventionResult.value?.attemptCost;
  }
  return result.value?.jobCost;
});

const FACILITY_NPC_RENDER_TYPE_ID = 1529;
const facilityTypeID = computed(
  () => STRUCTURE_TYPE_IDS[structureKind.value] ?? FACILITY_NPC_RENDER_TYPE_ID,
);

const onActivitySelect = (next: IndustryActivity) => {
  industryActivity.value = next;
};

const systemLabel = computed(() => {
  const row = selectedSystemRow.value;
  return row ? systemRowName(row, lang.value) : '';
});

const facilityLabel = computed(() => {
  const kind = structureOptions.value.find((option) => option.value === structureKind.value)?.label ?? '—';
  return systemLabel.value ? `${systemLabel.value} - ${kind}` : kind;
});

/** 纯文本价格（title、示意图等不能放组件的地方）；页面里的价格一律用 PriceText */
const formatIsk = (value: number): string => formatPrice(value, i18n.locale.value);

const formatCompact = (value: number): string => {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 10_000) return `${(value / 1_000).toFixed(2)}K`;
  return value.toLocaleString(lang.value);
};

const materialName = (typeID: number): string => {
  const type = materialTypes.value.get(typeID);
  return type ? pickLocale(type.name, lang.value) : String(typeID);
};

const materialTooltip = (material: { typeID: number; quantity: number }): string => {
  const price = materialPrices.value.get(material.typeID) ?? 0;
  return `${materialName(material.typeID)}: ${material.quantity.toLocaleString(lang.value)} × ${formatIsk(price)} = ${formatIsk(material.quantity * price)}`;
};

const loadPrices = async () => {
  const ids = [...baseMaterials.value.map((material) => material.typeID)];
  if (productType.value) {
    ids.push(productType.value.typeID);
  }
  ids.push(...inventionTypes.value.keys());
  if (ids.length === 0) {
    return;
  }

  stats.value = await getMarketStatsBatch(marketStore.location, [...new Set(ids)]).catch(
    () => new Map<number, MarketStats>(),
  );
};

const loadSystemCost = async () => {
  const systems = await getIndustrySystems().catch(() => new Map());
  const costs = systems.get(systemId.value);
  costIndex.value = costs?.manufacturing ?? 0;
};

const loadProduct = async (typeID: number) => {
  loadingProduct.value = true;
  error.value = undefined;
  blueprint.value = undefined;
  baseMaterials.value = [];
  try {
    const type = await getType(typeID);
    if (!type) {
      error.value = i18n.t('types.notFound.description');
      return;
    }
    productType.value = type;

    const refs = await getBlueprintByProduct(typeID, 'manufacturing' as BlueprintActivity);
    if (refs.length === 0) {
      return;
    }
    const record = await getBlueprint(refs[0]!.blueprintTypeID);
    if (!record) {
      return;
    }

    blueprint.value = record;
    const activity = record.activities.manufacturing;
    baseMaterials.value = activity?.materials ?? [];
    baseTimeSeconds.value = activity?.time ?? 0;
    baseQuantity.value = activity?.products?.[0]?.quantity ?? 1;
    maxRuns.value = record.maxProductionLimit ?? 1;

    inventionData.value = record.activities.invention;
    invSkillIDs.value =
      record.activities.invention?.skills?.map((skill) => skill.typeID) ?? [];
    invEncryption.value = 5;
    invScience1.value = 5;
    invScience2.value = 5;
    decryptorTypeID.value = null;
    decryptor.value = undefined;
    if (invSkillIDs.value.length > 0) {
      const skillTypes = await Promise.all(invSkillIDs.value.map((id) => getType(id)));
      invSkillTypes.value = skillTypes.filter((type): type is SdeType => Boolean(type));
    } else {
      invSkillTypes.value = [];
    }
    if (runs.value > maxRuns.value) {
      runs.value = maxRuns.value;
    }

    const types = await Promise.all(
      baseMaterials.value.map((material) => getType(material.typeID)),
    );
    materialTypes.value = new Map(
      types
        .filter((entry): entry is SdeType => Boolean(entry))
        .map((entry) => [entry.typeID, entry]),
    );

    const categories = new Map<number, { groupID: number; categoryID: number }>();
    const groupCategory = new Map<number, number>();
    await Promise.all(
      [...materialTypes.value.values()].map(async (entry) => {
        if (!groupCategory.has(entry.groupID)) {
          const group = await getGroup(entry.groupID).catch(() => undefined);
          groupCategory.set(entry.groupID, group?.categoryID ?? MATERIAL_CATEGORY_ID);
        }
        categories.set(entry.typeID, {
          groupID: entry.groupID,
          categoryID: groupCategory.get(entry.groupID) ?? MATERIAL_CATEGORY_ID,
        });
      }),
    );
    materialCategories.value = categories;

    const productGroup = await getGroup(type.groupID).catch(() => undefined);
    productCategoryID.value = productGroup?.categoryID ?? 0;
    outcomeIndex.value = (record.activities.invention?.products?.length ?? 0) > 1 ? -1 : 0;

    const inventionIDs = new Set<number>([
      ...(record.activities.invention?.materials ?? []).map((material) => material.typeID),
      ...(record.activities.invention?.products ?? []).map((product) => product.typeID),
    ]);
    const inventionEntries = await Promise.all([...inventionIDs].map((id) => getType(id)));
    inventionTypes.value = new Map(
      inventionEntries
        .filter((entry): entry is SdeType => Boolean(entry))
        .map((entry) => [entry.typeID, entry]),
    );
    if (industryActivity.value === 'invention' && inventionIDs.size === 0) {
      industryActivity.value = 'manufacturing';
    }

    const references = await getReferencePrices().catch(() => new Map());
    adjustedPrices.value = new Map(
      [...references.entries()].map(([id, price]) => [id, price.adjustedPrice]),
    );

    await Promise.all([loadPrices(), loadSystemCost()]);
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loadingProduct.value = false;
  }
};


const onProductSelected = (row: SdeSearchRow) => {
  void loadProduct(row[0]);
};

watch(
  systemId,
  async (id) => {
    const row =
      systemRows.value.find((entry) => entry[0] === id) ??
      (await getSystemRow(id).catch(() => undefined));
    // 等待期间可能又换了星系
    if (id === systemId.value) {
      selectedSystemRow.value = row;
    }
  },
  { immediate: true },
);

let systemTimer: ReturnType<typeof setTimeout> | undefined;
const onSystemSearch = (query: string) => {
  if (systemTimer) {
    clearTimeout(systemTimer);
  }
  systemTimer = setTimeout(async () => {
    const normalized = query.trim();
    if (!normalized) {
      return;
    }
    systemLoading.value = true;
    try {
      systemRows.value = await searchSystems(normalized);
    } finally {
      systemLoading.value = false;
    }
  }, 200);
};

/** 返回 true 表示已经根据本地保存的产物开始加载，不需要再加载默认产物 */
const readParams = (loadStoredProduct = true): boolean => {
  if (typeof localStorage === 'undefined') {
    return false;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return false;
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed.runs === 'number') runs.value = parsed.runs;
    if (typeof parsed.me === 'number') me.value = Math.min(10, Math.max(0, parsed.me));
    if (typeof parsed.te === 'number') te.value = Math.min(20, Math.max(0, parsed.te));
    if (typeof parsed.structureKind === 'string') {
      structureKind.value = parsed.structureKind as StructureKind;
    }
    if (typeof parsed.systemId === 'number') systemId.value = parsed.systemId;
    if (typeof parsed.taxPercent === 'number') taxPercent.value = parsed.taxPercent;
    if (typeof parsed.alpha === 'boolean') alpha.value = parsed.alpha;
    if (typeof parsed.industrySkill === 'number') industrySkill.value = parsed.industrySkill;
    if (typeof parsed.advancedIndustrySkill === 'number') {
      advancedIndustrySkill.value = parsed.advancedIndustrySkill;
    }
    materialBasis.value = parsePriceBasis(parsed.materialBasis, 'sellBest');
    productBasis.value = parsePriceBasis(parsed.productBasis, 'sellBest');
    if (typeof parsed.productTypeID === 'number') {
      if (loadStoredProduct) {
        void loadProduct(parsed.productTypeID);
      }
      return true;
    }
  } catch {
    // 忽略损坏的本地存储
  }
  return false;
};

const saveParams = () => {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        productTypeID: productType.value?.typeID,
        runs: runs.value,
        me: me.value,
        te: te.value,
        structureKind: structureKind.value,
        systemId: systemId.value,
        taxPercent: taxPercent.value,
        alpha: alpha.value,
        industrySkill: industrySkill.value,
        advancedIndustrySkill: advancedIndustrySkill.value,
        materialBasis: materialBasis.value,
        productBasis: productBasis.value,
      }),
    );
  } catch {
    // 忽略存储错误
  }
};

watch(
  () => [structureKind.value, systemId.value, alpha.value, materialBasis.value],
  () => {
    void (async () => {
      structureBonuses.value = await getEngineeringBonuses(
        STRUCTURE_TYPE_IDS[structureKind.value] ?? 0,
      ).catch(() => ({ material: 1, cost: 1, time: 1 }));
      await loadSystemCost();
      if (blueprint.value) {
        await loadPrices();
      }
      saveParams();
    })();
  },
);

watch(
  () => [
    runs.value,
    me.value,
    te.value,
    taxPercent.value,
    industrySkill.value,
    advancedIndustrySkill.value,
  ],
  saveParams,
);

watch(
  () => [marketStore.mode, marketStore.hubKey, marketStore.regionId],
  () => {
    if (blueprint.value) {
      void loadPrices();
    }
  },
);

const treeDepth = ref(3);
const treeMe = ref(10);
const treeTe = ref(20);
const tree = ref<BuildTreeResult>();
const treeLoading = ref(false);
const treeError = ref<string>();
const treeCopied = ref(false);
const treeNames = ref<Map<number, string>>(new Map());

const treeName = (typeID: number): string => treeNames.value.get(typeID) ?? String(typeID);

const collectBlueprints = async (
  typeID: number,
  depth: number,
  map: Map<number, TreeBlueprint[]>,
  visited: Set<number>,
) => {
  if (depth > treeDepth.value || visited.has(typeID)) {
    return;
  }
  visited.add(typeID);

  let activity: 'manufacturing' | 'reaction' = 'manufacturing';
  let refs = await getBlueprintByProduct(typeID, activity);
  if (refs.length === 0) {
    activity = 'reaction';
    refs = await getBlueprintByProduct(typeID, activity);
  }
  if (refs.length === 0) {
    return;
  }

  const record = await getBlueprint(refs[0]!.blueprintTypeID);
  const act = record?.activities[activity];
  if (!act) {
    return;
  }

  map.set(typeID, [
    {
      blueprintTypeID: refs[0]!.blueprintTypeID,
      productTypeID: typeID,
      activity,
      outputQuantity: act.products?.[0]?.quantity ?? 1,
      materials: act.materials ?? [],
      timeSeconds: act.time ?? 0,
    },
  ]);

  for (const material of act.materials ?? []) {
    await collectBlueprints(material.typeID, depth + 1, map, visited);
  }
};

const buildManufacturingTree = async () => {
  if (!productType.value) {
    return;
  }
  treeLoading.value = true;
  treeError.value = undefined;
  try {
    const blueprints = new Map<number, TreeBlueprint[]>();
    await collectBlueprints(productType.value.typeID, 0, blueprints, new Set());

    const prices = new Map<number, number>([...adjustedPrices.value, ...materialPrices.value]);
    tree.value = buildTree({
      rootTypeID: productType.value.typeID,
      runs: runs.value,
      blueprints,
      prices,
      me: treeMe.value,
      te: treeTe.value,
      depthLimit: treeDepth.value,
      jobCost: (eiv) =>
        jobCost(
          eiv,
          costIndex.value,
          structureBonuses.value.cost,
          taxPercent.value / 100,
          SCC_SURCHARGE,
          ALPHA_TAX,
          alpha.value,
        ).total,
    });

    const ids = new Set<number>();
    const walk = (node: BuildNode) => {
      ids.add(node.typeID);
      node.children.forEach(walk);
    };
    walk(tree.value.root);

    const names = new Map(treeNames.value);
    await Promise.all(
      [...ids].map(async (id) => {
        if (names.has(id)) {
          return;
        }
        const type = await getType(id);
        if (type) {
          names.set(id, pickLocale(type.name, lang.value));
        }
      }),
    );
    treeNames.value = names;
  } catch (err) {
    treeError.value = err instanceof Error ? err.message : String(err);
  } finally {
    treeLoading.value = false;
  }
};

interface TreeRow extends BuildNode {
  key: string;
  depth: number;
}

const treeRows = computed<TreeRow[]>(() => {
  if (!tree.value) {
    return [];
  }
  const rows: TreeRow[] = [];
  const walk = (node: BuildNode, depth: number, path: string) => {
    rows.push({ ...node, key: `${path}-${node.typeID}`, depth });
    node.children.forEach((child, index) => walk(child, depth + 1, `${path}-${index}`));
  };
  walk(tree.value.root, 0, 'r');
  return rows;
});

const copyPurchases = async () => {
  if (!tree.value) {
    return;
  }
  const text = tree.value.purchases
    .map((entry) => formatPurchaseLine(treeName(entry.typeID), entry.quantity))
    .join('\n');
  await navigator.clipboard.writeText(text);
  treeCopied.value = true;
  setTimeout(() => (treeCopied.value = false), 2000);
};

const inventionData = ref<{
  skills?: { typeID: number; level: number }[];
  products?: { typeID: number; quantity: number; probability?: number }[];
}>();
const invSkillIDs = ref<number[]>([]);
const invSkillTypes = ref<SdeType[]>([]);
const invSkillNames = computed(() =>
  invSkillIDs.value.map((id) => {
    const type = invSkillTypes.value.find((entry) => entry.typeID === id);
    return type ? pickLocale(type.name, lang.value) : String(id);
  }),
);
const invEncryption = ref(5);
const invScience1 = ref(5);
const invScience2 = ref(5);
const decryptorTypeID = ref<number | null>(null);
const decryptor = ref<Decryptor>();

const esiBpToken = ref('');
const esiBpCharacterID = ref<number>();
const esiBpList = ref<EsiBlueprint[]>([]);
const esiBpNames = ref<Map<number, string>>(new Map());
const esiBpLoading = ref(false);
const esiBpError = ref<string>();

const fetchEsiBlueprints = async () => {
  if (!esiBpToken.value.trim() || !esiBpCharacterID.value) {
    esiBpError.value = i18n.t('fitting.editor.esi.needInput');
    return;
  }
  esiBpLoading.value = true;
  esiBpError.value = undefined;
  try {
    esiBpList.value = await fetchCharacterBlueprints(esiBpCharacterID.value, esiBpToken.value);
    const names = new Map(esiBpNames.value);
    await Promise.all(
      esiBpList.value.slice(0, 200).map(async (entry) => {
        if (names.has(entry.type_id)) {
          return;
        }
        const type = await getType(entry.type_id);
        if (type) {
          names.set(entry.type_id, pickLocale(type.name, lang.value));
        }
      }),
    );
    esiBpNames.value = names;
  } catch (err) {
    esiBpError.value = err instanceof Error ? err.message : String(err);
  } finally {
    esiBpLoading.value = false;
  }
};

const useEsiBlueprint = async (entry: EsiBlueprint) => {
  const record = await getBlueprint(entry.type_id);
  const product = record?.activities.manufacturing?.products?.[0]?.typeID;
  if (!product) {
    esiBpError.value = i18n.t('industry.noBlueprint');
    return;
  }
  me.value = entry.material_efficiency;
  te.value = entry.time_efficiency;
  await loadProduct(product);
};

const selectDecryptor = async (row: SdeSearchRow) => {
  decryptorTypeID.value = row[0];
  const decryptorType = await getType(row[0]);
  if (decryptorType) {
    inventionTypes.value = new Map(inventionTypes.value).set(row[0], decryptorType);
  }
  const dogma = await getTypeDogma(row[0]);
  const attrs = new Map(
    (dogma?.dogmaAttributes ?? []).map((entry) => [entry.attributeID, entry.value]),
  );
  decryptor.value = {
    typeID: row[0],
    name: row[1],
    probabilityMultiplier: attrs.get(DECRYPTOR_ATTRIBUTES.probability) ?? 1,
    meModifier: attrs.get(DECRYPTOR_ATTRIBUTES.me) ?? 0,
    teModifier: attrs.get(DECRYPTOR_ATTRIBUTES.te) ?? 0,
    runsModifier: attrs.get(DECRYPTOR_ATTRIBUTES.runs) ?? 0,
  };
};

const inventionResult = computed(() => {
  const products = inventionData.value?.products ?? [];
  const product = products[outcomeIndex.value >= 0 ? outcomeIndex.value : 0];
  const base = result.value;
  if (!product || !base) {
    return undefined;
  }
  return computeInvention({
    baseProbability: product.probability ?? 0,
    baseRuns: product.quantity ?? 1,
    skills: {
      encryption: invEncryption.value,
      science1: invScience1.value,
      science2: invScience2.value,
    },
    decryptor: decryptor.value,
    eiv: base.eiv,
    costIndex: costIndex.value,
    costBonus: structureBonuses.value.cost,
    facilityTax: taxPercent.value / 100,
    sccSurcharge: SCC_SURCHARGE,
    alphaTax: ALPHA_TAX,
    alpha: alpha.value,
  });
});

onMounted(async () => {
  const [industry, advanced] = await Promise.all([
    getSkillBonus(INDUSTRY_SKILL_TYPE_ID, INDUSTRY_TIME_ATTRIBUTE_ID).catch(() => -4),
    getSkillBonus(
      ADVANCED_INDUSTRY_SKILL_TYPE_ID,
      ADVANCED_INDUSTRY_TIME_ATTRIBUTE_ID,
    ).catch(() => -3),
  ]);
  industryPerLevel.value = industry;
  advancedPerLevel.value = advanced;
  structureBonuses.value = await getEngineeringBonuses(
    STRUCTURE_TYPE_IDS[structureKind.value] ?? 0,
  ).catch(() => ({ material: 1, cost: 1, time: 1 }));

  const imported = parseIndustryImport(route.query);
  const restored = readParams(!imported);
  if (imported) {
    void applyImport(imported);
  } else if (!restored) {
    void loadProduct(587);
  }
});

/**
 * “从物品导入”入口（见 tools/industry/importLink.ts）：/industry?type=…&activity=…。
 * 导入后清掉 query，避免刷新时覆盖用户之后的选择。
 */
const applyImport = async (request: IndustryImport) => {
  if (request.me !== undefined) {
    me.value = request.me;
  }
  if (request.runs !== undefined) {
    runs.value = request.runs;
  }
  industryTab.value = 'blueprints';
  industryActivity.value = request.activity;
  await loadProduct(request.typeID);
  saveParams();
  void router.replace({ name: 'industry', query: {} });
};

watch(
  () => route.query,
  (query) => {
    // 同一个页面里再次导入（比如浏览器前进 / 后退）
    const request = route.name === 'industry' ? parseIndustryImport(query) : undefined;
    if (request) {
      void applyImport(request);
    }
  },
);
</script>

<style scoped>
.industry-page {
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.industry-page-head {
  display: flex;
  align-items: flex-end;
  gap: var(--s4);
  padding: var(--s5) var(--s6) var(--s3);
  border-bottom: 1px solid var(--line-strong);
}

.industry-page-title {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.industry-kicker {
  color: var(--muted);
  font-size: var(--t-xs);
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.industry-page-title h1 {
  margin: 0;
  font-size: var(--t-xl);
  letter-spacing: 0.04em;
}

.industry-page .industry-eve-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: visible;
  padding: var(--s4) var(--s6) var(--s6);
}

.industry-page .industry-tabs {
  flex-wrap: wrap;
}

.spacer {
  flex: 1;
}

.industry-body {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}

.industry-controls {
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: var(--s3) var(--s4);
}

.industry-product {
  min-width: 240px;
  max-width: 320px;
}

.industry-field {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
  min-width: 120px;
}

.industry-field-wide {
  min-width: 220px;
}

.industry-check {
  align-items: flex-start;
}

.industry-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: var(--s4);
}

.industry-card {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  padding: var(--s4);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel-inset);
  min-width: 0;
}

.industry-card-title {
  font-size: var(--t-sm);
  color: var(--muted);
}

.industry-tree {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s4);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel-inset);
}

.industry-tree-head {
  display: flex;
  align-items: baseline;
  gap: var(--s3);
  flex-wrap: wrap;
}

.industry-tree-head h3,
.industry-tree-purchases h4 {
  margin: 0;
  font-size: var(--t-md);
}

.industry-tree-total {
  margin-left: auto;
  font-size: var(--t-md);
}

.industry-tree-controls {
  display: flex;
  align-items: center;
  gap: var(--s3);
  flex-wrap: wrap;
  font-size: var(--t-sm);
  color: var(--muted);
}

.industry-tree-controls label {
  display: flex;
  align-items: center;
  gap: var(--s1);
}

.industry-tree-list {
  display: flex;
  flex-direction: column;
  max-height: 320px;
  overflow: auto;
  border-top: 1px solid var(--line-soft);
}

.industry-tree-row {
  display: flex;
  align-items: baseline;
  gap: var(--s3);
  padding: var(--s1) 0;
  border-bottom: 1px solid var(--line-soft);
  font-size: var(--t-sm);
}

.industry-tree-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.industry-tree-extra {
  color: var(--muted);
  font-size: var(--t-xs);
}

.industry-tree-cost {
  color: var(--text-soft);
}

.industry-tree-purchases {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
}

.industry-invention {
  margin-top: var(--s4);
}

.industry-invention-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: var(--s3);
}

.industry-decryptor {
  min-width: 220px;
}

.industry-esi-bp {
  margin-top: var(--s4);
}

.industry-token {
  min-width: 220px;
}

.industry-stat {
  font-size: var(--t-xl);
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.industry-stat.is-negative {
  color: var(--danger, #d76a6a);
}

.industry-card-note {
  font-size: var(--t-sm);
  color: var(--muted);
}

.industry-output {
  display: flex;
  align-items: center;
  gap: var(--s3);
}

.industry-output-name {
  font-weight: 600;
  color: var(--text);
}

.industry-output-qty {
  color: var(--muted);
  font-size: var(--t-sm);
}

.industry-output-value {
  margin-left: auto;
  color: var(--text);
}

.industry-breakdown {
  font-size: var(--t-sm);
  color: var(--muted);
}

.industry-breakdown summary {
  cursor: pointer;
}

.industry-breakdown-row {
  display: flex;
  justify-content: space-between;
  gap: var(--s3);
  padding-top: var(--s1);
}

.industry-material-grid {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3);
}

.industry-material {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--s1);
  width: 92px;
  padding: var(--s2);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel-inset);
  text-align: center;
}

.industry-material.is-missing {
  border-color: var(--danger, #d76a6a);
}

.industry-material-qty {
  font-weight: 600;
  color: var(--text);
}

.industry-material-name {
  font-size: var(--t-xs);
  color: var(--muted);
  line-height: 1.2;
  overflow-wrap: anywhere;
}

@media (max-width: 600px) {
  .industry-product,
  .industry-field,
  .industry-field-wide {
    width: 100%;
    max-width: none;
  }
}
</style>
