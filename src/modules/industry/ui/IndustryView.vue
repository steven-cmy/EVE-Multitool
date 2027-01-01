<template>
  <section class="panel industry-page">
    <header class="industry-page-head">
      <div class="industry-page-title">
        <span class="industry-kicker">{{ i18n.t('industry.kicker') }}</span>
        <h1>{{ i18n.t('industry.title') }}</h1>
      </div>
    </header>

    <div class="industry-eve-body">
      <IndustryActivityTabs :activity="activity" compact-hidden @select="onTabSelect" />
      <template v-if="activity !== 'manufacturing'">
        <component :is="activityPanels[activity]" :key="activity" />
      </template>
      <template v-else>
        <div class="industry-schematic-wrap">
          <IndustrySchematic
            :activity="industryActivity"
            :title="schematicTitle"
            :rows="schematicRows"
            :blueprint-type-i-d="blueprint?.blueprintTypeID"
            :blueprint-copy="isBpc"
            :runs="jobPlan.perJob[0] ?? runs"
            :max-runs="jobPlan.maxRunsPerJob"
            :max-runs-label="i18n.t('industry.maxRuns')"
            :me="me"
            :te="te"
            :facility-name="facilityLabel"
            :facility-type-i-d="facilityTypeID"
            :product="schematicProduct"
            :duration-text="schematicDuration"
            :cost="schematicCost"
            :available="activityAvailable"
            :jobs-used="result ? jobPlan.jobs : 0"
            :jobs-max="slotMax"
            :system-name="systemLabel || undefined"
            :input-label="stockLabel"
            :output-label="productBasisLabel"
            :payer-label="payerLabel"
            :can-start="Boolean(blueprint && productType)"
            :readiness="readiness"
            @open-facilities="openFacilities"
            @open-blueprints="openBlueprints"
            @start="addToPlan"
            @update:runs="onSchematicRuns"
            @update:me="(value: number) => (me = value)"
            @update:te="(value: number) => (te = value)"
            @select-activity="onActivitySelect"
            @appraise="onAppraise"
          />
        </div>
        <ReadinessBar :rows="schematicRows" :readiness="readiness" />

        <nav class="industry-tabs">
          <button
            type="button"
            class="eve-tab"
            :class="{ 'is-active': industryTab === 'blueprints' }"
            @click="industryTab = 'blueprints'"
          >
            {{ i18n.t('industry.tabs.blueprints') }}
          </button>
          <button
            type="button"
            class="eve-tab"
            :class="{ 'is-active': industryTab === 'facilities' }"
            @click="industryTab = 'facilities'"
          >
            {{ i18n.t('industry.tabs.facilities') }}
          </button>
          <button
            type="button"
            class="eve-tab"
            :class="{ 'is-active': industryTab === 'research' }"
            @click="industryTab = 'research'"
          >
            {{ i18n.t('industry.tabs.research') }}
          </button>
        </nav>

        <section v-show="industryTab === 'blueprints'" class="industry-tab-panel">
          <div class="industry-controls">
            <TypePicker
              class="industry-product"
              :placeholder="i18n.t('industry.pickProduct')"
              @select="onProductSelected"
            />
            <label class="industry-field"
              ><span>{{ i18n.t('industry.runs') }}</span
              ><n-input-number v-model:value="runs" :min="1" :max="1000000" size="small"
            /></label>
            <label class="industry-field"
              ><span>{{ i18n.t('industry.me') }}</span
              ><n-input-number v-model:value="me" :min="0" :max="10" size="small"
            /></label>
            <label class="industry-field"
              ><span>{{ i18n.t('industry.te') }}</span
              ><n-input-number v-model:value="te" :min="0" :max="20" size="small"
            /></label>
            <label class="industry-field industry-check"
              ><span>{{ i18n.t('industry.bpc') }}</span
              ><n-switch v-model:value="isBpc" size="small"
            /></label>
            <n-button size="small" :disabled="!blueprint || !productType" @click="addToPlan">{{
              i18n.t('industry.addToPlan')
            }}</n-button>
            <label v-if="isBpc" class="industry-field"
              ><span>{{ i18n.t('industry.bpcRuns') }}</span
              ><n-input-number v-model:value="bpcRuns" :min="1" :max="100000" size="small"
            /></label>
          </div>
          <n-alert v-if="error" type="error" :title="i18n.t('types.loadFailed')">{{
            error
          }}</n-alert>
          <n-alert v-else-if="!loadingProduct && productType && !blueprint" type="info">
            {{ i18n.t('industry.noBlueprint') }}
          </n-alert>

          <n-skeleton v-if="loadingProduct" text :repeat="4" />

          <template v-if="result && blueprint">
            <div class="industry-cards busy-values" :class="{ 'is-busy': priced.loading.value }">
              <div class="industry-card">
                <span class="industry-card-title"
                  >{{ i18n.t('industry.jobCost') }} <FormulaTag formula="manufacturing.jobCost"
                /></span>
                <b class="industry-stat num"><PriceText :value="result.jobCost" /></b>
                <details class="industry-breakdown">
                  <summary>{{ i18n.t('industry.breakdown') }}</summary>
                  <div class="industry-breakdown-row">
                    <span>EIV</span><span class="num"><PriceText :value="result.eiv" /></span>
                  </div>
                  <div class="industry-breakdown-row">
                    <span>{{ i18n.t('industry.costIndex') }}</span><span class="num"
                      ><PriceText :value="result.costBreakdown.costIndexPart"
                    /></span>
                  </div>
                  <div class="industry-breakdown-row">
                    <span>{{ i18n.t('industry.facilityTax') }}</span><span class="num"
                      ><PriceText :value="result.costBreakdown.facilityTax"
                    /></span>
                  </div>
                  <div class="industry-breakdown-row">
                    <span>{{ i18n.t('industry.scc') }}</span><span class="num"
                      ><PriceText :value="result.costBreakdown.sccSurcharge"
                    /></span>
                  </div>
                  <div class="industry-breakdown-row">
                    <span>{{ i18n.t('industry.alphaTax') }}</span><span class="num"
                      ><PriceText :value="result.costBreakdown.alphaTax"
                    /></span>
                  </div>
                  <div v-if="result.costBreakdown.exordiumTax > 0" class="industry-breakdown-row">
                    <span>{{ i18n.t('industry.exordiumTax') }}</span><span class="num"
                      ><PriceText :value="result.costBreakdown.exordiumTax"
                    /></span>
                  </div>
                </details>
              </div>

              <div class="industry-card">
                <span class="industry-card-title">{{ i18n.t('plan.opt.cost') }}</span>
                <b class="industry-stat num busy-num"><PriceText :value="result.materialCost + result.jobCost" /></b>
                <span class="industry-card-note">
                  {{ i18n.t('plan.noSell.unit') }}
                  <PriceText inline :value="(result.materialCost + result.jobCost) / (result.baseQuantity * runs)" />
                </span>
                <span class="industry-card-note">
                  {{ i18n.t('industry.materialCost') }}
                  <PriceText inline :value="result.materialCost" />
                </span>
              </div>

              <div class="industry-card">
                <span class="industry-card-title">{{ i18n.t('industry.profit') }}</span>
                <b class="industry-stat num busy-num" :class="{ 'is-negative': result.profit < 0 }">
                  <PriceText :value="result.profit" />
                </b>
                <span v-if="productType" class="industry-card-note">
                  {{ i18n.t('reaction.profit.productPrice') }}
                  <PriceCell
                    :type-id="productType.typeID"
                    :name="productName"
                    :item="priced.items.products.value.get(productType.typeID)"
                    :loading="priced.loading.value"
                  />
                </span>
                <span v-if="!priced.loading.value && Number.isNaN(result.productValue)" class="industry-card-note">{{ i18n.t('plan.noSell.need') }}</span>
                <span class="industry-card-note">
                  {{
                    i18n.t('industry.salesFees', {
                      tax: fees.salesTaxPercent.value,
                      broker: fees.brokerPercent.value,
                    })
                  }}
                  <PriceText inline :value="result.fees" />
                </span>
              </div>

              <div class="industry-card">
                <span class="industry-card-title">{{ i18n.t('industry.perHour') }}</span>
                <b class="industry-stat num busy-num" :class="{ 'is-negative': (result.perHour ?? 0) < 0 }">
                  <PriceText v-if="result.perHour !== undefined" :value="result.perHour" />
                  <template v-else>—</template>
                </b>
                <span class="industry-card-note">{{
                  i18n.t('industry.perHourNote', { time: formatJobDuration(result.timeSeconds) })
                }}</span>
              </div>
            </div>

            <n-alert v-if="jobPlan.jobs > 1" type="info" class="industry-split">
              {{
                i18n.t(
                  jobPlan.limit === 'duration'
                    ? 'industry.split.duration'
                    : 'industry.split.blueprint',
                  {
                    max: jobPlan.maxRunsPerJob,
                    jobs: jobPlan.jobs,
                    runs: splitText,
                    longest: formatJobDuration(jobPlan.longestSeconds),
                  },
                )
              }}
            </n-alert>

            <p v-if="setup.rigs.length > 0" class="industry-card-note">
              {{
                i18n.t('industry.rigFactors', {
                  material: rigFactors.material.toFixed(4),
                  time: rigFactors.time.toFixed(4),
                  count: rigFactors.applied.length,
                })
              }}
              <FormulaTag formula="manufacturing.rigApplicability" />
            </p>

            <div class="industry-materials">
              <h3>
                {{ i18n.t('industry.materials') }}
                <FormulaTag formula="manufacturing.materialQuantity" />
                <n-button size="tiny" class="industry-copy" @click="copyShoppingList">{{
                  i18n.t('industry.copyList')
                }}</n-button>
                <n-button size="tiny" @click="openPrices">{{ i18n.t('prices.settings') }}</n-button>
                <span v-if="listCopied" class="industry-card-note">{{
                  i18n.t('industry.tree.copied')
                }}</span>
              </h3>
              <BusyArea :busy="priced.loading.value"><div class="bp-table-wrap">
                <table class="bp-table">
                  <thead>
                    <tr>
                      <th>{{ i18n.t('reaction.item') }}</th>
                      <th class="num">{{ i18n.t('reaction.quantity') }}</th>
                      <th class="num">{{ i18n.t('reaction.unitPrice') }}</th>
                      <th class="num">{{ i18n.t('reaction.cost') }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="material in result.materials" :key="material.typeID">
                      <td><TypeLabel :type-id="material.typeID" :name="materialName(material.typeID)" /></td>
                      <td class="num">{{ material.quantity.toLocaleString(uiLang) }}</td>
                      <td class="num">
                        <PriceCell
                          :type-id="material.typeID"
                          :name="materialName(material.typeID)"
                          :item="priced.items.materials.value.get(material.typeID)"
                          :loading="priced.loading.value"
                        />
                      </td>
                      <td class="num"><PriceText :value="material.quantity * priceOrNaN(materialPrices, material.typeID)" /></td>
                    </tr>
                  </tbody>
                </table>
              </div></BusyArea>
              <p class="industry-card-note">{{ $t('help.calc') }}<HelpHint :label="$t('help.calc')">{{ i18n.t('industry.roundingNote') }}</HelpHint></p>
            </div>
          </template>
        </section>

        <section v-show="industryTab === 'facilities'" class="industry-tab-panel">
          <IndustrySetup
            :api="industry"
            :product="productInfo"
            :required="blueprint?.activities.manufacturing?.skills"
          />
          <PriceSettingsCard
            :prices="priced"
            :materials="baseMaterials.map((material) => material.typeID)"
            :products="productType ? [productType.typeID] : []"
            :name-of="pricedName"
            :fees="fees"
          />
        </section>

        <section v-if="industryTab === 'research'" class="industry-tab-panel">
          <OwnedBlueprints activity="manufacturing" :name-of="typeNames.nameOf" redirect="/industry" @pick="useOwnedBlueprint" />
        </section>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { defineAsyncComponent } from 'vue';
import IndustryActivityTabs from '@/modules/industry/ui/IndustryActivityTabs.vue';
import {
  activityLocation,
  availableActivities,
  parseActivity,
  type ActivityId,
} from '@/modules/industry/domain/activities';
import { useInventionSource } from '@/modules/industry/store/useInventionSource';
import { planLocation } from '@/modules/industry/domain/plan/entry';
import { slotCounts, type SlotSkillIds } from '@/modules/industry/domain/plan/slots';
import { loadSlotSkillIds } from '@/modules/industry/store/usePlanCrew';
import { useJobReadiness } from '@/modules/industry/store/useJobReadiness';
import { nextTick } from 'vue';
import { inventionLocation } from '@/modules/industry/domain/jobs/invention/entry';
import { parseIndustryImport, type IndustryImport } from '@/modules/industry/domain/importLink';
import { emit } from '@/core/events/bus';
import {
  getBlueprint,
  getBlueprintByProduct,
  systemRowName,
  type BlueprintActivity,
  type SdeBlueprint,
} from '@/core/industry';
import type { SdeSearchRow } from '@/core/sde';
import { getGroup, getType, pickLocale, type SdeType } from '@/core/sde';
import FormulaTag from '@/modules/industry/ui/blueprint/FormulaTag.vue';
import ReadinessBar from '@/modules/industry/ui/schematic/ReadinessBar.vue';
import { useSiteLabels } from '@/modules/industry/store/useSiteLabels';
import IndustrySetup from '@/modules/industry/ui/IndustrySetup.vue';
import { useIndustrySetup } from '@/modules/industry/store/useIndustrySetup';
import PriceText from '@/shared/price/PriceText.vue';
import BusyArea from '@/shared/settled/BusyArea.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import TypePicker from '@/shared/type/TypePicker.vue';
import PriceCell from '@/modules/industry/ui/price/PriceCell.vue';
import PriceSettingsCard from '@/modules/industry/ui/price/PriceSettingsCard.vue';
import { priceOrNaN } from '@/modules/industry/domain/prices';
import { usePriceStore } from '@/modules/industry/store/PriceStore';
import { useIndustryPrices } from '@/modules/industry/store/useIndustryPrices';
import '@/modules/industry/ui/blueprint/blueprint.css';
import type { ActivityKey, IndustryActivity } from '@/modules/industry/ui/IndustryActivityBar.vue';
import IndustrySchematic, {
  type SchematicRow,
  type SchematicTile,
} from '@/modules/industry/ui/IndustrySchematic.vue';
import { formatJobDuration } from '@/modules/industry/ui/format';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import {
  ADVANCED_INDUSTRY_SKILL_TYPE_ID,
  ALPHA_TAX,
  INDUSTRY_SKILL_TYPE_ID,
  SCC_SURCHARGE,
} from '@/modules/industry/domain/constants';
import {
  computeManufacturing,
  jobTimeSeconds,
  requiredSkillTimeFactor,
  manufacturingProfit,
  profitPerHour,
  shoppingListText,
  splitRuns,
  type ManufacturingInput,
  type ManufacturingResult,
} from '@/modules/industry/domain/manufacturing';
import type { RigProduct } from '@/modules/industry/domain/rigs';
import { isOriginal } from '@/modules/industry/domain/plan/library';
import { useTradeFees } from '@/modules/industry/store/useTradeFees';
import OwnedBlueprints from '@/modules/industry/ui/blueprint/OwnedBlueprints.vue';
import type { EsiBlueprintRow } from '@/core/esi/characterData';
import { useTypeNames } from '@/shared/type/useTypeNames';

const i18n = useI18n();
const router = useRouter();
const route = useRoute();

const onAppraise = (items: { typeID?: number; name: string; quantity: number }[]) => {
  if (items.length === 0) {
    return;
  }
  emit('items:appraise', { items });
};
const langStore = useLanguageStore();
const lang = computed(() => langStore.getNameLang());
/** 数字格式和说明文字跟随界面语言 */
const uiLang = computed(() => langStore.getShortLocale() ?? 'en');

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
/** 蓝图副本：流程上限取副本剩余流程，不是蓝图原件的 SDE 上限（T2 发明产出的都是副本） */
const isBpc = ref(false);
const bpcRuns = ref(10);

const productCategoryID = ref(0);
const productInfo = computed<RigProduct | undefined>(() =>
  productType.value
    ? {
        categoryID: productCategoryID.value,
        groupID: productType.value.groupID,
      }
    : undefined,
);
const industry = useIndustrySetup(productInfo);
const { setup, structureBonuses, costIndex, adjustedPrices, rigFactors, level } = industry;

const materialTypes = ref<Map<number, SdeType>>(new Map());
const loadingProduct = ref(false);
const error = ref<string>();

const productName = computed(() =>
  productType.value ? pickLocale(productType.value.name, lang.value) : '',
);

const priced = useIndustryPrices(
  computed(() => [
    ...baseMaterials.value.map((material) => material.typeID),
    ...(productType.value ? [productType.value.typeID] : []),
  ]),
);
const materialPrices = priced.prices.materials;
const productPrices = priced.prices.products;
const priceStore = usePriceStore();
const pricedName = (typeID: number) => (typeID === productType.value?.typeID ? productName.value : materialName(typeID));

/** 单个任务的流程数上限：BPC 取副本流程，否则取蓝图的 SDE maxProductionLimit */
const runLimit = computed(() => (isBpc.value ? bpcRuns.value : maxRuns.value));

const manufacturingInput = (taskRuns: number): ManufacturingInput => ({
  baseMaterials: baseMaterials.value,
  runs: taskRuns,
  me: me.value,
  te: te.value,
  baseTimeSeconds: baseTimeSeconds.value,
  materialBonus: structureBonuses.value.material,
  costBonus: structureBonuses.value.cost,
  timeBonus: structureBonuses.value.time,
  rigs: rigFactors.value,
  skills: {
    industry: level.value(INDUSTRY_SKILL_TYPE_ID),
    advancedIndustry: level.value(ADVANCED_INDUSTRY_SKILL_TYPE_ID),
    industryPerLevel: industry.industryPerLevel.value,
    advancedIndustryPerLevel: industry.advancedPerLevel.value,
    requiredFactor: requiredSkillTimeFactor(blueprint.value?.activities.manufacturing?.skills, level.value),
  },
  facilityTax: setup.taxPercent / 100,
  sccSurcharge: SCC_SURCHARGE,
  alphaTax: ALPHA_TAX,
  alpha: setup.alpha,
  exordiumTax: industry.exordiumTax.value,
  costIndex: costIndex.value,
  adjustedPrices: adjustedPrices.value,
  materialPrices: materialPrices.value,
});

/** 单流程的任务时间（秒，未取整误差可忽略），拆分提示用 */
const secondsPerRun = computed(() =>
  baseMaterials.value.length > 0 ? jobTimeSeconds(manufacturingInput(1000)) / 1000 : 0,
);

/** 任务拆分：流程上限与 30 天时长限制，取整按任务做（见 manufacturing.ts 的取整规则） */
const jobPlan = computed(() => splitRuns(runs.value, runLimit.value, secondsPerRun.value));
const splitText = computed(() => {
  const counts = new Map<number, number>();
  for (const value of jobPlan.value.perJob) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()].map(([value, count]) => `${count} × ${value}`).join(' + ');
});

const onSchematicRuns = (value: number, typed = false) => {
  // 示意图的步进按“每个任务”的上限夹取；拆成多个任务时步进不改总流程数，直接输入才改
  if (typed || jobPlan.value.jobs === 1) runs.value = value;
};

const fees = useTradeFees((skillID) => level.value(skillID));

type AggregatedResult = ManufacturingResult & {
  baseQuantity: number;
  baseTimeSeconds: number;
  productValue: number;
  fees: number;
  profit: number;
  /** 每槽位小时 ISK（总利润 ÷ 各任务耗时之和） */
  perHour: number | undefined;
  /** 最长任务耗时 = timeSeconds；各任务耗时之和 */
  totalJobSeconds: number;
};

const result = computed<AggregatedResult | undefined>(() => {
  if (!blueprint.value || baseMaterials.value.length === 0) {
    return undefined;
  }

  const cache = new Map<number, ManufacturingResult>();
  const parts = jobPlan.value.perJob.map((taskRuns) => {
    let part = cache.get(taskRuns);
    if (!part) {
      part = computeManufacturing(manufacturingInput(taskRuns));
      cache.set(taskRuns, part);
    }
    return part;
  });

  const quantities = new Map<number, number>();
  for (const part of parts) {
    for (const material of part.materials) {
      quantities.set(material.typeID, (quantities.get(material.typeID) ?? 0) + material.quantity);
    }
  }
  const sum = (pick: (part: ManufacturingResult) => number) =>
    parts.reduce((total, part) => total + pick(part), 0);
  const computedResult: ManufacturingResult = {
    materials: baseMaterials.value.map((material) => ({
      typeID: material.typeID,
      quantity: quantities.get(material.typeID) ?? 0,
    })),
    timeSeconds: Math.max(...parts.map((part) => part.timeSeconds)),
    eiv: sum((part) => part.eiv),
    jobCost: sum((part) => part.jobCost),
    costBreakdown: {
      costIndexPart: sum((part) => part.costBreakdown.costIndexPart),
      facilityTax: sum((part) => part.costBreakdown.facilityTax),
      sccSurcharge: sum((part) => part.costBreakdown.sccSurcharge),
      alphaTax: sum((part) => part.costBreakdown.alphaTax),
      exordiumTax: sum((part) => part.costBreakdown.exordiumTax),
      total: sum((part) => part.costBreakdown.total),
    },
    // 有一种材料没有价格就不给总价，不把它当成 0
    materialCost: baseMaterials.value.reduce(
      (total, material) => total + (quantities.get(material.typeID) ?? 0) * priceOrNaN(materialPrices.value, material.typeID),
      0,
    ),
  };

  const productPrice = productType.value
    ? priceOrNaN(productPrices.value, productType.value.typeID)
    : 0;
  const productValue = productPrice * baseQuantity.value * runs.value;
  const money = manufacturingProfit(
    productValue,
    computedResult.materialCost,
    computedResult.jobCost,
    fees.rates.value.salesTax,
    fees.brokerApplies.value ? fees.rates.value.brokerFee : 0,
  );
  const totalJobSeconds = sum((part) => part.timeSeconds);

  return {
    ...computedResult,
    baseQuantity: baseQuantity.value,
    baseTimeSeconds: baseTimeSeconds.value,
    productValue,
    fees: money.fees,
    profit: money.profit,
    perHour: profitPerHour(money.profit, totalJobSeconds),
    totalJobSeconds,
  };
});

const listCopied = ref(false);
const copyShoppingList = async () => {
  if (!result.value) return;
  await navigator.clipboard.writeText(shoppingListText(result.value.materials, materialName));
  listCopied.value = true;
  setTimeout(() => (listCopied.value = false), 2000);
};

const industryTab = ref<'blueprints' | 'facilities' | 'research'>('blueprints');

const industryActivity = ref<IndustryActivity>('manufacturing');
/** typeID → 所属分类（用来把材料分到游戏里的三组） */
const materialCategories = ref<Map<number, { groupID: number; categoryID: number }>>(new Map());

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

const volumeOf = (typeID: number): number | undefined => materialTypes.value.get(typeID)?.volume;

const makeTile = (typeID: number, quantity: number, name?: string): SchematicTile => ({
  typeID,
  quantity,
  name,
  unitPrice: materialPrices.value.get(typeID),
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

const schematicRows = manufacturingRows;

const SHIP_CATEGORY_ID = 6;

const schematicTitle = computed(() => {
  if (!blueprint.value) {
    return '';
  }
  return `${productName.value} ${i18n.t('industry.blueprintSuffix')}`;
});

const schematicProduct = computed(() => {
  const typeID = productType.value?.typeID;
  return {
    typeID,
    name: productName.value,
    quantity: result.value ? result.value.baseQuantity * runs.value : 1,
    isShip: productCategoryID.value === SHIP_CATEGORY_ID,
    unitPrice: typeID ? productPrices.value.get(typeID) : undefined,
    volume: productType.value?.volume,
  };
});

const inventionSource = useInventionSource(computed(() => blueprint.value?.blueprintTypeID));
const activityAvailable = computed<Record<ActivityKey, boolean>>(() =>
  blueprint.value
    ? availableActivities(blueprint.value.activities, inventionSource.value)
    : availableActivities({ manufacturing: undefined }),
);

const schematicDuration = computed(() =>
  result.value ? formatJobDuration(jobPlan.value.longestSeconds) : '—',
);

const schematicCost = computed(() => result.value?.jobCost);

// ---- 活动：制造留在本页的示意图里，其余活动是同一页里的面板（旧独立路由重定向到这里）----
const activity = computed<ActivityId>(() => parseActivity(route.query));
const activityPanels = {
  manufacturing: undefined,
  research: defineAsyncComponent(
    () => import('@/modules/industry/ui/Activities/ResearchPanel.vue'),
  ),
  copying: defineAsyncComponent(() => import('@/modules/industry/ui/Activities/CopyingPanel.vue')),
  invention: defineAsyncComponent(
    () => import('@/modules/industry/ui/Activities/InventionPanel.vue'),
  ),
  reverse: defineAsyncComponent(
    () => import('@/modules/industry/ui/Activities/ReverseEngineeringPanel.vue'),
  ),
  reaction: defineAsyncComponent(
    () => import('@/modules/industry/ui/Activities/ReactionPanel.vue'),
  ),
} as const;
const goActivity = (next: ActivityId, kind?: 'material' | 'time') => {
  const bp = blueprint.value;
  void router.push(
    activityLocation(
      next,
      bp
        ? {
            blueprintTypeID: bp.blueprintTypeID,
            activities: bp.activities,
            me: me.value,
            te: te.value,
            inventionSource: inventionSource.value,
          }
        : undefined,
      kind,
    ),
  );
};
const onTabSelect = (next: ActivityId) => goActivity(next);

// ---- 示意图上原来只是摆设的部分：都接上真实数据或跳转 ----
/** 槽位上限 = 1 + Mass Production + Advanced Mass Production（按当前技能来源估算，口径同生产计划） */
const slotSkillIds = ref<SlotSkillIds>({});
onMounted(async () => {
  slotSkillIds.value = await loadSlotSkillIds();
});
const slotMax = computed(() =>
  slotSkillIds.value.massProduction === undefined
    ? undefined
    : slotCounts((id) => industry.level.value(id), slotSkillIds.value).manufacturing,
);
/** 开工条件：示意图的连线和悬停说明用 */
const readiness = useJobReadiness(
  industry,
  computed(() =>
    blueprint.value
      ? {
          skills: blueprint.value.activities.manufacturing?.skills ?? [],
          blueprint: { typeID: blueprint.value.blueprintTypeID, need: 'any' as const, runs: runs.value },
          pool: 'manufacturing' as const,
          jobs: jobPlan.value.jobs,
        }
      : undefined,
  ),
);
const productBasisLabel = computed(() => {
  const { side, method } = priceStore.profile.products;
  return `${i18n.t(`market.priceSide.${side}`)} · ${i18n.t(`market.priceMethod.${method}`)}`;
});
const payerLabel = computed(() => industry.profile.value?.name ?? i18n.t('reprocess.manualSkills'));
const scrollToTabs = async () => {
  await nextTick();
  document.querySelector('.industry-tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
};
const openFacilities = () => {
  industryTab.value = 'facilities';
  void scrollToTabs();
};
const openPrices = async () => {
  industryTab.value = 'facilities';
  await nextTick();
  document.querySelector('.price-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
};
const openBlueprints = () => {
  industryTab.value = 'blueprints';
  void scrollToTabs();
  document.querySelector<HTMLInputElement>('.industry-product input')?.focus({ preventScroll: true });
};
/** 把当前这次计算加入生产计划：产物数量 = 每流程产量 × 流程数 */
const addToPlan = () => {
  const typeID = productType.value?.typeID;
  if (!typeID) return;
  const quantity = result.value ? result.value.baseQuantity * runs.value : undefined;
  void router.push(planLocation(typeID, quantity, { me: me.value, te: te.value }));
};
// 示意图下方活动栏：材料 / 时间研究都进研究面板，用 kind 区分
const onActivitySelect = (next: ActivityKey) => {
  if (next === 'me') goActivity('research', 'material');
  else if (next === 'te') goActivity('research', 'time');
  else goActivity(next);
};

const systemLabel = computed(() => {
  const row = industry.systemRow.value;
  return row ? systemRowName(row, lang.value) : '';
});

const { facilityLabel, facilityTypeID, stockLabel } = useSiteLabels(() => 'engineering', systemLabel);

const materialName = (typeID: number): string => {
  const type = materialTypes.value.get(typeID);
  return type ? pickLocale(type.name, lang.value) : String(typeID);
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

  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loadingProduct.value = false;
  }
};

const onProductSelected = (row: SdeSearchRow) => {
  void loadProduct(row[0]);
};

/** 恢复上次的输入和产物 */
const readParams = (loadStoredProduct = true) => {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return;
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed.runs === 'number') runs.value = Math.max(1, parsed.runs);
    if (typeof parsed.me === 'number') me.value = Math.min(10, Math.max(0, parsed.me));
    if (typeof parsed.te === 'number') te.value = Math.min(20, Math.max(0, parsed.te));
    if (loadStoredProduct && typeof parsed.productTypeID === 'number') {
      void loadProduct(parsed.productTypeID);
    }
  } catch {
    // 忽略损坏的本地存储
  }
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
      }),
    );
  } catch {
    // 忽略存储错误
  }
};

watch(() => [runs.value, me.value, te.value], saveParams);

/** 用登录角色的一张蓝图：带上它的效率，拷贝还带上剩余流程 */
const typeNames = useTypeNames();
const useOwnedBlueprint = async (row: EsiBlueprintRow) => {
  const record = await getBlueprint(row.type_id);
  const product = record?.activities.manufacturing?.products?.[0]?.typeID;
  if (!product) return;
  me.value = row.material_efficiency;
  te.value = row.time_efficiency;
  isBpc.value = !isOriginal(row);
  if (isBpc.value) {
    bpcRuns.value = row.runs;
    runs.value = Math.min(runs.value, row.runs);
  }
  industryTab.value = 'blueprints';
  await loadProduct(product);
};

onMounted(async () => {
  const imported = parseIndustryImport(route.query);
  // 没有上次的选择时保持空界面，等用户放入蓝图
  readParams(!imported);
  if (imported) {
    // 从计划里点过来时，页面还停在原来滚到的位置
    window.scrollTo(0, 0);
    void applyImport(imported);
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
  if (request.te !== undefined) {
    te.value = request.te;
  }
  if (request.runs !== undefined) {
    runs.value = request.runs;
  }
  // 发明产出的是蓝图副本：流程上限取副本流程数
  isBpc.value = request.bpc === true;
  if (request.bpc && request.runs !== undefined) {
    bpcRuns.value = request.runs;
  }
  industryTab.value = 'blueprints';
  industryActivity.value = 'manufacturing';
  await loadProduct(request.typeID);
  if (request.activity === 'invention' && blueprint.value?.activities.invention) {
    // 旧的 /industry?activity=invention 链接：转到发明工具
    void router.replace(inventionLocation(blueprint.value.blueprintTypeID));
    return;
  }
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

.industry-split {
  margin-top: var(--s3);
}

.industry-copy {
  margin-left: var(--s3);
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

@media (max-width: 600px) {
  .industry-product,
  .industry-field,
  .industry-field-wide {
    width: 100%;
    max-width: none;
  }
}

/* 手机宽度：游戏截图式的示意图缩得看不清，下面的控件、卡片和材料表已经包含同样的信息，所以窄屏直接隐藏 */
@media (max-width: 720px) {
  .industry-schematic-wrap {
    display: none;
  }
}
</style>
