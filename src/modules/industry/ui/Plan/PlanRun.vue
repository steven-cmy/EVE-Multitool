<script setup lang="ts">
/** 执行中的计划：进度、现在该做什么、出了什么问题、重排 */
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { progressOf, type RunStep } from '@/modules/industry/domain/plan/run';
import type { PlanExecution } from '@/modules/industry/store/usePlanRun';
import type { usePlan } from '@/modules/industry/store/usePlan';
import { formatJobDuration } from '@/modules/industry/ui/format';
import AuthHint from '@/shared/auth/AuthHint.vue';
import PriceText from '@/shared/price/PriceText.vue';
import PlanLeftovers from './PlanLeftovers.vue';
import PlanReplan from './PlanReplan.vue';
import PlanRunActual from './PlanRunActual.vue';
import PlanRunStep from './PlanRunStep.vue';
import { useStepText } from './useStepText';
import { keepOnBack } from '@/shared/back/pageMemory';

const props = defineProps<{ data: ReturnType<typeof usePlan>; execution: PlanExecution; nameOf: (typeID: number) => string }>();
const i18n = useI18n();
const { run, now, board, totals, issues, stuck, drifted, preview, suggestions, synced, before, mark } = props.execution;
const { crew } = props.data;
const { titleOf, clock } = useStepText(props.data, props.nameOf);

const done = computed(() => run.value!.steps.filter((step) => step.status === 'done').length);
const share = computed(() => {
  const { steps } = run.value!;
  return (steps.reduce((sum, step) => sum + progressOf(step), 0) / steps.length) * 100;
});
/** 正数是比原计划晚或多 */
const late = computed(() => Math.round((totals.value!.finish - run.value!.baseline.finish) / 1000));
const drift = (value: number, planned: number | undefined) => (planned === undefined || !Number.isFinite(value) ? undefined : value - planned);
const money = computed(() => {
  const { cost, income } = run.value!.baseline;
  const profit = cost === undefined || income === undefined ? undefined : income - cost;
  return [
    { key: 'cost', value: totals.value!.cost, diff: drift(totals.value!.cost, cost), bad: 1 },
    { key: 'profit', value: totals.value!.profit, diff: drift(totals.value!.profit, profit), bad: -1 },
  ];
});

// ---- 现在可以做的：采购合成一组 ----
/** 分批采购：还没到时候的放到后面，想提前买也可以 */
const laterBuys = computed(() => board.value!.ready.filter((step) => step.kind === 'buy' && step.status === 'todo' && step.start - now.value > 3_600_000));
const due = computed(() => board.value!.ready.filter((step) => !laterBuys.value.includes(step)));
const buying = computed(() => due.value.filter((step) => step.kind === 'buy' && !step.self));
const grouped = computed(() => buying.value.length > 1);
const single = computed(() => (grouped.value ? due.value.filter((step) => !buying.value.includes(step)) : due.value));
const buyCost = computed(() => buying.value.reduce((sum, step) => sum + (step.cost ?? Number.NaN) * (1 - progressOf(step)), 0));
const openBuys = ref(false);
const openLater = ref(false);
const openDone = ref(false);
keepOnBack('plan.run.openBuys', openBuys);
keepOnBack('plan.run.openLater', openLater);
keepOnBack('plan.run.openDone', openDone);

// ---- 标记：前面还有没做完的先问一句 ----
const asking = ref<{ ids: string[]; status: 'doing' | 'done'; before: RunStep[] }>();
const request = (ids: string[], status: 'doing' | 'done') => {
  const open = [...new Map(ids.flatMap((id) => before(id)).map((step) => [step.id, step])).values()].filter((step) => !ids.includes(step.id));
  if (open.length) asking.value = { ids, status, before: open };
  else mark(ids, status);
};
const confirm = () => {
  if (asking.value) mark(asking.value.ids, asking.value.status);
  asking.value = undefined;
};
const editing = ref<string>();
const editingStep = computed(() => run.value?.steps.find((step) => step.id === editing.value));

const REDIRECT = '/industry/plan';
const stepOf = (id: string) => run.value!.steps.find((step) => step.id === id)!;
const updated = computed(() => crew.updatedAt('jobs'));
</script>

<template>
  <section v-if="run && board && totals" class="bp-card plan-run" :aria-label="i18n.t('plan.run.title')">
    <header class="plan-run-head">
      <h2>{{ i18n.t(run.finishedAt ? 'plan.run.finished' : 'plan.run.title') }}</h2>
      <span class="bp-note">{{ i18n.t('plan.run.progress', { done, total: run.steps.length }) }}</span>
      <span class="plan-run-space" />
      <n-button v-if="run.previous" size="small" @click="execution.undo()">{{ i18n.t('plan.run.undo') }}</n-button>
      <n-button v-if="!run.finishedAt" size="small" :disabled="data.pricesLoading.value" @click="execution.replan()">{{ i18n.t('plan.run.replan') }}</n-button>
      <n-popconfirm @positive-click="execution.stop()">
        <template #trigger>
          <n-button size="small" quaternary>{{ i18n.t(run.finishedAt ? 'plan.run.back' : 'plan.run.stop') }}</n-button>
        </template>
        {{ i18n.t('plan.run.stopConfirm') }}
      </n-popconfirm>
    </header>
    <n-progress type="line" :percentage="share" :show-indicator="false" :height="6" :aria-label="i18n.t('plan.run.progress', { done, total: run.steps.length })" />
    <dl class="plan-run-stats">
      <div>
        <dt>{{ i18n.t(run.finishedAt ? 'plan.run.finishedAt' : 'plan.run.finish') }}</dt>
        <dd>{{ stuck.length ? '—' : clock(totals.finish) }}</dd>
        <small v-if="stuck.length" class="bp-note">{{ i18n.t('plan.run.unsure') }}</small>
        <small v-else-if="Math.abs(late) >= 600" :class="late > 0 ? 'is-bad' : 'is-good'">{{
          i18n.t(late > 0 ? 'plan.run.later' : 'plan.run.earlier', { time: formatJobDuration(Math.abs(late)) })
        }}</small>
        <small v-else class="bp-note">{{ i18n.t('plan.run.asPlanned') }}</small>
      </div>
      <div v-for="row in money" :key="row.key">
        <dt>{{ i18n.t(`plan.run.${row.key}`) }}</dt>
        <dd><PriceText v-if="!stuck.length && Number.isFinite(row.value)" inline compact :value="row.value" /><template v-else>—</template></dd>
        <small v-if="stuck.length" class="bp-note">{{ i18n.t('plan.run.unsure') }}</small>
        <template v-else-if="row.diff !== undefined">
          <small v-if="Math.abs(row.diff) < 1" class="bp-note">{{ i18n.t('plan.run.asPlanned') }}</small>
          <small v-else :class="row.diff * row.bad > 0 ? 'is-bad' : 'is-good'"
            >{{ i18n.t(row.diff > 0 ? 'plan.run.more' : 'plan.run.less') }} <PriceText inline compact :value="Math.abs(row.diff)"
          /></small>
        </template>
      </div>
      <div>
        <dt>{{ i18n.t('plan.run.spent') }}</dt>
        <dd><PriceText v-if="Number.isFinite(totals.spent)" inline compact :value="totals.spent" /><template v-else>—</template></dd>
      </div>
    </dl>
    <p v-if="!stuck.length && totals.surplus >= 1" class="bp-note">{{ i18n.t('plan.pile.surplusIn') }} <PriceText inline compact :value="totals.surplus" /></p>
    <p v-if="totals.assets !== 0" class="bp-note">{{ i18n.t('plan.summary.originals') }} <PriceText v-if="Number.isFinite(totals.assets)" inline compact :value="totals.assets" /><template v-else>—</template> · {{ i18n.t('plan.summary.originalsNote') }}</p>
    <PlanLeftovers v-if="run.finishedAt" :data="data" :execution="execution" :name-of="nameOf" />

    <template v-if="!run.finishedAt">
      <n-alert v-if="issues.length || stuck.length || drifted" type="warning" :bordered="false">
        <ul class="bp-list">
          <li v-for="step in issues" :key="step.id">{{ i18n.t('plan.run.issueOf', { name: titleOf(step), issue: i18n.t(`plan.run.issue.${step.issue}`) }) }}</li>
          <li v-if="stuck.length">{{ i18n.t('plan.run.stuck', { n: stuck.length }) }}</li>
          <li v-if="drifted">{{ i18n.t('plan.run.drifted') }}</li>
        </ul>
        <div class="bp-row plan-run-act">
          <n-button size="small" type="primary" :disabled="data.pricesLoading.value" @click="execution.replan()">{{ i18n.t('plan.run.replan') }}</n-button>
          <n-button v-if="issues.length" size="small" quaternary @click="execution.dismiss()">{{ i18n.t('plan.run.dismiss') }}</n-button>
        </div>
      </n-alert>

      <n-alert v-for="entry in suggestions" :key="entry.row.job_id" type="info" :bordered="false">
        {{ i18n.t(`plan.run.match.${entry.reason}`, { name: titleOf(stepOf(entry.stepId)), runs: entry.row.runs, n: entry.before.length }) }}
        <div class="bp-row plan-run-act">
          <n-button size="small" type="primary" @click="execution.accept(entry)">{{ i18n.t(entry.reason === 'cancelled' ? 'plan.run.match.failed' : 'plan.run.match.yes') }}</n-button>
          <n-button size="small" quaternary @click="execution.ignore(entry)">{{ i18n.t('plan.run.match.no') }}</n-button>
        </div>
      </n-alert>

      <section v-if="board.doing.length" class="plan-run-part">
        <h3>{{ i18n.t('plan.run.doing') }}</h3>
        <PlanRunStep v-for="step in board.doing" :key="step.id" :step="step" :data="data" :execution="execution" :name-of="nameOf" @mark="request" @edit="editing = $event" />
      </section>

      <section class="plan-run-part">
        <h3>{{ i18n.t('plan.run.now') }}</h3>
        <p v-if="!due.length" class="bp-note">{{ laterBuys.length ? i18n.t('plan.run.waitBuy', { at: clock(laterBuys[0]!.start) }) : i18n.t(board.doing.length ? 'plan.run.waitDoing' : 'plan.run.nothing') }}</p>
        <div v-if="grouped" class="plan-run-group">
          <div class="plan-run-group-head">
            <button type="button" class="plan-run-fold" :aria-expanded="openBuys" @click="openBuys = !openBuys">
              <span aria-hidden="true">{{ openBuys ? '▾' : '▸' }}</span> {{ i18n.t('plan.run.buyAll', { n: buying.length }) }}
              <PriceText v-if="Number.isFinite(buyCost)" inline compact :value="buyCost" />
            </button>
            <n-button size="small" type="primary" @click="request(buying.map((step) => step.id), 'done')">{{ i18n.t('plan.run.act.buyAll') }}</n-button>
          </div>
          <template v-if="openBuys">
            <PlanRunStep v-for="step in buying" :key="step.id" :step="step" :data="data" :execution="execution" :name-of="nameOf" @mark="request" @edit="editing = $event" />
          </template>
        </div>
        <PlanRunStep v-for="step in single" :key="step.id" :step="step" :data="data" :execution="execution" :name-of="nameOf" @mark="request" @edit="editing = $event" />
      </section>

      <section v-if="board.blocked.length || laterBuys.length" class="plan-run-part">
        <button type="button" class="plan-run-fold" :aria-expanded="openLater" @click="openLater = !openLater">
          <span aria-hidden="true">{{ openLater ? '▾' : '▸' }}</span> {{ i18n.t('plan.run.blocked', { n: board.blocked.length + laterBuys.length }) }}
        </button>
        <template v-if="openLater">
          <PlanRunStep v-for="step in laterBuys" :key="step.id" :step="step" :data="data" :execution="execution" :name-of="nameOf" @mark="request" @edit="editing = $event" />
          <PlanRunStep
            v-for="{ step, state } in board.blocked"
            :key="step.id"
            :step="step"
            :state="state"
            :data="data"
            :execution="execution"
            :name-of="nameOf"
            @mark="request"
            @edit="editing = $event"
          />
        </template>
      </section>
    </template>

    <section v-if="board.done.length" class="plan-run-part">
      <button type="button" class="plan-run-fold" :aria-expanded="openDone" @click="openDone = !openDone">
        <span aria-hidden="true">{{ openDone ? '▾' : '▸' }}</span> {{ i18n.t('plan.run.done', { n: board.done.length }) }}
      </button>
      <template v-if="openDone">
        <PlanRunStep v-for="step in board.done" :key="step.id" :step="step" :data="data" :execution="execution" :name-of="nameOf" @mark="request" @edit="editing = $event" />
      </template>
    </section>

    <p v-if="!run.finishedAt" class="bp-note">
      <AuthHint
        v-for="row in crew.authNeeds('jobs')"
        :key="row.characterId"
        v-bind="row"
        :reason="i18n.t('industry.auth.jobs')"
        :redirect="REDIRECT"
      />
      <template v-if="crew.scopedIds('jobs').length">
        {{ i18n.t('plan.run.auto') }}
        <template v-if="updated">{{ i18n.t('plan.run.readAt', { time: clock(updated) }) }}</template>
        <template v-if="synced">{{ ' ' }}{{ i18n.t('plan.run.synced', { n: synced }) }}</template>
      </template>
      <template v-else>{{ i18n.t('plan.run.manual') }}</template>
    </p>

    <n-modal :show="!!asking" preset="card" :title="i18n.t('plan.run.before.title')" style="width: min(520px, 96vw)" @update:show="asking = undefined">
      <div v-if="asking" class="bp-body">
        <p class="bp-note">{{ i18n.t('plan.run.before.text', { n: asking.before.length }) }}</p>
        <ul class="bp-list plan-run-before">
          <li v-for="step in asking.before" :key="step.id">{{ titleOf(step) }}</li>
        </ul>
        <div class="bp-row">
          <n-button type="primary" size="small" @click="confirm">{{ i18n.t('plan.run.before.yes') }}</n-button>
          <n-button size="small" @click="asking = undefined">{{ i18n.t('plan.run.cancel') }}</n-button>
        </div>
      </div>
    </n-modal>
    <PlanRunActual v-if="editingStep" :key="editingStep.id" :step="editingStep" :execution="execution" :name-of="nameOf" :title="titleOf(editingStep)" :now="now" @close="editing = undefined" />
    <PlanReplan v-if="preview" :preview="preview" :execution="execution" :name-of="nameOf" :clock="clock" />
  </section>
</template>

<style scoped>
.plan-run-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2) var(--s3);
}
.plan-run-space {
  flex: 1;
}
.plan-run-stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: var(--s2) var(--s4);
  margin: 0;
}
.plan-run-stats dt {
  font-size: var(--t-sm);
  color: var(--muted);
}
.plan-run-stats dd {
  margin: 0;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.plan-run-stats small {
  font-size: var(--t-sm);
}
.is-good {
  color: var(--ok);
}
.is-bad {
  color: var(--warn);
}
.plan-run-act {
  margin-top: var(--s2);
}
.plan-run-part {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.plan-run-part h3 {
  margin-bottom: var(--s1);
}
.plan-run-group {
  border-bottom: 1px solid var(--line);
}
.plan-run-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
  padding: var(--s2) 0;
}
.plan-run-fold {
  display: inline-flex;
  flex-wrap: wrap;
  gap: var(--s2);
  align-self: flex-start;
  padding: var(--s1) 0;
  border: 0;
  background: none;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.plan-run-before {
  max-height: 40vh;
  overflow-y: auto;
}
</style>
