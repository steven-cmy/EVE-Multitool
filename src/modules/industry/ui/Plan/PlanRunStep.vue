<script setup lang="ts">
/** 一个步骤：是什么、什么时候、在等什么，和能点的按钮 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { gotOf, outputOf, partial, progressOf, resetStep, type RunStep, type StepState } from '@/modules/industry/domain/plan/run';
import type { PlanExecution } from '@/modules/industry/store/usePlanRun';
import type { usePlan } from '@/modules/industry/store/usePlan';
import { formatJobDuration } from '@/modules/industry/ui/format';
import PriceText from '@/shared/price/PriceText.vue';
import { useStepText } from './useStepText';

const props = defineProps<{ step: RunStep; state?: StepState; data: ReturnType<typeof usePlan>; execution: PlanExecution; nameOf: (typeID: number) => string }>();
const emit = defineEmits<{ mark: [ids: string[], status: 'doing' | 'done']; edit: [id: string] }>();
const i18n = useI18n();
const { titleOf, clock, count } = useStepText(props.data, props.nameOf);

const member = computed(() => {
  const members = props.data.members.value;
  return members.length > 1 ? members.find((entry) => entry.id === props.step.job?.memberId)?.name : undefined;
});
const left = computed(() => ((props.step.dueAt ?? props.step.end) - props.execution.now.value) / 1000);
const length = computed(() => (props.step.end - props.step.start) / 1000);
/** 等的步骤太多时只写前两个 */
const waiting = computed(() => {
  const ids = props.state?.waiting ?? [];
  const names = ids.slice(0, 2).map((id) => titleOf(props.execution.run.value!.steps.find((step) => step.id === id)!));
  return ids.length > 2 ? i18n.t('plan.run.waitMore', { names: names.join(', '), n: ids.length }) : names.join(', ');
});
const missing = computed(() => (props.state?.missing ?? []).map((flow) => `${props.nameOf(flow.typeID)} × ${count(flow.quantity)}`).join(', '));
const part = computed(() => {
  if (!partial(props.step) || props.step.status !== 'doing' || progressOf(props.step) === 0) return undefined;
  const flow = outputOf(props.step)[0]!;
  return `${count(gotOf(props.step, flow.typeID))} / ${count(flow.quantity)}`;
});
/** 做完的显示实际花了或收了多少，没做的显示计划 */
const money = computed(() => {
  const { step } = props;
  const done = step.status === 'done';
  return step.kind === 'sell' ? ((done ? step.earned : undefined) ?? step.income) : ((done ? step.paid : undefined) ?? step.cost);
});
const verb = computed(() => (props.step.leg ? 'haul' : props.step.job ? 'job' : props.step.self ? 'self' : props.step.kind));
const canBegin = computed(() => props.step.status === 'todo' && !partial(props.step) && props.step.kind !== 'refine');
/** 分批采购时，还没到买的时候 */
const later = computed(() => props.step.status === 'todo' && props.step.start - props.execution.now.value > 3_600_000);
const reset = () => props.execution.update((run) => resetStep(run, props.step.id));
</script>

<template>
  <div class="run-step" :class="`is-${step.status}`">
    <div class="run-step-text">
      <strong>{{ titleOf(step) }}</strong>
      <span class="bp-note run-step-facts">
        <span v-if="step.leg">{{ i18n.t(`plan.freight.mode.${step.leg.mode}`) }}</span>
        <span v-if="later">{{ i18n.t('plan.run.plannedAt', { at: clock(step.start) }) }}</span>
        <span v-if="member">{{ member }}</span>
        <span v-if="step.status === 'doing' && !partial(step)">{{
          left > 0 ? i18n.t('plan.run.dueIn', { time: formatJobDuration(left), at: clock(step.dueAt ?? step.end) }) : i18n.t(step.job ? 'plan.run.dueJob' : 'plan.run.dueHaul')
        }}</span>
        <span v-else-if="step.status !== 'done' && length > 0">{{ i18n.t('plan.run.takes', { time: formatJobDuration(length) }) }}</span>
        <span v-if="step.status === 'done' && step.doneAt">{{ clock(step.doneAt) }}</span>
        <span v-if="part">{{ part }}</span>
        <PriceText v-if="money !== undefined && Number.isFinite(money)" inline compact :value="money" />
        <span v-if="step.jobIds">{{ i18n.t('plan.run.linked') }}</span>
        <span v-if="step.issue" class="is-warn">⚠ {{ i18n.t(`plan.run.issue.${step.issue}`) }}</span>
      </span>
      <span v-if="waiting" class="bp-note">{{ i18n.t('plan.run.waiting', { names: waiting }) }}</span>
      <span v-if="missing" class="bp-note is-warn">⚠ {{ i18n.t('plan.run.missing', { names: missing }) }}</span>
    </div>
    <div class="run-step-acts">
      <template v-if="step.status !== 'done'">
        <n-button v-if="canBegin" size="small" :type="state ? 'default' : 'primary'" @click="emit('mark', [step.id], 'doing')">{{ i18n.t(`plan.run.act.start.${verb}`) }}</n-button>
        <n-button v-if="!canBegin || !state" size="small" :type="canBegin || state ? 'default' : 'primary'" @click="emit('mark', [step.id], 'done')">{{ i18n.t(`plan.run.act.done.${verb}`) }}</n-button>
      </template>
      <n-button v-if="!state" size="small" quaternary @click="emit('edit', step.id)">{{ i18n.t('plan.run.act.edit') }}</n-button>
      <n-button v-if="step.status !== 'todo'" size="small" quaternary @click="reset">{{ i18n.t('plan.run.act.reset') }}</n-button>
    </div>
  </div>
</template>

<style scoped>
.run-step {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--s2) var(--s4);
  padding: var(--s2) 0;
  border-bottom: 1px solid var(--line);
}
.run-step-text {
  display: flex;
  flex: 1 1 260px;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.run-step-text strong {
  font-weight: 500;
  overflow-wrap: anywhere;
}
.run-step-facts {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s3);
  font-variant-numeric: tabular-nums;
}
.is-warn {
  color: var(--warn);
}
.run-step.is-done strong {
  color: var(--muted);
}
.run-step-acts {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}
</style>
