<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { getBlueprint, type SdeBlueprint } from '@/core/industry';
import type { EsiBlueprintRow } from '@/core/esi/characterData';
import BlueprintPicker from '@/modules/industry/ui/blueprint/BlueprintPicker.vue';
import BlueprintSetup from '@/modules/industry/ui/blueprint/BlueprintSetup.vue';
import FormulaTag from '@/modules/industry/ui/blueprint/FormulaTag.vue';
import OwnedBlueprints from '@/modules/industry/ui/blueprint/OwnedBlueprints.vue';
import ContractFeeFields from '@/modules/industry/ui/price/ContractFeeFields.vue';
import { contractFees } from '@/modules/industry/domain/plan/contractFees';
import { useTradeFees } from '@/modules/industry/store/useTradeFees';
import PriceSettingsCard from '@/modules/industry/ui/price/PriceSettingsCard.vue';
import { formatJobDuration } from '@/modules/industry/ui/format';
import PriceText from '@/shared/price/PriceText.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { useBlueprintSetup } from '@/modules/industry/store/useBlueprintSetup';
import { useIndustryPrices } from '@/modules/industry/store/useIndustryPrices';
import { priceOrNaN } from '@/modules/industry/domain/prices';
import { useTypeNames } from '@/shared/type/useTypeNames';
import IskInput from '@/shared/price/IskInput.vue';
import { SCIENCE_SKILL, laboratorySlots } from '@/modules/industry/domain/blueprints/science';
import { amortize, computeCopying, copyTimeFactor, maxRunsPerCopy } from '@/modules/industry/domain/jobs/copying/copying';
import { planLocation } from '@/modules/industry/domain/plan/entry';
import { parseCopyingQuery } from '@/modules/industry/domain/jobs/copying/entry';
import { estimatedItemValue, materialQuantity } from '@/modules/industry/domain/manufacturing';
import ActivityStage from '@/modules/industry/ui/ActivityStage.vue';
import { useI18n } from 'vue-i18n';
import { choiceLocation, parseChoiceRequest } from '@/modules/industry/domain/plan/choice';
import PlanChoiceBar from './PlanChoiceBar.vue';
import '@/modules/industry/ui/blueprint/blueprint.css';

const route = useRoute();
const router = useRouter();
const { nameOf } = useTypeNames();
const api = useBlueprintSetup();

const STORAGE_KEY = 'copying-input-v1';
interface Input {
  blueprint: number | null;
  runsPerCopy: number;
  copies: number;
  jobs: number;
  /** 原蓝图的 ME / TE（拷贝会继承；从“我的蓝图”带入，否则手填） */
  me: number;
  te: number;
  /** 想卖出的每份拷贝的价格（0 = 不算利润） */
  salePrice: number;
}
const clamp = (value: unknown, min: number, max: number, fallback: number) =>
  Number.isFinite(Number(value)) && value !== null && value !== '' ? Math.min(max, Math.max(min, Math.round(Number(value)))) : fallback;
const readInput = (): Input => {
  let raw: Record<string, unknown> = {};
  try {
    raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') ?? {};
  } catch {
    // 忽略损坏的存储
  }
  return {
    blueprint: Number.isInteger(Number(raw.blueprint)) && Number(raw.blueprint) > 0 ? Number(raw.blueprint) : null,
    runsPerCopy: clamp(raw.runsPerCopy, 1, 1_000_000, 1),
    copies: clamp(raw.copies, 1, 1_000_000, 1),
    jobs: clamp(raw.jobs, 1, 1_000, 1),
    me: clamp(raw.me, 0, 10, 0),
    te: clamp(raw.te, 0, 20, 0),
    salePrice: Math.max(0, Number(raw.salePrice) || 0),
  };
};
const input = reactive<Input>(readInput());
watch(input, () => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(input));
  } catch {
    // 忽略存储错误
  }
});

const blueprint = ref<SdeBlueprint>();
const loading = ref(false);
const error = ref<string>();
const maxRuns = computed(() => maxRunsPerCopy(blueprint.value?.maxProductionLimit));
const load = async (id: number | null) => {
  blueprint.value = undefined;
  error.value = undefined;
  if (!id) return;
  loading.value = true;
  try {
    const record = await getBlueprint(id);
    if (id !== input.blueprint) return;
    if (!record?.activities.copying) {
      error.value = 'notCopyable';
      return;
    }
    blueprint.value = record;
    input.runsPerCopy = Math.min(input.runsPerCopy, maxRunsPerCopy(record.maxProductionLimit));
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
};
watch(() => input.blueprint, load, { immediate: true });

const select = (id: number | null) => {
  input.blueprint = id;
  input.me = 0;
  input.te = 0;
};
const pickOwned = (row: EsiBlueprintRow) => {
  input.blueprint = row.type_id;
  input.me = clamp(row.material_efficiency, 0, 10, 0);
  input.te = clamp(row.time_efficiency, 0, 20, 0);
};

// 链接参数：?blueprint=<蓝图 id>[&runs=][&copies=]（物品详情页的入口用）
// 从制造 / 研究切过来时带着 ME / TE：拷贝继承原蓝图的等级（只在这组参数变化时套用）
let appliedKey = '';
/** 从生产计划打开时，是给哪个组件算的 */
const request = computed(() => parseChoiceRequest(route.query));
const applyQuery = () => {
  const query = parseCopyingQuery(route.query);
  if (query.blueprintTypeID && query.blueprintTypeID !== input.blueprint) select(query.blueprintTypeID);
  if (query.runs) input.runsPerCopy = query.runs;
  if (query.copies) input.copies = query.copies;
  const key = `${query.blueprintTypeID}:${query.me}:${query.te}`;
  if (key === appliedKey) return;
  appliedKey = key;
  if (query.me !== undefined) input.me = query.me;
  if (query.te !== undefined) input.te = query.te;
};
onMounted(applyQuery);
watch(() => route.query, applyQuery);

/** 拷贝的“最终物品”：制造蓝图取产物，反应配方取反应产物 */
const finalActivity = computed(() => blueprint.value?.activities.manufacturing ?? blueprint.value?.activities.reaction);
const materials = computed(() => finalActivity.value?.materials ?? []);
const productId = computed(() => finalActivity.value?.products?.[0]?.typeID);
const productQty = computed(() => finalActivity.value?.products?.[0]?.quantity ?? 1);
const eiv = computed(() => estimatedItemValue(materials.value, 1, api.adjustedPrices.value));

const slots = computed(() =>
  laboratorySlots(api.level.value(SCIENCE_SKILL.laboratoryOperation), api.level.value(SCIENCE_SKILL.advancedLaboratoryOperation)),
);
const timeFactor = computed(() =>
  copyTimeFactor({
    science: api.level.value(SCIENCE_SKILL.science),
    advancedIndustry: api.level.value(SCIENCE_SKILL.advancedIndustry),
    structureTime: api.timeBonusOf('copying'),
    rigTimePercent: 0,
    security: api.security.value,
  }),
);
const plan = computed(() =>
  blueprint.value
    ? computeCopying({
        sdeSeconds: blueprint.value.activities.copying?.time ?? 0,
        runsPerCopy: input.runsPerCopy,
        copies: input.copies,
        jobs: Math.min(input.jobs, slots.value),
        timeFactor: timeFactor.value,
        eiv: eiv.value,
        ...api.costParams('copying'),
      })
    : undefined,
);

const priceIds = computed(() => [...materials.value.map((m) => m.typeID), ...(productId.value ? [productId.value] : [])]);
const priced = useIndustryPrices(priceIds);
const prices = priced.prices.materials;
const productPrices = priced.prices.products;
const materialCostPerRun = computed(
  () =>
    materials.value.reduce((sum, m) => sum + materialQuantity(m.quantity, input.runsPerCopy, input.me, 1) * priceOrNaN(prices.value, m.typeID), 0) /
    input.runsPerCopy,
);
const productValuePerRun = computed(() => (productId.value ? priceOrNaN(productPrices.value, productId.value) * productQty.value : 0));
const share = computed(() =>
  plan.value ? amortize({ feePerRun: plan.value.feePerRun, materialCostPerRun: materialCostPerRun.value, productValuePerRun: productValuePerRun.value }) : undefined,
);
const percent = (value: number | undefined) => (value === undefined || !Number.isFinite(value) ? '—' : `${(value * 100).toFixed(2)}%`);

/** 拷贝只能挂合同卖，费用由挂的人付 */
const fees = useTradeFees((skillID) => api.level.value(skillID));
const profit = computed(() => {
  if (!plan.value || input.salePrice <= 0) return undefined;
  const revenue = input.salePrice * input.copies;
  const sale = contractFees(revenue, input.copies, fees.contract.value);
  const contract = sale.salesTax + sale.brokerFee;
  const net = revenue - contract - plan.value.fee;
  const hours = plan.value.wallSeconds / 3600;
  return { revenue, contract, net, perHour: hours > 0 ? net / hours : 0 };
});

const skillIds = [
  SCIENCE_SKILL.science,
  SCIENCE_SKILL.advancedIndustry,
  SCIENCE_SKILL.laboratoryOperation,
  SCIENCE_SKILL.advancedLaboratoryOperation,
];

// ---- 示意图舞台（和制造共用同一套界面，这里只给复制自己的输入输出）----
const i18n = useI18n();
/** 「开始」：带着这份拷贝（继承的 ME / TE、每份流程数）去制造；反应配方没有制造活动，不能开始 */
const manufacturedProduct = computed(() => blueprint.value?.activities.manufacturing?.products?.[0]?.typeID);
const manufactureCarry = computed(() =>
  manufacturedProduct.value ? { typeID: manufacturedProduct.value, me: input.me, te: input.te, runs: input.runsPerCopy, bpc: true } : undefined,
);
/** 拿拷贝去卖：这张图纸的拷贝当成品 */
const copyChoice = computed(() =>
  blueprint.value && manufacturedProduct.value && !error.value
    ? { typeID: blueprint.value.blueprintTypeID, quantity: input.copies, runs: input.runsPerCopy, levels: { me: input.me, te: input.te } }
    : undefined,
);
/** 计划里这个组件的 T1 拷贝改成自己拷；计划要的就是这种拷贝时，把流程数和等级带回去 */
const choice = computed(() => {
  if (!request.value) return undefined;
  if (request.value.typeID === copyChoice.value?.typeID) return { ...copyChoice.value, quantity: undefined };
  return { typeID: request.value.typeID, invention: { t1: 'copy' as const } };
});
/** 现在算的就是计划要的那张蓝图 */
const matches = computed(() => !!request.value && input.blueprint === parseCopyingQuery(route.query).blueprintTypeID);
/** 「加入计划」：从计划来的带回那份计划，否则把这些拷贝能造的数量加成新目标 */
const toPlan = () => {
  if (matches.value && choice.value) void router.push(choiceLocation({ ...choice.value, plan: request.value!.plan }));
  else if (manufacturedProduct.value) void router.push(planLocation(manufacturedProduct.value, input.runsPerCopy * input.copies * productQty.value, { me: input.me, te: input.te }));
};
const stageTitle = computed(() => (input.blueprint ? nameOf(input.blueprint) : i18n.t('industry.pickProduct')));
</script>

<template>
  <div class="bp-body activity-panel busy-values" :class="{ 'is-busy': priced.loading.value }">
    <header class="activity-head">
      <h2>{{ $t('copying.title') }}<HelpHint :label="$t('help.about')">{{ $t('copying.subtitle') }}</HelpHint></h2>
    </header>
    <PlanChoiceBar
      :request="request"
      :matches="matches"
      :name="request ? nameOf(request.typeID) : ''"
      :choice="matches ? choice : undefined"
      :copy="copyChoice && { name: nameOf(copyChoice.typeID), choice: copyChoice }"
    />
    <ActivityStage
      activity="copying"
      :api="api"
      :title="stageTitle"
      :blueprint-type-i-d="input.blueprint ?? undefined"
      :activities="blueprint?.activities"
      :rows="[]"
      :product="{ typeID: input.blueprint ?? undefined, name: input.blueprint ? nameOf(input.blueprint) : '', quantity: input.copies }"
      :outcomes="input.blueprint ? [{ typeID: input.blueprint, name: nameOf(input.blueprint) }] : []"
      :outcome-index="input.blueprint ? 0 : undefined"
      :outcome-me="input.me"
      :outcome-te="input.te"
      :outcome-runs="input.runsPerCopy"
      :runs="input.runsPerCopy"
      :max-runs="maxRuns"
      :me="input.me"
      :te="input.te"
      :duration-text="plan ? formatJobDuration(plan.wallSeconds) : '—'"
      :cost="plan?.fee"
      :jobs-used="plan?.jobs"
      :jobs-max="slots"
      :carry-me="input.me"
      :carry-te="input.te"
      :manufacture="manufactureCarry"
      :can-start="Boolean(manufacturedProduct)"
      :required-skills="blueprint && (blueprint.activities.copying?.skills ?? [])"
      @start="toPlan"
      @update:runs="(value: number) => (input.runsPerCopy = value)"
      @update:me="(value: number) => (input.me = value)"
      @update:te="(value: number) => (input.te = value)"
    />
      <div class="bp-row">
        <label class="bp-field" style="min-width: 280px; flex: 1 1 320px">
          <span>{{ $t('research.blueprint') }}</span>
          <BlueprintPicker activity="copying" @select="select" />
        </label>
        <TypeLabel v-if="input.blueprint" :type-id="input.blueprint" :name="nameOf(input.blueprint)" :icon="false" />
      </div>

      <n-collapse>
        <n-collapse-item :title="$t('blueprint.owned.title')" name="owned">
          <OwnedBlueprints activity="copying" :name-of="nameOf" redirect="/industry?activity=copying" @pick="pickOwned" />
        </n-collapse-item>
        <n-collapse-item :title="$t('research.setupTitle')" name="setup">
          <BlueprintSetup :api="api" :skills="skillIds" :name-of="nameOf" :index-activities="['copying']" rigs />
        </n-collapse-item>
      </n-collapse>

      <PriceSettingsCard :prices="priced" :materials="materials.map((m) => m.typeID)" :products="productId ? [productId] : []" :name-of="nameOf" />

      <n-alert v-if="error === 'notCopyable'" type="warning">{{ $t('copying.notCopyable') }}</n-alert>
      <n-alert v-else-if="error" type="error" :title="$t('types.loadFailed')">{{ error }}</n-alert>
      <n-skeleton v-else-if="loading" text :repeat="3" />
      <p v-else-if="!blueprint || !plan" class="bp-note">{{ $t('copying.empty') }}</p>

      <template v-else>
        <p v-if="materials.length === 0 || (api.adjustedPrices.value.size > 0 && eiv === 0)" class="bp-note bp-warn">
          {{ $t('research.noEiv') }}
        </p>
        <section class="bp-card">
          <h2>{{ $t('copying.job') }}</h2>
          <div class="bp-row">
            <label class="bp-field">
              <span>{{ $t('copying.runsPerCopy', { max: maxRuns }) }}</span>
              <n-input-number v-model:value="input.runsPerCopy" :min="1" :max="maxRuns" :precision="0" size="small" />
            </label>
            <label class="bp-field">
              <span>{{ $t('copying.copies') }}</span>
              <n-input-number v-model:value="input.copies" :min="1" :precision="0" size="small" />
            </label>
            <label class="bp-field">
              <span>{{ $t('copying.jobs', { slots }) }}</span>
              <n-input-number v-model:value="input.jobs" :min="1" :max="Math.min(slots, input.copies)" :precision="0" size="small" />
            </label>
            <label class="bp-field">
              <span>ME</span>
              <n-input-number v-model:value="input.me" :min="0" :max="10" :precision="0" size="small" />
            </label>
            <label class="bp-field">
              <span>TE</span>
              <n-input-number v-model:value="input.te" :min="0" :max="20" :step="2" :precision="0" size="small" />
            </label>
          </div>
          <div class="bp-stats">
            <div class="bp-stat">
              <span>{{ $t('copying.output') }}</span>
              <strong>{{ $t('copying.outputText', { copies: input.copies, runs: input.runsPerCopy, me: input.me, te: input.te }) }}</strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('copying.product') }}</span>
              <strong v-if="productId"><TypeLabel :type-id="productId" :name="nameOf(productId)" /></strong>
              <strong v-else>—</strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('research.eiv') }}</span>
              <strong><PriceText :value="eiv" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('copying.totalTime') }} <FormulaTag formula="copying.jobTimeSeconds" /></span>
              <strong>{{ formatJobDuration(plan.totalSeconds) }}</strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('copying.wallTime', { jobs: plan.jobs }) }}</span>
              <strong>{{ formatJobDuration(plan.wallSeconds) }}</strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('copying.baseTime') }}</span>
              <strong>{{ formatJobDuration(plan.baseSeconds) }}</strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('research.totalFee') }} <FormulaTag formula="copying.jobCost" /></span>
              <strong><PriceText :value="plan.fee" /></strong>
            </div>
          </div>
          <p class="bp-note">{{ $t('copying.feeBreakdown') }}</p>
          <div class="bp-table-wrap">
            <table class="bp-table">
              <tbody>
                <tr>
                  <td>{{ $t('copying.partIndex') }}</td>
                  <td class="num"><PriceText :value="plan.feeBreakdown.costIndexPart" /></td>
                </tr>
                <tr>
                  <td>{{ $t('copying.partTax') }}</td>
                  <td class="num"><PriceText :value="plan.feeBreakdown.facilityTax" /></td>
                </tr>
                <tr>
                  <td>SCC</td>
                  <td class="num"><PriceText :value="plan.feeBreakdown.sccSurcharge" /></td>
                </tr>
                <tr v-if="plan.feeBreakdown.alphaTax > 0">
                  <td>Alpha</td>
                  <td class="num"><PriceText :value="plan.feeBreakdown.alphaTax" /></td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="bp-card">
          <h2>{{ $t('copying.amortize.title') }}<HelpHint :label="$t('help.calc')">{{ $t('copying.amortize.note') }}</HelpHint></h2>
          <div class="bp-stats">
            <div class="bp-stat">
              <span>{{ $t('copying.amortize.perCopy') }}</span>
              <strong><PriceText :value="plan.feePerCopy" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('copying.amortize.perRun') }}</span>
              <strong><PriceText :value="plan.feePerRun" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('copying.amortize.materials') }}</span>
              <strong class="busy-num"><PriceText :value="materialCostPerRun" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('copying.amortize.shareMaterials') }}</span>
              <strong class="busy-num"><span>{{ percent(share?.shareOfMaterials) }}</span></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('copying.amortize.shareProduct') }}</span>
              <strong class="busy-num"><span>{{ percent(share?.shareOfProduct) }}</span></strong>
            </div>
          </div>
          <label class="bp-field" style="max-width: 260px">
            <span>{{ $t('copying.amortize.salePrice') }}</span>
            <IskInput v-model:value="input.salePrice" clearable />
          </label>
          <ContractFeeFields v-if="profit" :fees="fees" />
          <div v-if="profit" class="bp-stats">
            <div class="bp-stat">
              <span>{{ $t('copying.amortize.revenue') }}</span>
              <strong><PriceText :value="profit.revenue" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('copying.amortize.contract') }}</span>
              <strong><PriceText :value="profit.contract" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('copying.amortize.net') }}</span>
              <strong><PriceText :value="profit.net" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('copying.amortize.perHour') }}</span>
              <strong><PriceText :value="profit.perHour" /></strong>
            </div>
          </div>
        </section>
      </template>
      <p class="bp-sources">{{ $t('help.sources') }}<HelpHint :label="$t('help.sources')">{{ $t('copying.sources') }}</HelpHint></p>
  </div>
</template>
