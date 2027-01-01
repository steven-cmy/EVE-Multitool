<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { getSearchRowMap, getTypeDogma } from '@/core/sde';
import { getBlueprint, type SdeBlueprint } from '@/core/industry';
import BlueprintPicker from '@/modules/industry/ui/blueprint/BlueprintPicker.vue';
import BlueprintSetup from '@/modules/industry/ui/blueprint/BlueprintSetup.vue';
import FormulaTag from '@/modules/industry/ui/blueprint/FormulaTag.vue';
import PriceSettingsCard from '@/modules/industry/ui/price/PriceSettingsCard.vue';
import { formatJobDuration } from '@/modules/industry/ui/format';
import PriceText from '@/shared/price/PriceText.vue';
import BusyArea from '@/shared/settled/BusyArea.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { loadBlueprintMap } from '@/modules/industry/store/useBlueprintTable';
import { useBlueprintSetup } from '@/modules/industry/store/useBlueprintSetup';
import { useIndustryPrices } from '@/modules/industry/store/useIndustryPrices';
import { priceOrNaN } from '@/modules/industry/domain/prices';
import { useTypeNames } from '@/shared/type/useTypeNames';
import IskInput from '@/shared/price/IskInput.vue';
import { SCIENCE_SKILL } from '@/modules/industry/domain/blueprints/science';
import { industryImportLocation } from '@/modules/industry/domain/importLink';
import {
  DECRYPTOR_GROUP_ID,
  classifyInventionSkills,
  compareDecryptors,
  inventionTimeFactor,
  parseDecryptor,
  pickBestDecryptor,
  type Decryptor,
} from '@/modules/industry/domain/jobs/invention/invention';
import { parseReverseQuery, isRelicGroup } from '@/modules/industry/domain/jobs/reverse/entry';
import { estimatedItemValue } from '@/modules/industry/domain/manufacturing';
import { computeReverse, relicCondition } from '@/modules/industry/domain/jobs/reverse/reverse';
import ActivityStage from '@/modules/industry/ui/ActivityStage.vue';
import DecryptorPicker from '@/modules/industry/ui/DecryptorPicker.vue';
import type { SchematicRow, SchematicTile } from '@/modules/industry/ui/IndustrySchematic.vue';
import { useI18n } from 'vue-i18n';
import { choiceLocation, parseChoiceRequest } from '@/modules/industry/domain/plan/choice';
import PlanChoiceBar from './PlanChoiceBar.vue';
import '@/modules/industry/ui/blueprint/blueprint.css';

const route = useRoute();
const router = useRouter();
const { nameOf, rowOf, ready } = useTypeNames();
const api = useBlueprintSetup();

const STORAGE_KEY = 'reverse-input-v1';
interface Input {
  relic: number | null;
  outcome: number | null;
  /** 遗物价格来源：market = 市场价，manual = 手填（遗物成交少，市场价常不可靠），free = 已有不计成本 */
  relicMode: 'market' | 'manual' | 'free';
  relicPrice: number;
  decryptor: number | null;
  /** 自动选每流程期望成本最低的解码器（手选后关掉） */
  decryptorAuto: boolean;
}
const readInput = (): Input => {
  let raw: Record<string, unknown> = {};
  try {
    raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') ?? {};
  } catch {
    // 忽略损坏的存储
  }
  const id = (value: unknown) => (Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null);
  return {
    relic: id(raw.relic),
    outcome: id(raw.outcome),
    relicMode: raw.relicMode === 'manual' || raw.relicMode === 'free' ? raw.relicMode : 'market',
    relicPrice: Math.max(0, Number(raw.relicPrice) || 0),
    decryptor: id(raw.decryptor),
    decryptorAuto: raw.decryptorAuto === true,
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

const relic = ref<SdeBlueprint>();
const loading = ref(false);
const error = ref<string>();
const load = async (id: number | null) => {
  relic.value = undefined;
  error.value = undefined;
  if (!id) return;
  loading.value = true;
  try {
    const record = await getBlueprint(id);
    if (id !== input.relic) return;
    if (!record?.activities.invention) {
      error.value = 'notRelic';
      return;
    }
    relic.value = record;
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
};
watch(() => input.relic, load, { immediate: true });

const select = (id: number | null) => {
  input.relic = id;
  input.outcome = null;
};
/** 从生产计划打开时，是给哪个组件算的 */
const request = computed(() => parseChoiceRequest(route.query));
const applyQuery = () => {
  const query = parseReverseQuery(route.query);
  if (query.relic && query.relic !== input.relic) select(query.relic);
  if (query.outcome) input.outcome = query.outcome;
  const wanted = request.value?.invention;
  if (wanted?.t1) input.relicMode = wanted.t1 !== 'buy' ? 'market' : wanted.t1Price === 0 ? 'free' : 'manual';
  if (wanted?.t1Price) input.relicPrice = wanted.t1Price;
  if (wanted?.decryptor !== undefined) {
    input.decryptorAuto = wanted.decryptor === 'auto';
    input.decryptor = typeof wanted.decryptor === 'number' ? wanted.decryptor : null;
  }
};
onMounted(applyQuery);
watch(() => route.query, applyQuery);

// ---- 遗物数据 ----
const reverse = computed(() => relic.value?.activities.invention);
const products = computed(() => reverse.value?.products ?? []);
const materials = computed(() => reverse.value?.materials ?? []);
const base = computed(() => products.value[0]);
/** 选中的产出蓝图 */
const stageProduct = computed(() => products.value.find((entry) => entry.typeID === input.outcome) ?? products.value[0]);
const condition = computed(() => (input.relic ? relicCondition(rowOf(input.relic)?.[1] ?? '') : undefined));
const isRelic = computed(() => !input.relic || !ready.value || isRelicGroup(rowOf(input.relic)?.[3]));

const blueprintMap = ref<Map<number, SdeBlueprint>>(new Map());
onMounted(async () => {
  blueprintMap.value = await loadBlueprintMap().catch(() => new Map());
});
/** T3 蓝图 → 它制造的物品（送进工业工具用） */
const manufactured = (blueprint: number) => blueprintMap.value.get(blueprint)?.activities.manufacturing?.products?.[0]?.typeID;

// ---- 解码器 ----
const decryptors = ref<Decryptor[]>([]);
watch(
  ready,
  async (isReady) => {
    if (!isReady || decryptors.value.length) return;
    const rows = [...(await getSearchRowMap()).values()].filter((row) => row[3] === DECRYPTOR_GROUP_ID);
    const parsed = await Promise.all(
      rows.map(async (row) => {
        const dogma = await getTypeDogma(row[0]).catch(() => undefined);
        return parseDecryptor(row[0], row[1], dogma?.dogmaAttributes ?? []);
      }),
    );
    decryptors.value = parsed.sort((a, b) => a.typeID - b.typeID);
  },
  { immediate: true },
);

// ---- 技能 ----
const skillIds = computed(() => (reverse.value?.skills ?? []).map((skill) => skill.typeID));
const classified = computed(() => classifyInventionSkills(skillIds.value, (id) => rowOf(id)?.[1] ?? ''));
const levelOf = (id: number | undefined) => (id ? api.level.value(id) : 0);
const skills = computed(() => ({
  encryption: levelOf(classified.value.encryption),
  science1: levelOf(classified.value.sciences[0]),
  science2: levelOf(classified.value.sciences[1]),
}));
const setupSkills = computed(() => [...skillIds.value, SCIENCE_SKILL.advancedIndustry, SCIENCE_SKILL.laboratoryOperation, SCIENCE_SKILL.advancedLaboratoryOperation]);

// ---- 价格 ----
const priceIds = computed(() => [
  ...materials.value.map((m) => m.typeID),
  ...decryptors.value.map((d) => d.typeID),
]);
const priced = useIndustryPrices(priceIds);
const prices = priced.prices.materials;
// 遗物没有市场分类，和别的物品放进同一个批量请求会整批 400，所以单独查
const relicIds = computed(() => (input.relic ? [input.relic] : []));
const relicPriced = useIndustryPrices(relicIds);
const datacoreCost = computed(() => materials.value.reduce((sum, m) => sum + m.quantity * priceOrNaN(prices.value, m.typeID), 0));
const marketRelicPrice = computed(() => (input.relic ? priceOrNaN(relicPriced.prices.materials.value, input.relic) : 0));
const relicPrice = computed(() => (input.relicMode === 'free' ? 0 : input.relicMode === 'manual' ? input.relicPrice : marketRelicPrice.value));

// ---- 计算 ----
const costParams = computed(() => {
  const params = api.costParams('reverse_engineering');
  // ESI 目前没有 reverse_engineering 的成本指数时退回 invention 指数（估算）
  return { ...params, costIndex: api.costIndexOf('reverse_engineering') || api.costIndexOf('invention') };
});
/** 任务费按要逆向出的那张蓝图所造产物的材料算 */
const eiv = computed(() =>
  estimatedItemValue(
    (stageProduct.value && blueprintMap.value.get(stageProduct.value.typeID)?.activities.manufacturing?.materials) || [],
    1,
    api.adjustedPrices.value,
  ),
);
const baseInput = computed(() => ({
  baseProbability: base.value?.probability ?? 0,
  baseRuns: base.value?.quantity ?? 1,
  skills: skills.value,
  eiv: eiv.value,
  datacoreCost: datacoreCost.value,
  sdeSeconds: reverse.value?.time ?? 0,
  timeFactor: inventionTimeFactor(api.level.value(SCIENCE_SKILL.advancedIndustry), api.timeBonusOf('reverse_engineering')),
  relicPrice: relicPrice.value,
  ...costParams.value,
}));
const plan = computed(() =>
  relic.value && base.value
    ? computeReverse({
        ...baseInput.value,
        decryptor: chosenDecryptor.value,
        decryptorPrice: chosenDecryptor.value ? priceOrNaN(prices.value, chosenDecryptor.value.typeID) : 0,
      })
    : undefined,
);
const rows = computed(() => {
  if (!relic.value || !base.value) return [];
  const { relicPrice: price, ...rest } = baseInput.value;
  return compareDecryptors({ ...rest, bpc: { kind: 'buy', price } }, [
    { price: 0 },
    ...decryptors.value.map((decryptor) => ({ decryptor, price: priceOrNaN(prices.value, decryptor.typeID) })),
  ]);
});

/** 自动模式：比较表里每流程期望成本最低且查得到价格的一行；手选模式取手选的解码器 */
const autoRow = computed(() => pickBestDecryptor(rows.value, (typeID) => prices.value.has(typeID)));
const chosenDecryptor = computed(() =>
  input.decryptorAuto ? autoRow.value?.option.decryptor : decryptors.value.find((entry) => entry.typeID === input.decryptor),
);
const pickerOpen = ref(false);
const chooseDecryptor = (typeID: number | null) => {
  input.decryptorAuto = false;
  input.decryptor = typeID;
};
const onPickSlot = (payload: { rowKey: string; action: string }) => {
  if (payload.action === 'decryptor') pickerOpen.value = true;
};

const percent = (value: number) => (Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : '—');
const signed = (value: number) => (value > 0 ? `+${value}` : String(value));
const toManufacturing = (blueprint: number) => {
  const item = manufactured(blueprint);
  if (!plan.value || !item) return;
  void router.push(industryImportLocation({ typeID: item, activity: 'manufacturing', me: plan.value.me, te: plan.value.te, runs: plan.value.runs, bpc: true }));
};

/** 逆向产出 T3 蓝图副本：去制造它的产物 */
const manufactureCarry = computed(() => {
  const item = stageProduct.value ? manufactured(stageProduct.value.typeID) : undefined;
  return plan.value && item ? { typeID: item, me: plan.value.me, te: plan.value.te, runs: plan.value.runs, bpc: true } : undefined;
});

/** 带进计划的选择；手上已有的古文物当作 0 价买来的 */
const choice = computed(() => {
  const item = stageProduct.value ? manufactured(stageProduct.value.typeID) : undefined;
  if (!plan.value || !item || !input.relic) return undefined;
  return {
    // 计划里的成品就是这张图纸拷贝时，带回给它
    typeID: request.value?.typeID === stageProduct.value!.typeID ? stageProduct.value!.typeID : item,
    quantity: plan.value.runs,
    invention: {
      relic: input.relic,
      ...(input.relicMode === 'market' ? { t1: 'auto' as const } : { t1: 'buy' as const, t1Price: relicPrice.value }),
      decryptor: input.decryptorAuto ? ('auto' as const) : (chosenDecryptor.value?.typeID ?? ('none' as const)),
    },
  };
});
/** 只逆向工程、拿图纸拷贝去卖 */
const copyChoice = computed(() => (choice.value ? { name: nameOf(stageProduct.value!.typeID), choice: { ...choice.value, typeID: stageProduct.value!.typeID, quantity: 1 } } : undefined));
/** 「加入计划」：从计划来的带回那份计划，否则加成新目标 */
const toPlan = () => {
  if (!choice.value) return;
  const wanted = request.value?.typeID === choice.value.typeID ? request.value : undefined;
  void router.push(choiceLocation(wanted ? { ...choice.value, quantity: undefined, plan: wanted.plan } : choice.value));
};

// ---- 示意图舞台：左边是遗物、数据核心和解码器，右边是逆向出的 T3 蓝图 ----
const i18n = useI18n();
const stageTile = (typeID: number, quantity: number): SchematicTile => ({ typeID, quantity, name: nameOf(typeID), unitPrice: prices.value.get(typeID) });
const stageRows = computed<SchematicRow[]>(() => [
  {
    key: 'items',
    icon: 'items',
    label: i18n.t('industry.tip.items'),
    tiles: input.relic ? [{ typeID: input.relic, quantity: 1, name: nameOf(input.relic), unitPrice: Number.isNaN(relicPrice.value) ? undefined : relicPrice.value }] : [],
    flex: true,
  },
  { key: 'datacores', icon: 'datacores', label: i18n.t('industry.tip.datacores'), tiles: materials.value.map((m) => stageTile(m.typeID, m.quantity)), flex: false },
  {
    key: 'optional',
    icon: 'optional',
    label: i18n.t('industry.tip.optional'),
    // 点这一格弹出解码器选择（无论有没有选）
    tiles: [
      chosenDecryptor.value
        ? { ...stageTile(chosenDecryptor.value.typeID, 1), action: 'decryptor' }
        : { typeID: 0, quantity: 0, placeholder: true, action: 'decryptor', name: i18n.t('invention.picker.title') },
    ],
    flex: true,
  },
]);
const stageTitle = computed(() => (input.relic ? nameOf(input.relic) : i18n.t('industry.pickProduct')));
const stageOutcomes = computed(() => products.value.map((entry) => ({ typeID: entry.typeID, name: nameOf(entry.typeID), probability: entry.probability })));
const stageOutcomeIndex = computed(() => (stageProduct.value ? products.value.indexOf(stageProduct.value) : undefined));
</script>

<template>
  <div class="bp-body activity-panel busy-values" :class="{ 'is-busy': priced.loading.value }">
    <header class="activity-head">
      <h2>{{ $t('reverse.title') }}<HelpHint :label="$t('help.about')">{{ $t('reverse.subtitle') }}</HelpHint></h2>
    </header>
    <PlanChoiceBar :request="request" :matches="!!choice && request?.typeID === choice.typeID" :name="choice ? nameOf(choice.typeID) : ''" :choice="choice" :copy="copyChoice" />
    <ActivityStage
      activity="reverse"
      :api="api"
      :title="stageTitle"
      :blueprint-type-i-d="stageProduct?.typeID"
      :activities="stageProduct ? blueprintMap.get(stageProduct.typeID)?.activities : undefined"
      :manufacture="manufactureCarry"
      :rows="stageRows"
      :product="{ typeID: stageProduct?.typeID, name: stageProduct ? nameOf(stageProduct.typeID) : '', quantity: plan?.runs ?? 1 }"
      :outcomes="stageOutcomes"
      :outcome-index="stageOutcomeIndex"
      :probability="plan?.probability"
      :outcome-me="plan?.me"
      :outcome-te="plan?.te"
      :outcome-runs="plan?.runs"
      hide-runs
      hide-bonus
      :duration-text="plan ? formatJobDuration(plan.attemptSeconds) : '—'"
      :cost="plan?.attemptTotal"
      :can-start="Boolean(plan && stageProduct && manufactured(stageProduct.typeID))"
      :required-skills="relic && (reverse?.skills ?? [])"
      @select-outcome="(index: number) => (input.outcome = products[index]?.typeID ?? null)"
      @pick-slot="onPickSlot"
      @start="toPlan"
    />
    <DecryptorPicker
      v-model:show="pickerOpen"
      :rows="rows"
      :selected="input.decryptor"
      :auto="input.decryptorAuto"
      :auto-row="autoRow"
      :name-of="nameOf"
      :has-price="(typeID: number) => prices.has(typeID)"
      @choose="chooseDecryptor"
      @auto="input.decryptorAuto = true"
    />
      <div class="bp-row">
        <label class="bp-field" style="min-width: 280px; flex: 1 1 320px">
          <span>{{ $t('reverse.relic') }}</span>
          <BlueprintPicker activity="invention" relics="only" @select="select" />
        </label>
        <TypeLabel v-if="input.relic" :type-id="input.relic" :name="nameOf(input.relic)" />
      </div>

      <n-collapse>
        <n-collapse-item :title="$t('research.setupTitle')" name="setup">
          <BlueprintSetup :api="api" :skills="setupSkills" :name-of="nameOf" :index-activities="['reverse_engineering', 'invention']" rigs />
        </n-collapse-item>
      </n-collapse>

      <PriceSettingsCard :prices="priced" :materials="[...materials, ...decryptors].map((m) => m.typeID)" :name-of="nameOf" />

      <n-alert v-if="error === 'notRelic' || !isRelic" type="warning">{{ $t('reverse.notRelic') }}</n-alert>
      <n-alert v-else-if="error" type="error" :title="$t('types.loadFailed')">{{ error }}</n-alert>
      <n-skeleton v-else-if="loading" text :repeat="3" />
      <p v-else-if="!relic || !plan || !base" class="bp-note">{{ $t('reverse.empty') }}</p>

      <template v-else>
        <section class="bp-card">
          <h2>{{ $t('reverse.setup') }}</h2>
          <div class="bp-stats">
            <div class="bp-stat">
              <span>{{ $t('reverse.condition') }} <FormulaTag formula="reverse.relicTable" /></span>
              <strong>{{ condition ? $t(`reverse.conditions.${condition}`) : '—' }}</strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('reverse.baseChance') }}</span>
              <strong>{{ percent(base.probability ?? 0) }}</strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('reverse.baseRuns') }}</span>
              <strong>{{ base.quantity }}</strong>
            </div>
          </div>
          <div class="bp-row">
            <label class="bp-field" style="min-width: 260px">
              <span>{{ $t('invention.decryptor') }}<template v-if="input.decryptorAuto"> · {{ $t('invention.picker.auto') }}</template></span>
              <n-select
                :value="chosenDecryptor?.typeID ?? null"
                clearable
                :placeholder="$t('invention.noDecryptor')"
                :options="decryptors.map((d) => ({ value: d.typeID, label: nameOf(d.typeID) }))"
                size="small"
                @update:value="(v: number | null) => chooseDecryptor(v)"
              />
            </label>
            <n-button size="small" @click="pickerOpen = true">{{ $t('invention.picker.open') }}</n-button>
            <label class="bp-field">
              <span>{{ $t('reverse.relicPrice') }}</span>
              <n-radio-group v-model:value="input.relicMode" size="small">
                <n-radio-button value="market">{{ $t('reverse.priceMarket') }}</n-radio-button>
                <n-radio-button value="manual">{{ $t('reverse.priceManual') }}</n-radio-button>
                <n-radio-button value="free">{{ $t('reverse.priceFree') }}</n-radio-button>
              </n-radio-group>
            </label>
            <label v-if="input.relicMode === 'manual'" class="bp-field">
              <span>{{ $t('reverse.relicPriceInput') }}</span>
              <IskInput v-model:value="input.relicPrice" />
            </label>
          </div>
          <p v-if="input.relicMode === 'market' && marketRelicPrice === 0" class="bp-note bp-warn">{{ $t('reverse.noRelicPrice') }}</p>
          <p class="bp-note">{{ $t('invention.skillsNote', { enc: skills.encryption, s1: skills.science1, s2: skills.science2 }) }}</p>
        </section>

        <section class="bp-card">
          <h2>{{ $t('invention.result') }}<HelpHint :label="$t('help.calc')">{{ $t('reverse.consumed') }}</HelpHint></h2>
          <div class="bp-stats">
            <div class="bp-stat">
              <span>{{ $t('invention.chance') }} <FormulaTag formula="reverse.probability" /></span>
              <strong>{{ percent(plan.probability) }}</strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('reverse.output') }} <FormulaTag formula="reverse.outputBlueprint" /></span>
              <strong>{{ $t('invention.outputText', { me: plan.me, te: plan.te, runs: plan.runs }) }}</strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('invention.attempt') }}</span>
              <strong><PriceText :value="plan.attemptTotal" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('reverse.perAny') }} <FormulaTag formula="reverse.outcomePick" /></span>
              <strong class="busy-num"><PriceText :value="plan.expectedPerBpc" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('invention.perRun') }}</span>
              <strong class="busy-num"><PriceText :value="plan.expectedPerRun" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('invention.time') }} <FormulaTag formula="reverse.jobTime" /></span>
              <strong>{{ formatJobDuration(plan.attemptSeconds) }}</strong>
            </div>
          </div>
          <div class="bp-table-wrap">
            <table class="bp-table">
              <tbody>
                <tr>
                  <td>{{ $t('invention.partJob') }} <FormulaTag formula="reverse.jobCost" /></td>
                  <td class="num"><PriceText :value="plan.parts.job" /></td>
                </tr>
                <tr v-for="m in materials" :key="m.typeID">
                  <td><TypeLabel :type-id="m.typeID" :name="nameOf(m.typeID)" /> × {{ m.quantity }}</td>
                  <td class="num"><PriceText :value="m.quantity * priceOrNaN(prices, m.typeID)" /></td>
                </tr>
                <tr v-if="chosenDecryptor">
                  <td><TypeLabel :type-id="chosenDecryptor.typeID" :name="nameOf(chosenDecryptor.typeID)" /></td>
                  <td class="num"><PriceText :value="plan.parts.decryptor" /></td>
                </tr>
                <tr>
                  <td>{{ $t('reverse.partRelic') }}</td>
                  <td class="num"><PriceText :value="plan.parts.bpc" /></td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="bp-card">
          <h2>{{ $t('reverse.outcomes', { count: products.length }) }}</h2>
          <div class="bp-table-wrap">
            <table class="bp-table">
              <thead>
                <tr>
                  <th>{{ $t('reverse.outcomeT3') }}</th>
                  <th class="num">{{ $t('invention.chance') }}</th>
                  <th class="num">{{ $t('invention.outputShort') }}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="product in products" :key="product.typeID" :class="{ 'bp-best': product.typeID === input.outcome }">
                  <td><TypeLabel :type-id="product.typeID" :name="nameOf(product.typeID)" :icon="false" /></td>
                  <td class="num">{{ percent(plan.probability) }}</td>
                  <td class="num">{{ plan.me }} / {{ plan.te }} / {{ plan.runs }}</td>
                  <td class="num">
                    <n-button v-if="manufactured(product.typeID)" size="tiny" @click="toManufacturing(product.typeID)">
                      {{ $t('invention.toManufacturing') }}
                    </n-button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="bp-note">{{ $t('reverse.outcomesNote') }}</p>
        </section>

        <section class="bp-card">
          <h2>{{ $t('invention.compare') }}<HelpHint :label="$t('help.about')">{{ $t('reverse.compareNote') }}</HelpHint></h2>
          <BusyArea :busy="priced.loading.value"><div class="bp-table-wrap">
            <table class="bp-table">
              <thead>
                <tr>
                  <th>{{ $t('invention.decryptor') }}</th>
                  <th class="num">{{ $t('invention.chance') }}</th>
                  <th class="num">{{ $t('invention.outputShort') }}</th>
                  <th class="num">{{ $t('invention.decryptorPrice') }}</th>
                  <th class="num">{{ $t('reverse.perAny') }}</th>
                  <th class="num">{{ $t('invention.perRun') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in rows"
                  :key="row.option.decryptor?.typeID ?? 0"
                  :class="{ 'bp-best': row.best }"
                  style="cursor: pointer"
                  @click="chooseDecryptor(row.option.decryptor?.typeID ?? null)"
                >
                  <td>
                    <template v-if="row.option.decryptor">
                      <TypeLabel :type-id="row.option.decryptor.typeID" :name="nameOf(row.option.decryptor.typeID)" />
                      <small class="bp-note">
                        ×{{ row.option.decryptor.probabilityMultiplier }} · {{ signed(row.option.decryptor.runsModifier) }}
                        {{ $t('invention.runsShort') }} · ME {{ signed(row.option.decryptor.meModifier) }} · TE {{ signed(row.option.decryptor.teModifier) }}
                      </small>
                    </template>
                    <template v-else>{{ $t('invention.noDecryptor') }}</template>
                    <n-tag v-if="row.best" size="tiny" type="success" :bordered="false">{{ $t('invention.best') }}</n-tag>
                  </td>
                  <td class="num">{{ percent(row.plan.probability) }}</td>
                  <td class="num">{{ row.plan.me }} / {{ row.plan.te }} / {{ row.plan.runs }}</td>
                  <td class="num"><PriceText :value="row.option.price" /></td>
                  <td class="num"><PriceText :value="row.plan.expectedPerBpc" /></td>
                  <td class="num"><PriceText :value="row.plan.expectedPerRun" /></td>
                </tr>
              </tbody>
            </table>
          </div></BusyArea>
        </section>
      </template>
      <p class="bp-sources">{{ $t('help.sources') }}<HelpHint :label="$t('help.sources')">{{ $t('reverse.sources') }}</HelpHint></p>
  </div>
</template>

<style scoped>
.bp-best td {
  background: color-mix(in srgb, var(--accent, #4a9) 10%, transparent);
}
</style>
