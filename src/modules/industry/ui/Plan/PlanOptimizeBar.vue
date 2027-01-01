<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { formatJobDuration } from '@/modules/industry/ui/format';
import PriceText from '@/shared/price/PriceText.vue';
import IskInput from '@/shared/price/IskInput.vue';
import type { OptimizeResult } from '@/modules/industry/domain/plan/optimize';
import type { PlanSummary } from '@/modules/industry/domain/plan/profit';
import { iskPerHour, isTimedObjective, needsSalePrice, shortfall, type CapitalScore } from '@/modules/industry/domain/plan/capitalSearch';
import type { CapitalResult } from '@/modules/industry/domain/plan/capital';
import type { ResolvedPlan } from '@/modules/industry/domain/plan/resolve';
import type { Objective } from '@/modules/industry/domain/plan/types';
import PlanBuyEvery from './PlanBuyEvery.vue';

interface Simulated {
  capital: CapitalResult;
  seconds: number;
}

/**
 * 顶部「当前 vs 最优」：优化目标、任务小时价值、当前方案与最优方案的成本 / 利润 / 每小时 ISK / 时间并排，
 * 「采用最优」把每个组件的来源换成最优方案里的。可只看和最优不同的节点。
 */
const props = defineProps<{
  objective: Objective;
  jobHourValue: number;
  plan: ResolvedPlan;
  summary: PlanSummary;
  optimal?: OptimizeResult;
  optimalSummary?: PlanSummary;
  /** 当前与最优不一致的物品数 */
  disagreements: number;
  onlyDisagree: boolean;
  /** 价格第一次还没取完 */
  unpriced: boolean;
  loading: boolean;
  nameOf?: (typeID: number) => string;
  /** 按时间走一遍的结果；执行中不比 */
  currentCapital?: Simulated;
  optimalCapital?: Simulated;
  running: boolean;
  /** 按时间或资金挑时：正在试、试了几种、找到的最好的 */
  searching: boolean;
  tried: number;
  best?: CapitalScore;
  stopped: boolean;
  minProfit?: number;
  budget?: number;
  buyEvery: number;
  canUndo: boolean;
}>();
const emit = defineEmits<{
  objective: [value: Objective];
  slot: [value: number];
  adopt: [];
  undo: [];
  limits: [value: { minProfit?: number; budget?: number }];
  buyEvery: [days: number];
  filter: [value: boolean];
}>();
const i18n = useI18n();

const OBJECTIVES: Objective[] = ['minCost', 'maxIskPerHour', 'minTime', 'minCapital', 'maxReturn'];
/** 没有售价的成品 */
const unsold = computed(() => (props.unpriced ? [] : props.summary.missingProducts));
const options = computed(() =>
  OBJECTIVES.map((value) => {
    const disabled = unsold.value.length > 0 && needsSalePrice(value);
    const label = i18n.t(`plan.opt.objective.${value}`);
    return { value, disabled, label: disabled ? i18n.t('plan.noSell.option', { name: label }) : label };
  }),
);
/** 选着的目标要用售价，现在算不了 */
const blocked = computed(() => unsold.value.length > 0 && needsSalePrice(props.objective));
const showSlot = computed(() => props.objective === 'minCost');

/** 要把整份计划按时间走一遍才能比的 */
const byTime = computed(() => isTimedObjective(props.objective));
const byCapital = computed(() => byTime.value && props.objective !== 'maxIskPerHour');
/** 找到的最好的也不符合条件 */
const unmet = computed(() => {
  const { objective, best, budget } = props;
  const minProfit = unsold.value.length ? undefined : props.minProfit;
  return isTimedObjective(objective) && !!best && shortfall(best, { objective, minProfit, budget }) > 0;
});
const percent = (value: number | undefined) => (value === undefined ? '—' : `${(value * 100).toFixed(2)}%`);

interface Column {
  cost: number;
  profit: number;
  perHour: number | undefined;
  critical: number;
  total: number;
  peak?: number;
  perDay?: number;
  seconds?: number;
}
const column = (plan: ResolvedPlan, summary: PlanSummary, capital: Simulated | undefined): Column => ({
  cost: summary.goodsCost,
  profit: summary.profit,
  // 和“最高每小时 ISK”用同一个算法
  perHour: iskPerHour(summary.profit, capital?.seconds),
  critical: plan.criticalSeconds,
  total: plan.totalSeconds,
  peak: capital?.capital.peak.total,
  perDay: capital?.capital.yieldPerDay,
  seconds: capital?.seconds,
});
const current = computed(() => column(props.plan, props.summary, props.currentCapital));
const best = computed(() => (props.optimal && props.optimalSummary ? column(props.optimal.plan, props.optimalSummary, props.optimalCapital) : undefined));
const profitGain = computed(() => (best.value ? best.value.profit - current.value.profit : undefined));
/** 算不出利润时，看总成本差多少 */
const costChange = computed(() => (unsold.value.length && best.value ? best.value.cost - current.value.cost : undefined));
const notConverged = computed(() => props.optimal?.warnings.some((warning) => warning.kind === 'iterations') ?? false);
</script>

<template>
  <section class="plan-opt" :aria-label="i18n.t('plan.opt.title')">
    <div class="plan-opt-controls">
      <label class="bp-field">
        <span>{{ i18n.t('plan.opt.objectiveLabel') }}</span>
        <n-select :value="objective" :options="options" size="small" style="min-width: 190px" @update:value="(v: Objective) => emit('objective', v)" />
      </label>
      <label v-if="showSlot" class="bp-field">
        <span>{{ i18n.t('plan.opt.slotValue') }}</span>
        <IskInput :value="jobHourValue" :precision="0" style="width: 170px" @update:value="(v: number | null) => emit('slot', v ?? 0)">
          <template #suffix>/h</template>
        </IskInput>
      </label>
      <label v-if="objective === 'minCapital'" class="bp-field">
        <span>{{ i18n.t('plan.opt.minProfit') }}</span>
        <IskInput :value="minProfit" :disabled="unsold.length > 0" :precision="0" clearable style="width: 190px" :placeholder="i18n.t('plan.opt.noLimit')" @update:value="(v: number | null) => emit('limits', { minProfit: v ?? undefined })" />
      </label>
      <label v-if="objective === 'maxReturn'" class="bp-field">
        <span>{{ i18n.t('plan.opt.budget') }}</span>
        <IskInput :value="budget" :precision="0" clearable style="width: 190px" :placeholder="i18n.t('plan.opt.noLimit')" @update:value="(v: number | null) => emit('limits', { budget: v ?? undefined })" />
      </label>
      <PlanBuyEvery v-if="byCapital && !running" :model-value="buyEvery" @update:model-value="(days) => emit('buyEvery', days)" />
      <span class="plan-spacer" />
      <n-button v-if="canUndo" size="small" @click="emit('undo')">{{ i18n.t('plan.tools.undo') }}</n-button>
      <n-button size="small" type="primary" :disabled="!optimal || disagreements === 0" @click="emit('adopt')">{{ i18n.t('plan.opt.adopt') }}</n-button>
    </div>

    <p class="bp-note">{{ $t('help.calc') }}<HelpHint :label="$t('help.calc')">{{ i18n.t(`plan.opt.objectiveNote.${objective}`) }}</HelpHint></p>

    <p v-if="blocked" class="bp-note bp-warn" role="status">{{ i18n.t('plan.noSell.objective', { names: unsold.map((id) => nameOf?.(id) ?? String(id)).join(', ') }) }}</p>
    <p v-else-if="unsold.length && objective === 'minCapital'" class="bp-note">{{ i18n.t('plan.noSell.minProfit') }}</p>

    <p v-if="byCapital && buyEvery === 0 && !running" class="bp-note">{{ i18n.t('plan.opt.buyOnce') }}</p>

    <div v-if="byTime && running" class="bp-note">{{ i18n.t('plan.opt.runningNote') }}</div>
    <table v-else class="plan-opt-table busy-values" :class="{ 'is-busy': loading || (searching && !blocked) }" :aria-busy="loading || searching">
      <thead>
        <tr>
          <th />
          <th class="num">{{ i18n.t('plan.opt.current') }}</th>
          <th class="num">{{ i18n.t('plan.opt.optimal') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <th>{{ i18n.t('plan.opt.cost') }}</th>
          <td class="num" :class="{ 'busy-num': loading }"><PriceText inline compact :value="current.cost" /></td>
          <td class="num busy-num"><PriceText v-if="best" inline compact :value="best.cost" /><template v-else>—</template>
            <small v-if="costChange !== undefined && Math.abs(costChange) >= 1" :class="costChange < 0 ? 'plan-gain' : 'plan-loss'">
              {{ costChange > 0 ? '+' : '' }}<PriceText inline compact :value="costChange" />
            </small>
          </td>
        </tr>
        <tr>
          <th>{{ i18n.t('plan.summary.profit') }}</th>
          <td class="num" :class="{ 'busy-num': loading }"><PriceText inline compact :value="current.profit" /></td>
          <td class="num busy-num">
            <PriceText v-if="best" inline compact :value="best.profit" />
            <template v-else>—</template>
            <small v-if="profitGain !== undefined && Math.abs(profitGain) >= 1" :class="profitGain > 0 ? 'plan-gain' : 'plan-loss'">
              {{ profitGain > 0 ? '+' : '' }}<PriceText inline compact :value="profitGain" />
            </small>
          </td>
        </tr>
        <tr>
          <th>{{ i18n.t('plan.summary.perHour') }}</th>
          <td class="num" :class="{ 'busy-num': loading }"><PriceText v-if="current.perHour !== undefined" inline compact :value="current.perHour" /><template v-else>—</template></td>
          <td class="num busy-num"><PriceText v-if="best?.perHour !== undefined" inline compact :value="best.perHour" /><template v-else>—</template></td>
        </tr>
        <tr>
          <th>{{ i18n.t('plan.summary.critical') }}</th>
          <td class="num" :class="{ 'busy-num': loading }"><span>{{ formatJobDuration(current.critical) }}</span></td>
          <td class="num busy-num"><span>{{ best ? formatJobDuration(best.critical) : '—' }}</span></td>
        </tr>
        <template v-if="!running">
          <tr>
            <th>{{ i18n.t('plan.opt.finish') }}</th>
            <td class="num" :class="{ 'busy-num': loading }"><span>{{ current.seconds === undefined ? '—' : formatJobDuration(current.seconds) }}</span></td>
            <td class="num busy-num"><span>{{ best?.seconds === undefined ? '—' : formatJobDuration(best.seconds) }}</span></td>
          </tr>
          <tr>
            <th>{{ i18n.t('plan.capital.peak') }}</th>
            <td class="num" :class="{ 'busy-num': loading }"><PriceText v-if="current.peak !== undefined" inline compact :value="current.peak" /><template v-else>—</template></td>
            <td class="num busy-num"><PriceText v-if="best?.peak !== undefined" inline compact :value="best.peak" /><template v-else>—</template></td>
          </tr>
          <tr>
            <th>{{ i18n.t('plan.opt.perDay') }}</th>
            <td class="num" :class="{ 'busy-num': loading }"><span>{{ percent(current.perDay) }}</span></td>
            <td class="num busy-num"><span>{{ percent(best?.perDay) }}</span></td>
          </tr>
        </template>
      </tbody>
    </table>

    <!-- 一直留着一行，出现和消失都不推下面的 -->
    <div v-if="byTime && !running" class="plan-opt-state" role="status">
      <template v-if="!loading && !blocked && !searching">
      <p v-if="!best && !props.best" class="bp-note">{{ i18n.t(byCapital ? 'plan.capital.unknown' : 'plan.opt.unknownTime') }}</p>
      <p v-else-if="unmet" class="bp-note bp-warn" role="status">
        {{ i18n.t(objective === 'minCapital' ? 'plan.opt.unmetProfit' : objective === 'maxIskPerHour' ? 'plan.opt.allLossHour' : budget === undefined ? 'plan.opt.allLoss' : 'plan.opt.unmetBudget') }}
        <PriceText v-if="Number.isFinite(props.best!.profit)" inline compact :value="props.best!.profit" />
        <template v-if="objective === 'maxReturn' && budget !== undefined && Number.isFinite(props.best!.peak)"> · {{ i18n.t('plan.capital.peak') }} <PriceText inline compact :value="props.best!.peak" /></template>
      </p>
      <p v-else-if="stopped" class="bp-note">{{ i18n.t('plan.opt.stopped', { n: tried }) }}</p>
      </template>
    </div>

    <div class="plan-opt-foot">
      <label class="plan-opt-filter">
        <n-switch :value="onlyDisagree" size="small" @update:value="(v: boolean) => emit('filter', v)" />
        <span>{{ i18n.t('plan.opt.onlyDisagree', { n: disagreements }) }}</span>
      </label>
      <span v-if="optimal && disagreements === 0" class="plan-gain">{{ i18n.t('plan.opt.atOptimum') }}</span>
    </div>
    <n-alert v-if="notConverged" type="warning" :bordered="false">{{ i18n.t('plan.warn.iterations', { limit: 5 }) }}</n-alert>
  </section>
</template>

<style scoped>
.plan-opt {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  padding: var(--s3);
  border: 1px solid var(--line);
  border-radius: 6px;
  min-width: 0;
}
.plan-opt-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--s3);
}
.plan-spacer {
  flex: 1 1 auto;
}
.plan-opt-table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: var(--t-sm);
}
.plan-opt-table th,
.plan-opt-table td {
  padding: 2px var(--s2);
  border-bottom: 1px solid var(--line);
  text-align: left;
  font-weight: normal;
}
.plan-opt-table thead th {
  color: var(--muted);
  font-size: var(--t-xs);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.plan-opt-table .num {
  text-align: right;
}
.plan-opt-state {
  min-height: 1.6em;
}
.plan-opt-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s3);
}
.plan-opt-filter {
  display: inline-flex;
  align-items: center;
  gap: var(--s2);
  font-size: var(--t-sm);
}
.plan-gain {
  margin-left: var(--s2);
  color: var(--ok);
}
.plan-loss {
  margin-left: var(--s2);
  color: var(--danger);
}
</style>
