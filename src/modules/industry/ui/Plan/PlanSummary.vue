<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { formatJobDuration } from '@/modules/industry/ui/format';
import PlanCostBar from './PlanCostBar.vue';
import PriceText from '@/shared/price/PriceText.vue';
import type { AssignResult } from '@/modules/industry/domain/plan/assign';
import type { SkillGaps } from '@/modules/industry/domain/plan/skillGaps';
import type { PriceSteps } from '@/modules/industry/domain/plan/breakdown';
import { iskPerHour } from '@/modules/industry/domain/plan/capitalSearch';
import type { PlanSummary } from '@/modules/industry/domain/plan/profit';
import type { ResolvedPlan } from '@/modules/industry/domain/plan/resolve';
import TypeLabel from '@/shared/type/TypeLabel.vue';

const props = defineProps<{
  plan: ResolvedPlan;
  summary: PlanSummary;
  nameOf: (typeID: number) => string;
  pricesLoading: boolean;
  /** 正在重算：数字还是上一次的 */
  busy: boolean;
  /** 多角色分配后的排程（槽位 + 先后约束下的完工时间） */
  schedule?: AssignResult;
  /** 成品送到卖出地点的时间；没有运输时等于完工 */
  delivered?: number;
  /** 从售价到利润依次扣掉的各项；价格没取完时为空 */
  steps?: PriceSteps;
  /** 想赚百分之几 */
  margin?: number;
  /** 用掉的囤货：入库成本，和现在卖掉能拿多少 */
  stock?: { cost: number; sell: number };
  /** 参与的角色都开不了的任务，和缺的技能 */
  gaps?: SkillGaps;
  /** 自产的材料按多少钱算进成本，和真正要付多少 */
  own?: { value: number; spend: number | undefined };
}>();
const emit = defineEmits<{ costs: []; skills: []; margin: [percent: number | undefined] }>();
const i18n = useI18n();

const percent = (value: number | undefined) => (value === undefined ? '—' : `${(value * 100).toFixed(1)}%`);

const perHour = computed(() => iskPerHour(props.summary.profit, props.delivered));

/** 没有售价的成品：只算成本 */
const unsold = computed(() => (props.pricesLoading ? [] : props.summary.missingProducts));
const single = computed(() => (props.plan.targets.length === 1 ? props.plan.targets[0]!.quantity : undefined));

/** 一条最多写几个名字，全部的展开看 */
const SHOWN = 5;
const shorten = (names: readonly string[]) => {
  const comma = i18n.t('plan.process.comma');
  return names.length > SHOWN ? i18n.t('plan.warn.many', { names: names.slice(0, SHOWN).join(comma), n: names.length }) : names.join(comma);
};
/** 同一种问题合成一条 */
const warnings = computed(() => {
  const list: { key: string; text: string; all: string[] }[] = [];
  const push = (key: string, all: string[], params: Record<string, unknown> = {}) => list.push({ key, text: i18n.t(`plan.warn.${key}`, { name: shorten(all), names: shorten(all), ...params }), all: all.length > SHOWN ? all : [] });
  const byKind = new Map<string, string[]>();
  for (const warning of props.plan.warnings) {
    if (warning.kind === 'iterations') push(warning.kind, [], { limit: warning.limit });
    // 没有价格的材料下面一起列
    else if (warning.kind !== 'missingPrice' || !props.summary.missingMaterials.includes(warning.typeID)) {
      const name = props.nameOf(warning.typeID);
      const text = warning.kind === 'bpcShort' ? i18n.t('plan.warn.shortBy', { name, n: warning.short }) : name;
      byKind.set(warning.kind, [...(byKind.get(warning.kind) ?? []), text]);
    }
  }
  for (const [kind, names] of byKind) push(kind, [...new Set(names)]);
  if (props.summary.missingMaterials.length) push('missingMaterials', props.summary.missingMaterials.map(props.nameOf));
  return list;
});
const skillNames = computed(() => shorten((props.gaps?.blocked ?? []).map((skill) => i18n.t('plan.skills.short', { name: props.nameOf(skill.typeID), n: skill.level }))));
</script>

<template>
  <aside class="plan-summary busy-values" :class="{ 'is-busy': busy }" :aria-label="i18n.t('plan.summary.title')" :aria-busy="busy">
    <dl>
      <div class="plan-total" :class="{ 'is-lead': unsold.length }">
        <dt>{{ i18n.t('plan.opt.cost') }}</dt>
        <dd class="busy-num"><PriceText inline :value="summary.goodsCost" /></dd>
        <small v-if="single && single > 1" class="bp-note">{{ i18n.t('plan.noSell.unit') }} <PriceText inline :value="summary.goodsCost / single" /></small>
      </div>
      <div class="plan-profit" :class="{ 'is-negative': summary.profit < 0 }">
        <dt>{{ i18n.t('plan.summary.profit') }}</dt>
        <dd class="busy-num"><PriceText inline :value="summary.profit" /></dd>
        <small class="bp-note">{{ unsold.length ? i18n.t('plan.noSell.need') : i18n.t('plan.summary.margin', { value: percent(summary.margin) }) }}</small>
      </div>
      <div>
        <dt>{{ i18n.t('plan.summary.revenue') }}</dt>
        <dd class="busy-num"><PriceText inline :value="summary.netRevenue" /></dd>
        <small class="bp-note">
          {{ i18n.t('plan.summary.revenueNote') }} <PriceText inline compact :value="summary.gross" /> − <PriceText inline compact :value="summary.fees" />
        </small>
      </div>
      <div>
        <dt>{{ i18n.t('plan.summary.materials') }}</dt>
        <dd class="busy-num"><PriceText inline :value="summary.materialCost" /></dd>
        <small v-if="own && Number.isFinite(own.value)" class="bp-note">
          {{ i18n.t('plan.supply.inside') }} <PriceText inline compact :value="own.value" />
          <template v-if="own.spend !== undefined"> · {{ i18n.t('plan.supply.spend') }} <PriceText inline compact :value="own.spend" /></template>
        </small>
      </div>
      <div v-if="stock">
        <dt>{{ i18n.t('plan.pile.usedCost') }}</dt>
        <dd class="busy-num"><PriceText v-if="Number.isFinite(stock.cost)" inline :value="stock.cost" /><template v-else>—</template></dd>
        <small v-if="Number.isFinite(stock.sell)" class="bp-note">{{ i18n.t('plan.pile.usedSell') }} <PriceText inline compact :value="stock.sell" /></small>
      </div>
      <div>
        <dt>{{ i18n.t('plan.summary.jobFees') }}</dt>
        <dd class="busy-num"><PriceText inline :value="summary.jobFees" /></dd>
        <small v-if="summary.inventionCost !== 0" class="bp-note">{{ i18n.t('plan.cost.kind.science') }} <PriceText inline compact :value="summary.inventionCost" /></small>
      </div>
      <div v-if="summary.originals !== 0">
        <dt>{{ i18n.t('plan.summary.originals') }}</dt>
        <dd class="busy-num"><PriceText v-if="Number.isFinite(summary.originals)" inline :value="summary.originals" /><template v-else>—</template></dd>
        <small class="bp-note">{{ i18n.t('plan.summary.originalsNote') }}</small>
      </div>
      <div v-if="summary.customs !== 0">
        <dt>{{ i18n.t('plan.cost.kind.customs') }}</dt>
        <dd class="busy-num"><PriceText v-if="Number.isFinite(summary.customs)" inline :value="summary.customs" /><template v-else>—</template></dd>
      </div>
      <div v-if="summary.freightIn + summary.freightOut !== 0">
        <dt>{{ i18n.t('plan.cost.kind.freight') }}</dt>
        <dd class="busy-num">
          <PriceText v-if="Number.isFinite(summary.freightIn + summary.freightOut)" inline :value="summary.freightIn + summary.freightOut" /><template v-else>—</template>
        </dd>
        <small v-if="Number.isFinite(summary.freightIn + summary.freightOut)" class="bp-note">
          {{ i18n.t('plan.freight.inbound') }} <PriceText inline compact :value="summary.freightIn" /> · {{ i18n.t('plan.freight.outbound') }}
          <PriceText inline compact :value="summary.freightOut" />
        </small>
      </div>
      <div v-if="summary.surplus.length">
        <dt>{{ i18n.t('plan.summary.surplusCost') }}</dt>
        <dd class="busy-num"><PriceText inline :value="summary.surplusCost" /></dd>
        <small class="bp-note">{{ i18n.t('plan.summary.surplusNote') }}</small>
      </div>
      <div>
        <dt>{{ i18n.t('plan.summary.makespan') }}</dt>
        <dd class="num busy-num"><span>{{ formatJobDuration(schedule && schedule.makespan > 0 ? schedule.makespan : plan.criticalSeconds) }}</span></dd>
        <small class="bp-note">{{ i18n.t('plan.summary.jobs') }} {{ plan.jobs.length }}</small>
        <small v-if="schedule && delivered && delivered > schedule.makespan" class="bp-note"
          >{{ i18n.t('plan.freight.delivered') }} {{ formatJobDuration(delivered) }}</small
        >
      </div>
    </dl>
    <div class="plan-summary-bar"><PlanCostBar v-if="steps" :steps="steps" :margin="margin" @open="emit('costs')" @margin="(percent) => emit('margin', percent)" /></div>
    <details class="bp-note">
      <summary>{{ i18n.t('plan.summary.more') }}</summary>
      <dl>
        <div>
          <dt>{{ i18n.t('plan.summary.perHour') }}</dt>
          <dd class="busy-num"><PriceText v-if="perHour !== undefined" inline :value="perHour" /><template v-else>—</template></dd>
          <small v-if="schedule">{{ i18n.t('plan.summary.makespanNote', { rounds: schedule.rounds }) }}</small>
        </div>
        <div>
          <dt>{{ i18n.t('plan.summary.perTaskHour') }}</dt>
          <dd class="busy-num"><PriceText v-if="summary.perTaskHour !== undefined" inline :value="summary.perTaskHour" /><template v-else>—</template></dd>
        </div>
        <div>
          <dt>{{ i18n.t('plan.summary.critical') }}</dt>
          <dd class="num busy-num"><span>{{ formatJobDuration(plan.criticalSeconds) }}</span></dd>
          <small>{{ i18n.t('plan.summary.criticalNote', { total: formatJobDuration(plan.totalSeconds) }) }}</small>
        </div>
      </dl>
    </details>
    <details v-if="summary.surplus.length" class="bp-note">
      <summary>{{ i18n.t('plan.summary.surplusItems', { n: summary.surplus.length }) }}</summary>
      <ul class="plan-surplus">
      <li v-for="entry in summary.surplus" :key="entry.typeID">
        <i18n-t keypath="plan.summary.surplus" scope="global">
          <template #name><TypeLabel :type-id="entry.typeID" :name="nameOf(entry.typeID)" :icon="false" /></template>
          <template #n>{{ entry.quantity.toLocaleString() }}</template>
        </i18n-t> · <PriceText inline compact :value="entry.cost" />
      </li>
    </ul>
    </details>
    <n-alert v-if="unsold.length" type="info" class="plan-warning" :bordered="false">{{ i18n.t('plan.noSell.note', { names: unsold.map(nameOf).join(', ') }) }}</n-alert>
    <n-alert v-if="gaps?.blocked.length" type="warning" class="plan-warning" :bordered="false">
      {{ i18n.t('plan.skills.lead', { n: gaps.blockedJobs, names: skillNames }) }}
      <n-button size="tiny" @click="emit('skills')">{{ i18n.t('plan.skills.open') }}</n-button>
    </n-alert>
    <n-alert v-for="warning in warnings" :key="warning.key" type="warning" class="plan-warning" :bordered="false">
      {{ warning.text }}
      <details v-if="warning.all.length">
        <summary>{{ i18n.t('plan.warn.all', { n: warning.all.length }) }}</summary>
        {{ warning.all.join(i18n.t('plan.process.comma')) }}
      </details>
    </n-alert>
  </aside>
</template>

<style scoped>
.plan-summary {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s3);
  border: 1px solid var(--line);
  border-radius: 6px;
  min-width: 0;
}
dl {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 215px), 1fr));
  gap: var(--s3) var(--s4);
  margin: 0;
}
details dl {
  margin-top: var(--s2);
}
summary {
  cursor: pointer;
}
dl > div {
  display: grid;
  align-content: start;
  gap: 2px;
}
dt {
  font-size: var(--t-xs);
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
dd {
  width: fit-content;
  margin: 0;
  font-size: var(--t-md);
}
.plan-profit {
  order: -1;
}
.plan-total.is-lead {
  order: -2;
}
.plan-total.is-lead dd {
  font-size: var(--t-lg);
  font-weight: 600;
}
.plan-profit dd {
  font-size: var(--t-lg);
  font-weight: 600;
  color: var(--ok);
}
.plan-profit.is-negative dd {
  color: var(--danger);
}
/* 横条第一次还没算出来时也留着位置 */
.plan-summary-bar {
  min-height: 120px;
}
.is-busy .plan-summary-bar,
.is-busy small {
  opacity: 0.4;
  transition: opacity 0.15s linear 0.2s;
}
.plan-surplus {
  margin: 0;
  padding-left: 1.2em;
}
.plan-warning {
  font-size: var(--t-sm);
}
</style>
