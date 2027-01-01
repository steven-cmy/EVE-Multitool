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
import PriceSettingsCard from '@/modules/industry/ui/price/PriceSettingsCard.vue';
import { formatJobDuration } from '@/modules/industry/ui/format';
import PriceText from '@/shared/price/PriceText.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { useBlueprintSetup } from '@/modules/industry/store/useBlueprintSetup';
import { useIndustryPrices } from '@/modules/industry/store/useIndustryPrices';
import { useTypeNames } from '@/shared/type/useTypeNames';
import { SCIENCE_SKILL, laboratorySlots } from '@/modules/industry/domain/blueprints/science';
import { estimatedItemValue } from '@/modules/industry/domain/manufacturing';
import { parseResearchQuery } from '@/modules/industry/domain/jobs/research/entry';
import {
  computeResearch,
  efficiencyOfLevel,
  levelOfEfficiency,
  researchPayback,
  researchTimeFactor,
  teSavedSeconds,
  type ResearchKind,
} from '@/modules/industry/domain/jobs/research/research';
import ActivityStage from '@/modules/industry/ui/ActivityStage.vue';
import type { SchematicRow } from '@/modules/industry/ui/IndustrySchematic.vue';
import { useI18n } from 'vue-i18n';
import { choiceLocation, parseChoiceRequest } from '@/modules/industry/domain/plan/choice';
import { planLocation } from '@/modules/industry/domain/plan/entry';
import PlanChoiceBar from './PlanChoiceBar.vue';
import '@/modules/industry/ui/blueprint/blueprint.css';

const route = useRoute();
const router = useRouter();
const { nameOf } = useTypeNames();
const api = useBlueprintSetup();

const STORAGE_KEY = 'research-input-v1';
interface Input {
  blueprint: number | null;
  meFrom: number;
  meTo: number;
  teFrom: number;
  teTo: number;
  /** 回本分析：每批流程数 */
  runs: number;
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
    meFrom: clamp(raw.meFrom, 0, 10, 0),
    meTo: clamp(raw.meTo, 0, 10, 10),
    teFrom: clamp(raw.teFrom, 0, 20, 0),
    teTo: clamp(raw.teTo, 0, 20, 20),
    runs: clamp(raw.runs, 1, 1_000_000, 10),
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
    if (!record || (!record.activities.research_material && !record.activities.research_time)) {
      error.value = 'notResearchable';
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
  input.meFrom = 0;
  input.teFrom = 0;
  input.meTo = 10;
  input.teTo = 20;
};
const pickOwned = (row: EsiBlueprintRow) => {
  input.blueprint = row.type_id;
  input.meFrom = clamp(row.material_efficiency, 0, 10, 0);
  input.teFrom = clamp(row.time_efficiency, 0, 20, 0);
  input.meTo = Math.max(input.meFrom, 10);
  input.teTo = Math.max(input.teFrom, 20);
};

// 链接参数：?blueprint=<蓝图 id>（物品详情页的入口用）
// 从制造 / 复制切过来时还带着当前 ME / TE：作为研究的起点（只在这组参数变化时套用，不覆盖之后的手动修改）
let appliedKey = '';
/** 从生产计划打开时，是给哪个组件算的 */
const request = computed(() => parseChoiceRequest(route.query));
const applyQuery = () => {
  const query = parseResearchQuery(route.query);
  if (query.blueprintTypeID && query.blueprintTypeID !== input.blueprint) select(query.blueprintTypeID);
  const key = `${query.blueprintTypeID}:${query.me}:${query.te}`;
  if (key === appliedKey) return;
  appliedKey = key;
  if (query.runs) input.runs = query.runs;
  if (query.me !== undefined) {
    input.meFrom = query.me;
    input.meTo = Math.max(query.me, 10);
  }
  if (query.te !== undefined) {
    input.teFrom = Math.floor(query.te / 2) * 2;
    input.teTo = Math.max(input.teFrom, 20);
  }
};
onMounted(applyQuery);
watch(() => route.query, applyQuery);

const manufacturing = computed(() => blueprint.value?.activities.manufacturing);
const materials = computed(() => manufacturing.value?.materials ?? []);
const productId = computed(() => manufacturing.value?.products?.[0]?.typeID);
const eiv = computed(() => estimatedItemValue(materials.value, 1, api.adjustedPrices.value));

const kinds: ResearchKind[] = ['material', 'time'];
const sdeSeconds = (kind: ResearchKind) =>
  (kind === 'material' ? blueprint.value?.activities.research_material : blueprint.value?.activities.research_time)?.time ?? 0;
const range = (kind: ResearchKind) =>
  kind === 'material'
    ? { from: levelOfEfficiency('material', input.meFrom), to: levelOfEfficiency('material', input.meTo) }
    : { from: levelOfEfficiency('time', input.teFrom), to: levelOfEfficiency('time', input.teTo) };

const factorOf = (kind: ResearchKind) =>
  researchTimeFactor({
    kind,
    researchSkill: api.level.value(kind === 'material' ? SCIENCE_SKILL.metallurgy : SCIENCE_SKILL.research),
    advancedIndustry: api.level.value(SCIENCE_SKILL.advancedIndustry),
    structureTime: api.timeBonusOf(kind === 'material' ? 'researching_material_efficiency' : 'researching_time_efficiency'),
    rigTimePercent: 0,
    security: api.security.value,
  });

const results = computed(() =>
  Object.fromEntries(
    kinds.map((kind) => {
      const { from, to } = range(kind);
      return [
        kind,
        computeResearch(kind, {
          sdeSeconds: sdeSeconds(kind),
          from,
          to,
          timeFactor: factorOf(kind),
          eiv: eiv.value,
          cost: api.costParams(kind === 'material' ? 'researching_material_efficiency' : 'researching_time_efficiency'),
        }),
      ];
    }),
  ) as Record<ResearchKind, ReturnType<typeof computeResearch>>,
);
const has = (kind: ResearchKind) => sdeSeconds(kind) > 0;

const slots = computed(() =>
  laboratorySlots(api.level.value(SCIENCE_SKILL.laboratoryOperation), api.level.value(SCIENCE_SKILL.advancedLaboratoryOperation)),
);
/** ME 与 TE 同时开两个任务时的总用时 */
const parallelSeconds = computed(() =>
  Math.max(...kinds.filter(has).map((kind) => results.value[kind].totalSeconds), 0),
);
const totalFee = computed(() => kinds.filter(has).reduce((sum, kind) => sum + results.value[kind].totalFee, 0));

const priceIds = computed(() => materials.value.map((m) => m.typeID));
const priced = useIndustryPrices(priceIds);
const prices = priced.prices.materials;
const payback = computed(() =>
  has('material') && materials.value.length
    ? researchPayback({
        materials: materials.value,
        runs: input.runs,
        meFrom: input.meFrom,
        meTo: input.meTo,
        prices: prices.value,
        researchCost: results.value.material.totalFee,
        materialBonus: 1,
      })
    : undefined,
);
const teSaved = computed(() => teSavedSeconds(manufacturing.value?.time ?? 0, input.runs, input.teFrom, input.teTo));

const num = (value: number, digits = 0) => (Number.isFinite(value) ? value.toLocaleString(undefined, { maximumFractionDigits: digits }) : '∞');
const skillIds = [
  SCIENCE_SKILL.metallurgy,
  SCIENCE_SKILL.research,
  SCIENCE_SKILL.advancedIndustry,
  SCIENCE_SKILL.laboratoryOperation,
  SCIENCE_SKILL.advancedLaboratoryOperation,
];

// ---- 示意图舞台：研究没有材料，产出是目标 ME / TE 的蓝图 ----
const i18n = useI18n();
/** 带回计划的选择：这张蓝图改按研究后的等级算 */
const choice = computed(() => (productId.value ? { typeID: productId.value, levels: { me: input.meTo, te: input.teTo } } : undefined));
const matches = computed(() => !!request.value && request.value.typeID === productId.value);
/** 「加入计划」：从计划来的带回那份计划，否则按研究后的等级把产物加成新目标 */
const toPlan = () => {
  if (!choice.value) return;
  const output = manufacturing.value?.products?.[0]?.quantity ?? 1;
  void router.push(
    matches.value ? choiceLocation({ ...choice.value, plan: request.value!.plan }) : planLocation(choice.value.typeID, input.runs * output, choice.value.levels),
  );
};
/** 当前这一类研究要求的技能 */
const stageSkills = computed(() =>
  blueprint.value
    ? ((stageKind.value === 'te' ? blueprint.value.activities.research_time : blueprint.value.activities.research_material)?.skills ?? [])
    : undefined,
);
const stageKind = computed<'me' | 'te'>(() => (parseResearchQuery(route.query).kind === 'time' ? 'te' : 'me'));
const stageResearchKind = computed<ResearchKind>(() => (stageKind.value === 'te' ? 'time' : 'material'));

// 输入是这张蓝图（研究不耗材料，只花任务费和时间），输出是目标 ME / TE 的同一张蓝图
const stageRows = computed<SchematicRow[]>(() => [
  {
    key: 'blueprint',
    icon: 'blueprint',
    label: i18n.t('industry.tip.blueprint'),
    tiles: input.blueprint ? [{ typeID: input.blueprint, quantity: 1, name: nameOf(input.blueprint), blueprint: 'bp' }] : [],
    flex: true,
  },
]);
/** 任务环显示当前这一类研究要做的级数（目标 − 起点）；改环里的数 = 改目标 */
const stageLevels = computed(() => results.value[stageResearchKind.value].rows.length);
const setLevels = (value: number) => {
  const kind = stageResearchKind.value;
  const from = levelOfEfficiency(kind, kind === 'material' ? input.meFrom : input.teFrom);
  const target = efficiencyOfLevel(kind, from + value);
  if (kind === 'material') input.meTo = Math.max(input.meFrom, target);
  else input.teTo = Math.max(input.teFrom, target);
};
const setTargetMe = (value: number) => {
  input.meTo = Math.max(input.meFrom, Math.min(10, value));
};
// TE 只有偶数等级：从环里按 ±1 步进时按方向取到相邻的偶数
const setTargetTe = (value: number) => {
  const snapped = value > input.teTo ? Math.ceil(value / 2) * 2 : Math.floor(value / 2) * 2;
  input.teTo = Math.max(input.teFrom, Math.min(20, snapped));
};
const stageJobs = computed(() => kinds.filter(has).reduce((sum, kind) => sum + results.value[kind].rows.length, 0));
const stageExtra = computed(() =>
  blueprint.value
    ? kinds.filter(has).map((kind) => ({
        label: kind === 'material' ? 'ME' : 'TE',
        value: `${kind === 'material' ? input.meFrom : input.teFrom} → ${kind === 'material' ? input.meTo : input.teTo} · ${formatJobDuration(results.value[kind].totalSeconds)}`,
      }))
    : [],
);
const stageTitle = computed(() => (input.blueprint ? nameOf(input.blueprint) : i18n.t('industry.pickProduct')));
</script>

<template>
  <div class="bp-body activity-panel busy-values" :class="{ 'is-busy': priced.loading.value }">
    <header class="activity-head">
      <h2>{{ $t('research.title') }}<HelpHint :label="$t('help.about')">{{ $t('research.subtitle') }}</HelpHint></h2>
    </header>
    <PlanChoiceBar v-if="matches" :request="request" matches :name="productId ? nameOf(productId) : ''" :choice="choice" />
    <ActivityStage
      :activity="stageKind"
      :api="api"
      :title="stageTitle"
      :blueprint-type-i-d="input.blueprint ?? undefined"
      :activities="blueprint?.activities"
      :rows="stageRows"
      :product="{ typeID: input.blueprint ?? undefined, name: input.blueprint ? nameOf(input.blueprint) : '', quantity: 1 }"
      :outcomes="input.blueprint ? [{ typeID: input.blueprint, name: nameOf(input.blueprint) }] : []"
      :outcome-index="input.blueprint ? 0 : undefined"
      :outcome-me="input.meTo"
      :outcome-te="input.teTo"
      :carry-me="input.meTo"
      :carry-te="input.teTo"
      :manufacture="productId ? { typeID: productId, me: input.meTo, te: input.teTo } : undefined"
      :can-start="Boolean(blueprint && productId)"
      :required-skills="stageSkills"
      :runs="stageLevels"
      :max-runs="10"
      :max-runs-label="i18n.t('industry.research.maxLevel')"
      :runs-label="i18n.t('industry.research.levels')"
      :me="input.meTo"
      :te="input.teTo"
      :outcome-from-me="input.meFrom"
      :outcome-from-te="input.teFrom"
      :outcome-runs="stageJobs"
      :outcome-runs-label="i18n.t('industry.research.jobsShort')"
      :outcome-extra="stageExtra"
      :duration-text="blueprint ? formatJobDuration(parallelSeconds) : '—'"
      :cost="blueprint ? totalFee : undefined"
      :jobs-used="blueprint ? kinds.filter(has).length : 0"
      :jobs-max="slots"
      @update:runs="setLevels"
      @update:me="setTargetMe"
      @update:te="setTargetTe"
      @start="toPlan"
    />
      <div class="bp-row">
        <label class="bp-field" style="min-width: 280px; flex: 1 1 320px">
          <span>{{ $t('research.blueprint') }}</span>
          <BlueprintPicker activity="research_material" @select="select" />
        </label>
        <TypeLabel v-if="input.blueprint" :type-id="input.blueprint" :name="nameOf(input.blueprint)" :icon="false" />
      </div>

      <n-collapse>
        <n-collapse-item :title="$t('blueprint.owned.title')" name="owned">
          <OwnedBlueprints activity="research_material" :name-of="nameOf" redirect="/industry?activity=research" @pick="pickOwned" />
        </n-collapse-item>
        <n-collapse-item :title="$t('research.setupTitle')" name="setup">
          <BlueprintSetup
            :api="api"
            :skills="skillIds"
            :name-of="nameOf"
            :index-activities="['researching_material_efficiency', 'researching_time_efficiency']"
            rigs
          />
        </n-collapse-item>
      </n-collapse>

      <PriceSettingsCard :prices="priced" :materials="priceIds" :name-of="nameOf" />

      <n-alert v-if="error === 'notResearchable'" type="warning">{{ $t('research.notResearchable') }}</n-alert>
      <n-alert v-else-if="error" type="error" :title="$t('types.loadFailed')">{{ error }}</n-alert>
      <n-skeleton v-else-if="loading" text :repeat="3" />
      <p v-else-if="!blueprint" class="bp-note">{{ $t('research.empty') }}</p>

      <template v-else>
        <p v-if="materials.length === 0 || (api.adjustedPrices.value.size > 0 && eiv === 0)" class="bp-note bp-warn">{{ $t('research.noEiv') }}</p>
        <div class="bp-stats">
          <div class="bp-stat">
            <span>{{ $t('research.product') }}</span>
            <strong v-if="productId"><TypeLabel :type-id="productId" :name="nameOf(productId)" /></strong>
            <strong v-else>—</strong>
          </div>
          <div class="bp-stat">
            <span>{{ $t('research.eiv') }}</span>
            <strong><PriceText :value="eiv" /></strong>
          </div>
          <div class="bp-stat">
            <span>{{ $t('research.slots') }}</span>
            <strong>{{ slots }}</strong>
          </div>
          <div class="bp-stat">
            <span>{{ $t('research.bothTime') }}</span>
            <strong>{{ formatJobDuration(parallelSeconds) }}</strong>
          </div>
          <div class="bp-stat">
            <span>{{ $t('research.bothFee') }} <FormulaTag formula="research.jobCost" /></span>
            <strong><PriceText :value="totalFee" /></strong>
          </div>
        </div>

        <div class="bp-cards">
          <section v-for="kind in kinds" :key="kind" class="bp-card">
            <h2>
              {{ $t(`research.kind.${kind}`) }}
              <FormulaTag formula="research.levelSeconds" />
            </h2>
            <p v-if="!has(kind)" class="bp-note">{{ $t('research.noActivity') }}</p>
            <template v-else>
              <div class="bp-row">
                <label class="bp-field">
                  <span>{{ kind === 'material' ? $t('research.currentME') : $t('research.currentTE') }}</span>
                  <n-input-number
                    v-if="kind === 'material'"
                    v-model:value="input.meFrom"
                    :min="0"
                    :max="10"
                    :precision="0"
                    size="small"
                  />
                  <n-input-number v-else v-model:value="input.teFrom" :min="0" :max="20" :step="2" :precision="0" size="small" />
                </label>
                <label class="bp-field">
                  <span>{{ kind === 'material' ? $t('research.targetME') : $t('research.targetTE') }}</span>
                  <n-input-number
                    v-if="kind === 'material'"
                    v-model:value="input.meTo"
                    :min="0"
                    :max="10"
                    :precision="0"
                    size="small"
                  />
                  <n-input-number v-else v-model:value="input.teTo" :min="0" :max="20" :step="2" :precision="0" size="small" />
                </label>
              </div>
              <div class="bp-stats">
                <div class="bp-stat">
                  <span>{{ $t('research.totalTime') }}</span>
                  <strong>{{ formatJobDuration(results[kind].totalSeconds) }}</strong>
                </div>
                <div class="bp-stat">
                  <span>{{ $t('research.baseTime') }}</span>
                  <strong>{{ formatJobDuration(results[kind].baseSeconds) }}</strong>
                </div>
                <div class="bp-stat">
                  <span>{{ $t('research.totalFee') }} <FormulaTag formula="research.jobCost" /></span>
                  <strong><PriceText :value="results[kind].totalFee" /></strong>
                </div>
                <div class="bp-stat">
                  <span>{{ $t('research.jobs') }}</span>
                  <strong>{{ results[kind].rows.length }}</strong>
                </div>
              </div>
              <div v-if="results[kind].rows.length" class="bp-table-wrap">
                <table class="bp-table">
                  <thead>
                    <tr>
                      <th>{{ kind === 'material' ? 'ME' : 'TE' }}</th>
                      <th class="num">{{ $t('research.levelTime') }}</th>
                      <th class="num">{{ $t('research.cumTime') }}</th>
                      <th class="num">{{ $t('research.levelFee') }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="row in results[kind].rows" :key="row.level">
                      <td>{{ row.efficiency }}</td>
                      <td class="num">{{ formatJobDuration(row.seconds) }}</td>
                      <td class="num">{{ formatJobDuration(row.cumulativeSeconds) }}</td>
                      <td class="num"><PriceText :value="row.fee" /></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </template>
          </section>
        </div>

        <section class="bp-card">
          <h2>{{ $t('research.payback.title') }}<HelpHint :label="$t('help.calc')">{{ $t('research.payback.note') }}</HelpHint></h2>
          <label class="bp-field" style="max-width: 220px">
            <span>{{ $t('research.payback.runs') }}</span>
            <n-input-number v-model:value="input.runs" :min="1" :precision="0" size="small" />
          </label>
          <div v-if="payback" class="bp-stats">
            <div class="bp-stat">
              <span>{{ $t('research.payback.before') }}</span>
              <strong class="busy-num"><PriceText :value="payback.costBefore" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('research.payback.after') }}</span>
              <strong class="busy-num"><PriceText :value="payback.costAfter" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('research.payback.saved') }}</span>
              <strong class="busy-num"><PriceText :value="payback.savedPerBatch" /></strong>
            </div>
            <div class="bp-stat">
              <span>{{ $t('research.payback.breakEven') }}</span>
              <strong>{{ payback.savedPerBatch > 0 ? `${num(payback.batches, 1)} / ${num(payback.runsToBreakEven, 0)}` : Number.isNaN(payback.savedPerBatch) ? '—' : $t('research.payback.never') }}</strong>
            </div>
          </div>
          <p v-if="has('time') && manufacturing" class="bp-note">
            {{ $t('research.payback.teSaved', { time: formatJobDuration(teSaved), runs: input.runs }) }}
          </p>
        </section>
      </template>
      <p class="bp-sources">{{ $t('help.sources') }}<HelpHint :label="$t('help.sources')">{{ $t('research.sources') }}</HelpHint></p>
  </div>
</template>
