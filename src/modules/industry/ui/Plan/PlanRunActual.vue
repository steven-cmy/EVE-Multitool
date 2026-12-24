<script setup lang="ts">
/** 填一个步骤的实际情况：结果、数量、花费；没送到、晚到、没成功也在这里填 */
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import IskInput from '@/shared/price/IskInput.vue';
import { delayStep, finishStep, gotOf, outputOf, partial, recordPart, type RunStep } from '@/modules/industry/domain/plan/run';
import type { PlanExecution } from '@/modules/industry/store/usePlanRun';

const props = defineProps<{ step: RunStep; execution: PlanExecution; nameOf: (typeID: number) => string; title: string; now: number }>();
const emit = defineEmits<{ close: [] }>();
const i18n = useI18n();

type Outcome = 'done' | 'lost' | 'late' | 'failed';
const pieces = partial(props.step);
const selling = props.step.kind === 'sell';
const courier = props.step.leg?.mode === 'courier';
const outcomes: Outcome[] = pieces || props.step.kind === 'refine' ? [] : props.step.leg ? ['done', 'lost', 'late'] : props.step.kind === 'planet' ? ['done', 'late'] : ['done', 'failed', 'late'];
const outcome = ref<Outcome>(outcomes.find((entry) => entry === props.step.issue) ?? 'done');
const flows = outputOf(props.step);

const amounts = (of: (typeID: number, quantity: number) => number): Record<number, number | null> =>
  Object.fromEntries(flows.map((flow) => [flow.typeID, of(flow.typeID, flow.quantity)]));
const planned = () => amounts((_, quantity) => Math.round(quantity * 100) / 100);
/** 输入框里不留算出来的一长串小数 */
const cents = (value: number | null | undefined) => (value === undefined || value === null ? null : Math.round(value * 100) / 100);
const got = ref(props.step.got ? amounts((typeID) => gotOf(props.step, typeID)) : planned());
const paid = ref<number | null>(cents(props.step.paid ?? props.step.cost));
const earned = ref<number | null>(cents(props.step.earned ?? (selling ? props.step.income : undefined)));
/** 填的金额看不懂：先不让保存，免得存成别的数 */
const unread = ref({ paid: false, earned: false });
const due = ref(Math.max(props.step.dueAt ?? props.step.end, props.now));

/** 换了结果，数量和钱换成那种情况的默认值 */
const choose = (value: Outcome) => {
  outcome.value = value;
  unread.value = { paid: false, earned: false };
  got.value = value === 'lost' || value === 'failed' ? amounts(() => 0) : planned();
  paid.value = value === 'lost' && courier ? 0 : cents(props.step.cost);
  earned.value = value === 'lost' && courier ? cents(props.step.leg?.collateral) : null;
};
const save = () => {
  const actual = {
    got: Object.fromEntries(flows.map((flow) => [flow.typeID, got.value[flow.typeID] ?? 0])),
    paid: selling ? undefined : (paid.value ?? undefined),
    earned: earned.value ?? undefined,
  };
  props.execution.update((run, at) => {
    const { id, doneAt } = props.step;
    if (pieces) return recordPart(run, id, doneAt ?? at, actual);
    if (outcome.value === 'late') return delayStep(run, id, due.value);
    return finishStep(run, id, doneAt ?? at, { ...actual, issue: outcome.value === 'done' ? undefined : outcome.value });
  });
  emit('close');
};
</script>

<template>
  <n-modal show preset="card" :title="title" style="width: min(560px, 96vw)" @update:show="emit('close')">
    <div class="bp-body">
      <n-radio-group v-if="outcomes.length" :value="outcome" size="small" :aria-label="i18n.t('plan.run.actual.outcome')" @update:value="choose">
        <n-radio-button v-for="name in outcomes" :key="name" :value="name">{{ i18n.t(`plan.run.actual.${step.leg ? 'haul' : 'job'}.${name}`) }}</n-radio-button>
      </n-radio-group>

      <label v-if="outcome === 'late'" class="bp-field">
        <span>{{ i18n.t('plan.run.actual.due') }}</span>
        <n-date-picker v-model:value="due" type="datetime" size="small" />
      </label>
      <template v-else>
        <p v-if="pieces" class="bp-note">{{ i18n.t('plan.run.actual.partNote') }}</p>
        <div class="actual-list">
          <label v-for="flow in flows" :key="flow.typeID" class="actual-row">
            <span>{{ nameOf(flow.typeID) }}</span>
            <n-input-number v-model:value="got[flow.typeID]" :min="0" size="small" style="width: 150px" />
            <small class="bp-note">{{ i18n.t('plan.run.actual.planned', { n: flow.quantity.toLocaleString(i18n.locale.value, { maximumFractionDigits: 2 }) }) }}</small>
          </label>
        </div>
        <div class="bp-row">
          <label v-if="!selling" class="bp-field">
            <span>{{ i18n.t('plan.run.actual.paid') }}</span>
            <IskInput v-model:value="paid" style="width: 190px" @invalid="(value) => (unread.paid = value)" />
          </label>
          <label v-if="selling || (outcome === 'lost' && courier)" class="bp-field">
            <span>{{ i18n.t(selling ? 'plan.run.actual.earned' : 'plan.run.actual.collateral') }}</span>
            <IskInput v-model:value="earned" style="width: 190px" @invalid="(value) => (unread.earned = value)" />
          </label>
        </div>
        <p v-if="outcome === 'lost' && courier" class="bp-note">{{ i18n.t('plan.run.actual.refund') }}</p>
      </template>
      <div class="bp-row">
        <n-button type="primary" size="small" :disabled="unread.paid || unread.earned" @click="save">{{ i18n.t('plan.run.actual.save') }}</n-button>
        <n-button size="small" @click="emit('close')">{{ i18n.t('plan.run.cancel') }}</n-button>
      </div>
    </div>
  </n-modal>
</template>

<style scoped>
.actual-list {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  max-height: 45vh;
  overflow-y: auto;
}
.actual-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0 var(--s3);
  align-items: center;
}
.actual-row small {
  grid-column: 2;
}
</style>
