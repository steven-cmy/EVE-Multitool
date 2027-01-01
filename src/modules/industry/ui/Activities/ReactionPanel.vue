<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import BlueprintPicker from '@/modules/industry/ui/blueprint/BlueprintPicker.vue';
import FormulaTag from '@/modules/industry/ui/blueprint/FormulaTag.vue';
import PriceCell from '@/modules/industry/ui/price/PriceCell.vue';
import PriceSettingsCard from '@/modules/industry/ui/price/PriceSettingsCard.vue';
import { formatJobDuration } from '@/modules/industry/ui/format';
import PriceText from '@/shared/price/PriceText.vue';
import BusyArea from '@/shared/settled/BusyArea.vue';
import ReactionSetup from '@/modules/industry/ui/reaction/ReactionSetup.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { loadBlueprintMap } from '@/modules/industry/store/useBlueprintTable';
import { useIndustryPrices } from '@/modules/industry/store/useIndustryPrices';
import { priceOrNaN } from '@/modules/industry/domain/prices';
import { ensureReactionRigDefs } from '@/modules/industry/store/useReactionRigDefs';
import { useTradeFees } from '@/modules/industry/store/useTradeFees';
import { useReactionSetup } from '@/modules/industry/store/useReactionSetup';
import { useTypeNames } from '@/shared/type/useTypeNames';
import { parseReactionQuery } from '@/modules/industry/domain/jobs/reaction/entry';
import {
  REACTION_KINDS,
  REACTION_SKILL,
  maxRunsPerJob,
  planReactionChain,
  reactionProfit,
  reactionSlots,
  splitRuns,
  type ReactionKind,
} from '@/modules/industry/domain/jobs/reaction/reaction';
import { recipesByProduct } from '@/modules/industry/domain/jobs/reaction/recipes';
import type { SdeBlueprint } from '@/core/sde/types';
import ActivityStage from '@/modules/industry/ui/ActivityStage.vue';
import type { SchematicRow } from '@/modules/industry/ui/IndustrySchematic.vue';
import { useI18n } from 'vue-i18n';
import { choiceLocation, parseChoiceRequest } from '@/modules/industry/domain/plan/choice';
import PlanChoiceBar from './PlanChoiceBar.vue';
import '@/modules/industry/ui/blueprint/blueprint.css';

const route = useRoute();
const router = useRouter();
const { nameOf, rowOf } = useTypeNames();
const api = useReactionSetup();

const STORAGE_KEY = 'reaction-input-v1';
interface Input {
  blueprint: number | null;
  runs: number;
  /** 展开中间产物（反应链） */
  chain: boolean;
  /** 配方的反应类型按蓝图组推断不出来时手选 */
  kind: ReactionKind | null;
}
const readInput = (): Input => {
  let raw: Record<string, unknown> = {};
  try {
    raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') ?? {};
  } catch {
    // 忽略损坏的存储
  }
  const runs = Math.floor(Number(raw.runs));
  return {
    blueprint: Number.isInteger(Number(raw.blueprint)) && Number(raw.blueprint) > 0 ? Number(raw.blueprint) : null,
    runs: Number.isFinite(runs) && runs >= 1 ? Math.min(runs, 1_000_000) : 1,
    chain: raw.chain === true,
    kind: REACTION_KINDS.includes(raw.kind as ReactionKind) ? (raw.kind as ReactionKind) : null,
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

const table = ref<Map<number, SdeBlueprint>>(new Map());
const tableError = ref<string>();
onMounted(async () => {
  try {
    await ensureReactionRigDefs();
    table.value = await loadBlueprintMap();
  } catch (e) {
    tableError.value = (e as Error).message;
  }
});

/** 从生产计划打开时，是给哪个组件算的 */
const request = computed(() => parseChoiceRequest(route.query));
const applyQuery = () => {
  const query = parseReactionQuery(route.query);
  if (query.blueprintTypeID && query.blueprintTypeID !== input.blueprint) {
    input.blueprint = query.blueprintTypeID;
    input.kind = null;
  }
  if (query.runs) input.runs = query.runs;
};
onMounted(applyQuery);
watch(() => route.query, applyQuery);

const select = (id: number | null) => {
  input.blueprint = id;
  input.kind = null;
};

// 所有反应配方（产物 → 配方）；类型按蓝图组映射，没有映射的（Molecular-Forged）用手选的类型
const groupOf = (id: number) => rowOf(id)?.[3];
const baseRecipes = computed(() => recipesByProduct(table.value.values(), groupOf));
const recipes = computed(() => {
  if (!input.kind) return baseRecipes.value;
  const map = new Map(baseRecipes.value);
  for (const [key, recipe] of map) if (!recipe.kind) map.set(key, { ...recipe, kind: input.kind! });
  return map;
});
const root = computed(() => [...recipes.value.values()].find((recipe) => recipe.blueprintTypeID === input.blueprint));
const notReaction = computed(() => !!input.blueprint && table.value.size > 0 && !root.value);
const kindUnknown = computed(() => !!root.value && !root.value.kind);

const chain = computed(() =>
  root.value
    ? planReactionChain(root.value.productTypeID, input.runs, recipes.value, api.params.value, { maxDepth: input.chain ? undefined : 0 })
    : undefined,
);
const first = computed(() => chain.value?.stages[0]);

const slots = computed(() => reactionSlots(api.level.value(REACTION_SKILL.massReactions), api.level.value(REACTION_SKILL.advancedMassReactions)));

const priceIds = computed(() => {
  const ids = new Set<number>();
  for (const id of chain.value?.raw.keys() ?? []) ids.add(id);
  if (root.value) ids.add(root.value.productTypeID);
  return [...ids];
});
const priced = useIndustryPrices(priceIds);
const prices = priced.prices.materials;

const rawRows = computed(() =>
  [...(chain.value?.raw.entries() ?? [])].map(([typeID, quantity]) => {
    const unit = priceOrNaN(prices.value, typeID);
    return { typeID, quantity, unit, cost: quantity * unit };
  }),
);
const materialCost = computed(() => rawRows.value.reduce((sum, row) => sum + row.cost, 0));
const fees = useTradeFees((skillID) => api.level.value(skillID));
const productPrice = computed(() => (root.value ? priceOrNaN(priced.prices.products.value, root.value.productTypeID) : 0));
const revenue = computed(() => (first.value ? first.value.result.outputQuantity * productPrice.value : 0));
/** 材料加任务费；没有售价时只看它 */
const totalCost = computed(() => materialCost.value + (chain.value?.fee ?? 0));
const wallSeconds = computed(() => chain.value?.criticalSeconds ?? 0);
const profit = computed(() => {
  if (!chain.value) return undefined;
  const common = {
    revenue: revenue.value,
    materialCost: materialCost.value,
    jobFee: chain.value.fee,
    salesTaxPercent: fees.salesTaxPercent.value,
    brokerPercent: fees.brokerPercent.value,
  };
  return {
    ...reactionProfit({ ...common, seconds: wallSeconds.value }),
    perSlotHour: reactionProfit({ ...common, seconds: chain.value.slotSeconds }).perHour,
  };
});

/** 每级的任务拆分：单任务不超过蓝图上限与 30 天 */
const stageRows = computed(() =>
  (chain.value?.stages ?? []).map((stage) => {
    const perRun = stage.runs > 0 ? stage.result.timeSeconds / stage.runs : 0;
    const max = maxRunsPerJob(perRun, stage.recipe.maxProductionLimit);
    return { stage, maxRuns: max, jobs: splitRuns(stage.runs, max).length };
  }),
);
const totalJobs = computed(() => stageRows.value.reduce((sum, row) => sum + row.jobs, 0));

// 购物清单：游戏里的多重购买格式（名称 + 空格 + 数量，一行一种）
const copied = ref(false);
const shoppingText = computed(() => rawRows.value.map((row) => `${nameOf(row.typeID)} ${row.quantity}`).join('\n'));
const copyList = async () => {
  try {
    await navigator.clipboard.writeText(shoppingText.value);
    copied.value = true;
    setTimeout(() => (copied.value = false), 1500);
  } catch (error) {
    console.warn('[reaction] clipboard write failed:', error);
  }
};
const percent = (value: number) => (Number.isFinite(value) ? `${(value * 100).toFixed(2)}%` : '—');
const factorText = (factor: number) => `${(factor * 100).toFixed(2)}%`;
const kindOptions = REACTION_KINDS.map((kind) => kind);

// ---- 示意图舞台：左边是整条反应链要买的原料，右边是产物 ----
const i18n = useI18n();
const schematicRows = computed<SchematicRow[]>(() => [
  {
    key: 'items',
    icon: 'planetary',
    label: i18n.t('industry.tip.items'),
    tiles: rawRows.value.map((row) => ({ typeID: row.typeID, quantity: row.quantity, name: nameOf(row.typeID), unitPrice: prices.value.get(row.typeID) })),
    flex: true,
  },
]);
/** 整条反应链每一级要求的技能（同一技能由开工条件取最高） */
const stageSkills = computed(() =>
  root.value
    ? (chain.value?.stages ?? []).flatMap((stage) => table.value.get(stage.recipe.blueprintTypeID)?.activities.reaction?.skills ?? [])
    : undefined,
);
const stageTitle = computed(() => (input.blueprint ? nameOf(input.blueprint) : i18n.t('industry.pickProduct')));
/** 带进计划的选择：展开了中间产物的，每一级都改成自己做 */
const choice = computed(() =>
  root.value && chain.value && first.value
    ? {
        typeID: root.value.productTypeID,
        quantity: first.value.result.outputQuantity,
        build: chain.value.stages.map((stage) => stage.recipe.productTypeID),
      }
    : undefined,
);
const matches = computed(() => !!request.value && request.value.typeID === root.value?.productTypeID);
/** 「开始」：从计划来的带回那份计划，否则把产物按数量加进生产计划 */
const toPlan = () => {
  if (!choice.value) return;
  void router.push(choiceLocation(matches.value ? { ...choice.value, quantity: undefined, plan: request.value!.plan } : choice.value));
};
const stageRuns = computed(() => first.value?.runs ?? input.runs);
const stageMaxRuns = computed(() => stageRows.value[0]?.maxRuns ?? input.runs);
</script>

<template>
  <div class="bp-body activity-panel busy-values" :class="{ 'is-busy': priced.loading.value }">
    <header class="activity-head">
      <h2>{{ $t('reaction.title') }}<HelpHint :label="$t('help.about')">{{ $t('reaction.subtitle') }}</HelpHint></h2>
    </header>
    <PlanChoiceBar :request="request" :matches="matches" :name="root ? nameOf(root.productTypeID) : ''" :choice="choice" />
    <ActivityStage
      activity="reaction"
      :api="api"
      :title="stageTitle"
      :blueprint-type-i-d="input.blueprint ?? undefined"
      :activities="input.blueprint ? table.get(input.blueprint)?.activities : undefined"
      :rows="schematicRows"
      :product="{ typeID: root?.productTypeID, name: root ? nameOf(root.productTypeID) : '', quantity: first?.result.outputQuantity ?? 1, unitPrice: productPrice > 0 ? productPrice : undefined }"
      :outcomes="root ? [{ typeID: root.productTypeID, name: nameOf(root.productTypeID), isItem: true }] : []"
      :outcome-index="root ? 0 : undefined"
      :outcome-stats="false"
      :runs="stageRuns"
      :max-runs="stageMaxRuns"
      :duration-text="chain ? formatJobDuration(wallSeconds) : '—'"
      :cost="chain?.fee"
      :jobs-used="totalJobs"
      :jobs-max="slots"
      :can-start="Boolean(root && first)"
      :required-skills="stageSkills"
      :blocked="api.blocked.value ? $t('reaction.blocked') : undefined"
      hide-bonus
      @start="toPlan"
      @update:runs="(value: number) => (input.runs = value)"
    />
      <div class="bp-row">
        <label class="bp-field" style="min-width: 280px; flex: 1 1 320px">
          <span>{{ $t('reaction.formula') }}</span>
          <BlueprintPicker activity="reaction" @select="select" />
        </label>
        <TypeLabel v-if="input.blueprint" :type-id="input.blueprint" :name="nameOf(input.blueprint)" :icon="false" />
      </div>

      <n-collapse>
        <n-collapse-item :title="$t('research.setupTitle')" name="setup">
          <ReactionSetup :api="api" :name-of="nameOf" />
        </n-collapse-item>
      </n-collapse>

      <PriceSettingsCard :prices="priced" :materials="rawRows.map((row) => row.typeID)" :products="root ? [root.productTypeID] : []" :name-of="nameOf" :fees="fees" :list="false" />

      <n-alert v-if="tableError" type="error" :title="$t('types.loadFailed')">{{ tableError }}</n-alert>
      <n-alert v-else-if="notReaction" type="warning">{{ $t('reaction.notReaction') }}</n-alert>
      <p v-else-if="!root || !chain || !first" class="bp-note">{{ $t('reaction.empty') }}</p>

      <template v-else>
        <n-alert v-if="api.blocked.value" type="warning">{{ $t('reaction.blocked') }}</n-alert>
        <p v-if="api.adjustedPrices.value.size > 0 && first.result.eiv === 0" class="bp-note bp-warn">{{ $t('research.noEiv') }}</p>

        <section class="bp-card">
          <h2>{{ $t('reaction.job') }}</h2>
          <div class="bp-row">
            <label class="bp-field">
              <span>{{ $t('reaction.runs') }}</span>
              <n-input-number v-model:value="input.runs" :min="1" :precision="0" size="small" />
            </label>
            <label class="bp-field">
              <span>{{ $t('reaction.chainSwitch') }}</span>
              <n-switch v-model:value="input.chain" />
            </label>
            <label v-if="kindUnknown || input.kind" class="bp-field">
              <span>{{ $t('reaction.kindPick') }}</span>
              <n-select
                :value="input.kind"
                :options="kindOptions.map((kind) => ({ value: kind, label: $t(`reaction.kind.${kind}`) }))"
                clearable
                size="small"
                style="min-width: 180px"
                @update:value="(value: ReactionKind | null) => (input.kind = value)"
              />
            </label>
          </div>
          <p v-if="kindUnknown" class="bp-note bp-warn">{{ $t('reaction.kindUnknown') }}</p>
          <div class="bp-stats">
            <div class="bp-stat">
              <span>{{ $t('copying.product') }}</span>
              <strong><TypeLabel :type-id="root.productTypeID" :name="nameOf(root.productTypeID)" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('reaction.kindLabel') }}</span>
              <strong>{{ root.kind ? $t(`reaction.kind.${root.kind}`) : $t('reaction.kind.unknown') }} <FormulaTag formula="reaction.rigKind" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('reaction.output') }}</span>
              <strong>{{ first.result.outputQuantity.toLocaleString() }}</strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('reaction.time') }} <FormulaTag formula="reaction.jobTimeSeconds" /></span>
              <strong>{{ formatJobDuration(first.result.timeSeconds) }}</strong>
            </div>
            <div v-if="stageRows.length > 1" class="bp-stat">
              <span>{{ $t('reaction.chainTime') }}</span>
              <strong>{{ formatJobDuration(wallSeconds) }}</strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('research.eiv') }}</span>
              <strong><PriceText :value="chain.eiv" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('research.totalFee') }} <FormulaTag formula="reaction.jobCost" /></span>
              <strong><PriceText :value="chain.fee" /></strong>
            </div>
          </div>
          <p class="bp-note">
            {{ $t('reaction.factors', { material: factorText(first.result.factors.material), time: factorText(first.result.factors.time) }) }}
          </p>
          <div class="bp-table-wrap">
            <table class="bp-table">
              <tbody>
                <tr>
                  <td>{{ $t('copying.partIndex') }}</td>
                  <td class="num"><PriceText :value="first.result.costBreakdown.costIndexPart" /></td>
                </tr>
                <tr>
                  <td>{{ $t('copying.partTax') }}</td>
                  <td class="num"><PriceText :value="first.result.costBreakdown.facilityTax" /></td>
                </tr>
                <tr>
                  <td>SCC</td>
                  <td class="num"><PriceText :value="first.result.costBreakdown.sccSurcharge" /></td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="bp-card">
          <h2>{{ $t('reaction.materials') }} <FormulaTag formula="reaction.materialQuantity" /></h2>
          <BusyArea :busy="priced.loading.value"><div class="bp-table-wrap">
            <table class="bp-table">
              <thead>
                <tr>
                  <th>{{ $t('reaction.item') }}</th>
                  <th class="num">{{ $t('reaction.quantity') }}</th>
                  <th class="num">{{ $t('reaction.unitPrice') }}</th>
                  <th class="num">{{ $t('reaction.cost') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in rawRows" :key="row.typeID">
                  <td><TypeLabel :type-id="row.typeID" :name="nameOf(row.typeID)" /></td>
                  <td class="num">{{ row.quantity.toLocaleString() }}</td>
                  <td class="num"><PriceCell :type-id="row.typeID" :name="nameOf(row.typeID)" :item="priced.items.materials.value.get(row.typeID)" :loading="priced.loading.value" /></td>
                  <td class="num"><PriceText v-if="row.unit > 0" :value="row.cost" /><span v-else>—</span></td>
                </tr>
              </tbody>
              <tfoot>
                <tr>
                  <th colspan="3">{{ $t('reaction.materialCost') }}</th>
                  <td class="num"><PriceText :value="materialCost" /></td>
                </tr>
              </tfoot>
            </table>
          </div></BusyArea>
          <div class="bp-row">
            <n-button size="small" @click="copyList">{{ copied ? $t('reaction.copied') : $t('reaction.copyList') }}</n-button>
          </div>
        </section>

        <section class="bp-card">
          <h2>{{ $t('reaction.stages') }}<HelpHint :label="$t('help.about')">{{ $t('reaction.slotHint') }}</HelpHint></h2>
          <div class="bp-table-wrap">
            <table class="bp-table">
              <thead>
                <tr>
                  <th>{{ $t('copying.product') }}</th>
                  <th class="num">{{ $t('reaction.runs') }}</th>
                  <th class="num">{{ $t('reaction.output') }}</th>
                  <th class="num">{{ $t('reaction.surplus') }}</th>
                  <th class="num">{{ $t('reaction.time') }}</th>
                  <th class="num">{{ $t('research.totalFee') }}</th>
                  <th class="num">{{ $t('reaction.jobs') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in stageRows" :key="row.stage.recipe.productTypeID">
                  <td><TypeLabel :type-id="row.stage.recipe.productTypeID" :name="nameOf(row.stage.recipe.productTypeID)" /></td>
                  <td class="num">{{ row.stage.runs.toLocaleString() }}</td>
                  <td class="num">{{ row.stage.result.outputQuantity.toLocaleString() }}</td>
                  <td class="num">{{ row.stage.surplus.toLocaleString() }}</td>
                  <td class="num">{{ formatJobDuration(row.stage.result.timeSeconds) }}</td>
                  <td class="num"><PriceText :value="row.stage.result.jobCost" /></td>
                  <td class="num">{{ row.jobs }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="bp-note">{{ $t('reaction.splitHint', { max: stageRows[0]?.maxRuns.toLocaleString() ?? '—', jobs: totalJobs, slots }) }}</p>
          <p v-if="totalJobs > slots" class="bp-note bp-warn">{{ $t('reaction.slotsShort', { jobs: totalJobs, slots }) }}</p>
        </section>

        <section class="bp-card">
          <h2>{{ $t('reaction.profit.title') }}<HelpHint :label="$t('help.calc')">{{ $t('reaction.profit.note', { tax: fees.salesTaxPercent.value, broker: fees.brokerPercent.value }) }}</HelpHint></h2>
          <div class="bp-stats">
            <div class="bp-stat">
              <span>{{ $t('plan.opt.cost') }}</span>
              <strong class="busy-num"><PriceText :value="totalCost" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('plan.noSell.unit') }}</span>
              <strong class="busy-num"><PriceText :value="totalCost / (first?.result.outputQuantity ?? 0)" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('reaction.profit.productPrice') }}</span>
              <strong><PriceCell :type-id="root.productTypeID" :name="nameOf(root.productTypeID)" :item="priced.items.products.value.get(root.productTypeID)" :loading="priced.loading.value" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('copying.amortize.revenue') }}</span>
              <strong class="busy-num"><PriceText :value="revenue" /></strong>
            </div>
            <div v-if="profit" class="bp-stat">
              <span>{{ $t('copying.amortize.net') }}</span>
              <strong class="busy-num"><PriceText :value="profit.net" /></strong>
            </div>
            <div v-if="profit" class="bp-stat">
              <span>{{ $t('reaction.profit.margin') }}</span>
              <strong class="busy-num"><span>{{ percent(profit.margin) }}</span></strong>
            </div>
            <div v-if="profit" class="bp-stat">
              <span>{{ $t('reaction.profit.perHour') }}</span>
              <strong class="busy-num"><PriceText :value="profit.perHour" /></strong>
            </div>
            <div v-if="profit" class="bp-stat">
              <span>{{ $t('reaction.profit.perSlotHour') }}</span>
              <strong class="busy-num"><PriceText :value="profit.perSlotHour" /></strong>
            </div>
          </div>
          <p v-if="!priced.loading.value && Number.isNaN(productPrice)" class="bp-note">{{ $t('plan.noSell.need') }}</p>
        </section>
      </template>
      <p class="bp-sources">{{ $t('help.sources') }}<HelpHint :label="$t('help.sources')">{{ $t('reaction.sources') }}</HelpHint></p>
  </div>
</template>
