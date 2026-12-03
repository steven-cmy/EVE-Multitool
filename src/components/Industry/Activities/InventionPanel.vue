<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { getSearchRowMap, getTypeDogma } from '@/api/sde';
import { getBlueprint, type SdeBlueprint } from '@/api/industry';
import type { EsiBlueprintRow } from '@/api/esi/characterData';
import BlueprintPicker from '@/components/Blueprint/BlueprintPicker.vue';
import BlueprintSetup from '@/components/Blueprint/BlueprintSetup.vue';
import FormulaTag from '@/components/Blueprint/FormulaTag.vue';
import OwnedBlueprints from '@/components/Blueprint/OwnedBlueprints.vue';
import MarketOptions from '@/components/Harvest/MarketOptions.vue';
import { formatJobDuration } from '@/components/Industry/format';
import PriceText from '@/components/Price/PriceText.vue';
import TypeLabel from '@/components/Type/TypeLabel.vue';
import { loadBlueprintMap } from '@/composables/useBlueprintTable';
import { useBlueprintSetup } from '@/composables/useBlueprintSetup';
import { useItemPrices } from '@/composables/useItemPrices';
import { usePriceBasis } from '@/composables/usePriceBasis';
import { useTypeNames } from '@/composables/useTypeNames';
import { SCIENCE_SKILL } from '@/tools/blueprints/science';
import { copyTimeFactor, singleRunCopy } from '@/tools/copying/copying';
import { estimatedItemValue } from '@/tools/industry/manufacturing';
import { industryImportLocation } from '@/tools/industry/importLink';
import { parseInventionQuery } from '@/tools/invention/entry';
import {
  DECRYPTOR_GROUP_ID,
  classifyInventionSkills,
  compareDecryptors,
  computeInventionPlan,
  inventionTimeFactor,
  parseDecryptor,
  type BpcSource,
  type Decryptor,
} from '@/tools/invention/invention';
import ActivityStage from '@/components/Industry/ActivityStage.vue';
import type { SchematicRow, SchematicTile } from '@/components/Industry/IndustrySchematic.vue';
import { useI18n } from 'vue-i18n';
import '@/components/Blueprint/blueprint.css';

const route = useRoute();
const router = useRouter();
const { nameOf, rowOf, ready } = useTypeNames();
const api = useBlueprintSetup();
const basis = usePriceBasis('invention-price-basis', 'sellBest');

const STORAGE_KEY = 'invention-input-v1';
interface Input {
  blueprint: number | null;
  /** 要发明的 T2 蓝图（SDE 发明产物的 typeID）；null = 第一个 */
  outcome: number | null;
  bpcMode: 'copy' | 'buy' | 'free';
  bpcPrice: number;
  decryptor: number | null;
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
    blueprint: id(raw.blueprint),
    outcome: id(raw.outcome),
    bpcMode: raw.bpcMode === 'buy' || raw.bpcMode === 'free' ? raw.bpcMode : 'copy',
    bpcPrice: Math.max(0, Number(raw.bpcPrice) || 0),
    decryptor: id(raw.decryptor),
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
const load = async (id: number | null) => {
  blueprint.value = undefined;
  error.value = undefined;
  if (!id) return;
  loading.value = true;
  try {
    const record = await getBlueprint(id);
    if (id !== input.blueprint) return;
    if (!record?.activities.invention) {
      error.value = 'notInventable';
      return;
    }
    blueprint.value = record;
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
};
watch(() => input.blueprint, load, { immediate: true });

const select = (id: number | null) => {
  input.blueprint = id;
  input.outcome = null;
};
const pickOwned = (row: EsiBlueprintRow) => select(row.type_id);

const applyQuery = () => {
  const query = parseInventionQuery(route.query);
  if (query.blueprintTypeID && query.blueprintTypeID !== input.blueprint) select(query.blueprintTypeID);
  if (query.outcome) input.outcome = query.outcome;
};
onMounted(applyQuery);
watch(() => route.query, applyQuery);

// ---- 蓝图数据 ----
const invention = computed(() => blueprint.value?.activities.invention);
const products = computed(() => invention.value?.products ?? []);
const product = computed(() => products.value.find((entry) => entry.typeID === input.outcome) ?? products.value[0]);
const materials = computed(() => invention.value?.materials ?? []);
const t1Materials = computed(() => blueprint.value?.activities.manufacturing?.materials ?? []);
const t1Eiv = computed(() => estimatedItemValue(t1Materials.value, 1, api.adjustedPrices.value));

// T2 蓝图的制造产物（用来比较成品价值、送进工业工具）
const blueprintMap = ref<Map<number, SdeBlueprint>>(new Map());
onMounted(async () => {
  blueprintMap.value = await loadBlueprintMap().catch(() => new Map());
});
const t2Product = computed(() => (product.value ? blueprintMap.value.get(product.value.typeID)?.activities.manufacturing?.products?.[0] : undefined));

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
const chosenDecryptor = computed(() => decryptors.value.find((entry) => entry.typeID === input.decryptor));

// ---- 技能 ----
const skillIds = computed(() => (invention.value?.skills ?? []).map((skill) => skill.typeID));
const classified = computed(() => classifyInventionSkills(skillIds.value, (id) => rowOf(id)?.[1] ?? ''));
const levelOf = (id: number | undefined) => (id ? api.level.value(id) : 0);
const skills = computed(() => ({
  encryption: levelOf(classified.value.encryption),
  science1: levelOf(classified.value.sciences[0]),
  science2: levelOf(classified.value.sciences[1]),
}));
const setupSkills = computed(() => [
  ...skillIds.value,
  SCIENCE_SKILL.advancedIndustry,
  SCIENCE_SKILL.science,
  SCIENCE_SKILL.laboratoryOperation,
  SCIENCE_SKILL.advancedLaboratoryOperation,
]);

// ---- 价格 ----
const priceIds = computed(() => [
  ...materials.value.map((m) => m.typeID),
  ...decryptors.value.map((d) => d.typeID),
  ...(t2Product.value ? [t2Product.value.typeID] : []),
]);
const { prices } = useItemPrices(priceIds, basis);
const datacoreCost = computed(() => materials.value.reduce((sum, m) => sum + m.quantity * (prices.value.get(m.typeID) ?? 0), 0));
const missingPrices = computed(() => materials.value.some((m) => !prices.value.has(m.typeID)));

// ---- T1 拷贝 ----
const copyTimeFactorValue = computed(() =>
  copyTimeFactor({
    science: api.level.value(SCIENCE_SKILL.science),
    advancedIndustry: api.level.value(SCIENCE_SKILL.advancedIndustry),
    structureTime: api.timeBonus.value,
    rigTimePercent: api.rigTime.value,
    security: api.security.value,
  }),
);
const bpc = computed<BpcSource>(() => {
  if (input.bpcMode === 'buy') return { kind: 'buy', price: input.bpcPrice };
  if (input.bpcMode === 'free') return { kind: 'free' };
  const copy = singleRunCopy({
    sdeSeconds: blueprint.value?.activities.copying?.time ?? 0,
    timeFactor: copyTimeFactorValue.value,
    eiv: t1Eiv.value,
    ...api.costParams('copying'),
  });
  return { kind: 'copy', ...copy };
});

const timeFactor = computed(() => inventionTimeFactor(api.level.value(SCIENCE_SKILL.advancedIndustry), api.timeBonus.value));
const baseInput = computed(() => ({
  baseProbability: product.value?.probability ?? 0,
  baseRuns: product.value?.quantity ?? 1,
  skills: skills.value,
  eiv: t1Eiv.value,
  datacoreCost: datacoreCost.value,
  bpc: bpc.value,
  sdeSeconds: invention.value?.time ?? 0,
  timeFactor: timeFactor.value,
  ...api.costParams('invention'),
}));
const plan = computed(() =>
  blueprint.value && product.value
    ? computeInventionPlan({
        ...baseInput.value,
        decryptor: chosenDecryptor.value,
        decryptorPrice: chosenDecryptor.value ? (prices.value.get(chosenDecryptor.value.typeID) ?? 0) : 0,
      })
    : undefined,
);
const rows = computed(() =>
  blueprint.value && product.value
    ? compareDecryptors(baseInput.value, [
        { price: 0 },
        ...decryptors.value.map((decryptor) => ({ decryptor, price: prices.value.get(decryptor.typeID) ?? 0 })),
      ])
    : [],
);

const productValue = computed(() => (t2Product.value ? (prices.value.get(t2Product.value.typeID) ?? 0) * t2Product.value.quantity : 0));
const costShare = computed(() => (plan.value && productValue.value > 0 ? plan.value.expectedPerRun / productValue.value : undefined));
const percent = (value: number) => `${(value * 100).toFixed(1)}%`;
const signed = (value: number) => (value > 0 ? `+${value}` : String(value));

const toManufacturing = () => {
  if (!plan.value || !t2Product.value) return;
  void router.push(
    industryImportLocation({ typeID: t2Product.value.typeID, activity: 'manufacturing', me: plan.value.me, te: plan.value.te, runs: plan.value.runs, bpc: true }),
  );
};

// ---- 示意图舞台：左边是数据核心和解码器，右边是发明出的 T2 蓝图拷贝 ----
const i18n = useI18n();
const stageTile = (typeID: number, quantity: number): SchematicTile => ({ typeID, quantity, name: nameOf(typeID), unitPrice: prices.value.get(typeID) });
const stageRows = computed<SchematicRow[]>(() => [
  { key: 'datacores', icon: 'datacores', label: i18n.t('industry.tip.datacores'), tiles: materials.value.map((m) => stageTile(m.typeID, m.quantity)), flex: true },
  {
    key: 'optional',
    icon: 'optional',
    label: i18n.t('industry.tip.optional'),
    tiles: [chosenDecryptor.value ? stageTile(chosenDecryptor.value.typeID, 1) : { typeID: 0, quantity: 0, placeholder: true }],
    flex: true,
  },
]);
/** 发明产出的是 T2 蓝图副本：去制造它的产物，带副本的 ME / TE / 流程 */
const manufactureCarry = computed(() =>
  plan.value && t2Product.value ? { typeID: t2Product.value.typeID, me: plan.value.me, te: plan.value.te, runs: plan.value.runs, bpc: true } : undefined,
);
const stageTitle = computed(() => (input.blueprint ? nameOf(input.blueprint) : i18n.t('industry.pickProduct')));
const stageOutcomes = computed(() => products.value.map((entry) => ({ typeID: entry.typeID, name: nameOf(entry.typeID), probability: entry.probability })));
const stageOutcomeIndex = computed(() => (product.value ? products.value.findIndex((entry) => entry.typeID === product.value!.typeID) : undefined));
</script>

<template>
  <div class="bp-body activity-panel">
    <header class="activity-head">
      <h2>{{ $t('invention.title') }}</h2>
      <p class="panel-sub">{{ $t('invention.subtitle') }}</p>
    </header>
    <ActivityStage
      activity="invention"
      :api="api"
      :title="stageTitle"
      :blueprint-type-i-d="input.blueprint ?? undefined"
      :activities="blueprint?.activities"
      :rows="stageRows"
      :product="{ typeID: product?.typeID, name: product ? nameOf(product.typeID) : '', quantity: plan?.runs ?? 1 }"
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
      :manufacture="manufactureCarry"
      :can-start="Boolean(plan && t2Product)"
      @select-outcome="(index: number) => (input.outcome = products[index]?.typeID ?? null)"
      @start="toManufacturing"
    />
      <div class="bp-row">
        <label class="bp-field" style="min-width: 280px; flex: 1 1 320px">
          <span>{{ $t('invention.blueprint') }}</span>
          <BlueprintPicker activity="invention" relics="exclude" @select="select" />
        </label>
        <TypeLabel v-if="input.blueprint" :type-id="input.blueprint" :name="nameOf(input.blueprint)" :icon="false" />
      </div>

      <n-collapse>
        <n-collapse-item :title="$t('blueprint.owned.title')" name="owned">
          <OwnedBlueprints activity="invention" :name-of="nameOf" redirect="/industry?activity=invention" @pick="pickOwned" />
        </n-collapse-item>
        <n-collapse-item :title="$t('research.setupTitle')" name="setup">
          <BlueprintSetup :api="api" :skills="setupSkills" :name-of="nameOf" :index-activities="['invention', 'copying']" rigs />
        </n-collapse-item>
      </n-collapse>

      <MarketOptions v-model="basis" />

      <n-alert v-if="error === 'notInventable'" type="warning">{{ $t('invention.notInventable') }}</n-alert>
      <n-alert v-else-if="error" type="error" :title="$t('types.loadFailed')">{{ error }}</n-alert>
      <n-skeleton v-else-if="loading" text :repeat="3" />
      <p v-else-if="!blueprint || !plan || !product" class="bp-note">{{ $t('invention.empty') }}</p>

      <template v-else>
        <section class="bp-card">
          <h2>{{ $t('invention.setup') }}</h2>
          <div class="bp-row">
            <label v-if="products.length > 1" class="bp-field" style="min-width: 260px">
              <span>{{ $t('invention.outcome') }}</span>
              <n-select
                :value="product.typeID"
                :options="products.map((entry) => ({ value: entry.typeID, label: `${nameOf(entry.typeID)} · ${percent(entry.probability ?? 0)}` }))"
                size="small"
                @update:value="(v: number) => (input.outcome = v)"
              />
            </label>
            <div v-else class="bp-stat">
              <span>{{ $t('invention.outcome') }}</span>
              <strong><TypeLabel :type-id="product.typeID" :name="nameOf(product.typeID)" :icon="false" /></strong>
            </div>
            <label class="bp-field" style="min-width: 260px">
              <span>{{ $t('invention.decryptor') }}</span>
              <n-select
                :value="input.decryptor"
                clearable
                :placeholder="$t('invention.noDecryptor')"
                :options="decryptors.map((d) => ({ value: d.typeID, label: nameOf(d.typeID) }))"
                size="small"
                @update:value="(v: number | null) => (input.decryptor = v)"
              />
            </label>
          </div>
          <div class="bp-row">
            <label class="bp-field">
              <span>{{ $t('invention.bpcSource') }}</span>
              <n-radio-group v-model:value="input.bpcMode" size="small">
                <n-radio-button value="copy">{{ $t('invention.bpcCopy') }}</n-radio-button>
                <n-radio-button value="buy">{{ $t('invention.bpcBuy') }}</n-radio-button>
                <n-radio-button value="free">{{ $t('invention.bpcFree') }}</n-radio-button>
              </n-radio-group>
            </label>
            <label v-if="input.bpcMode === 'buy'" class="bp-field">
              <span>{{ $t('invention.bpcPrice') }}</span>
              <n-input-number v-model:value="input.bpcPrice" :min="0" :show-button="false" size="small" />
            </label>
          </div>
          <p class="bp-note">{{ $t('invention.skillsNote', { enc: skills.encryption, s1: skills.science1, s2: skills.science2 }) }}</p>
        </section>

        <section class="bp-card">
          <h2>{{ $t('invention.result') }}</h2>
          <div class="bp-stats">
            <div class="bp-stat">
              <span>{{ $t('invention.chance') }} <FormulaTag formula="invention.inventionProbability" /></span>
              <strong>{{ percent(plan.probability) }}</strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('invention.output') }} <FormulaTag formula="invention.outputBlueprint" /></span>
              <strong>{{ $t('invention.outputText', { me: plan.me, te: plan.te, runs: plan.runs }) }}</strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('invention.attempt') }}</span>
              <strong><PriceText :value="plan.attemptTotal" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('invention.perBpc') }}</span>
              <strong><PriceText :value="plan.expectedPerBpc" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('invention.perRun') }}</span>
              <strong><PriceText :value="plan.expectedPerRun" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('invention.time') }} <FormulaTag formula="invention.jobTime" /></span>
              <strong>{{ formatJobDuration(plan.attemptSeconds) }}</strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('invention.expectedTime') }}</span>
              <strong>{{ Number.isFinite(plan.expectedSeconds) ? formatJobDuration(Math.round(plan.expectedSeconds)) : '—' }}</strong>
            </div>
          </div>
          <div class="bp-table-wrap">
            <table class="bp-table">
              <tbody>
                <tr>
                  <td>{{ $t('invention.partJob') }} <FormulaTag formula="invention.jobCost" /></td>
                  <td class="num"><PriceText :value="plan.parts.job" /></td>
                </tr>
                <tr v-for="m in materials" :key="m.typeID">
                  <td><TypeLabel :type-id="m.typeID" :name="nameOf(m.typeID)" /> × {{ m.quantity }}</td>
                  <td class="num"><PriceText :value="m.quantity * (prices.get(m.typeID) ?? 0)" /></td>
                </tr>
                <tr v-if="chosenDecryptor">
                  <td><TypeLabel :type-id="chosenDecryptor.typeID" :name="nameOf(chosenDecryptor.typeID)" /></td>
                  <td class="num"><PriceText :value="plan.parts.decryptor" /></td>
                </tr>
                <tr>
                  <td>{{ $t('invention.partBpc') }}</td>
                  <td class="num"><PriceText :value="plan.parts.bpc" /></td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="missingPrices" class="bp-note bp-warn">{{ $t('invention.missingPrices') }}</p>
          <p v-if="t1Materials.length === 0 || (api.adjustedPrices.value.size > 0 && t1Eiv === 0)" class="bp-note bp-warn">{{ $t('invention.noEiv') }}</p>
          <p class="bp-note">{{ $t('invention.consumed') }}</p>

          <div v-if="t2Product" class="bp-stats">
            <div class="bp-stat">
              <span>{{ $t('invention.t2Product') }}</span>
              <strong><TypeLabel :type-id="t2Product.typeID" :name="nameOf(t2Product.typeID)" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('invention.productValue') }}</span>
              <strong><PriceText :value="productValue" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('invention.costShare') }}</span>
              <strong>{{ costShare === undefined ? '—' : percent(costShare) }}</strong>
            </div>
          </div>
          <div v-if="t2Product" class="bp-row">
            <n-button type="primary" size="small" @click="toManufacturing">{{ $t('invention.toManufacturing') }}</n-button>
          </div>
        </section>

        <section class="bp-card">
          <h2>{{ $t('invention.compare') }}</h2>
          <div class="bp-table-wrap">
            <table class="bp-table">
              <thead>
                <tr>
                  <th>{{ $t('invention.decryptor') }}</th>
                  <th class="num">{{ $t('invention.chance') }}</th>
                  <th class="num">{{ $t('invention.outputShort') }}</th>
                  <th class="num">{{ $t('invention.decryptorPrice') }}</th>
                  <th class="num">{{ $t('invention.perBpc') }}</th>
                  <th class="num">{{ $t('invention.perRun') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in rows"
                  :key="row.option.decryptor?.typeID ?? 0"
                  :class="{ 'bp-best': row.best }"
                  style="cursor: pointer"
                  @click="input.decryptor = row.option.decryptor?.typeID ?? null"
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
          </div>
          <p class="bp-note">{{ $t('invention.compareNote') }}</p>
        </section>
      </template>
      <p class="bp-sources">{{ $t('invention.sources') }}</p>
  </div>
</template>

<style scoped>
.bp-best td {
  background: color-mix(in srgb, var(--accent, #4a9) 10%, transparent);
}
</style>
