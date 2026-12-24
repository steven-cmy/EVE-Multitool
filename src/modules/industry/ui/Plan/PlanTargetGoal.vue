<script setup lang="ts">
/** 一种成品的优先级和要求完工的时间；赶不上时写晚多久、卡在哪一步 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { PRIORITIES, priorityOf, type Priority, type TargetGoal, type TargetTiming } from '@/modules/industry/domain/plan/deadline';
import { formatJobDuration } from '@/modules/industry/ui/format';

const props = defineProps<{
  goal?: TargetGoal;
  timing?: TargetTiming;
  /** 只有一种成品时，优先级没有意义 */
  ranked: boolean;
  name: string;
  clock: (at: number) => string;
  stepName: (timing: TargetTiming) => string;
}>();
const emit = defineEmits<{ change: [patch: Partial<TargetGoal>] }>();
const i18n = useI18n();

const options = computed(() => PRIORITIES.map((value) => ({ value, label: i18n.t(`plan.goal.priorities.${value}`) })));
const setPriority = (value: Priority) => emit('change', { priority: value === 'normal' ? undefined : value });
/** 过去的日子不能选 */
const past = (at: number) => at < new Date().setHours(0, 0, 0, 0);
const blocked = computed(() => {
  const { timing } = props;
  if (!timing?.blocker) return '';
  const { kind, seconds, pool } = timing.blocker;
  return i18n.t(`plan.goal.block.${kind}`, { step: props.stepName(timing), pool: pool ? i18n.t(`plan.crew.pool.${pool}`) : '', time: formatJobDuration(seconds) });
});
</script>

<template>
  <div class="plan-goal">
    <label v-if="ranked">
      <span>{{ i18n.t('plan.goal.priority') }}</span>
      <n-select :value="priorityOf(goal)" :options="options" size="tiny" class="plan-goal-priority" :aria-label="`${i18n.t('plan.goal.priority')} · ${name}`" @update:value="setPriority" />
    </label>
    <label>
      <span>{{ i18n.t('plan.goal.due') }}</span>
      <n-date-picker
        :value="goal?.due ?? null"
        type="datetime"
        size="tiny"
        format="yyyy-MM-dd HH:mm"
        clearable
        class="plan-goal-due"
        :is-date-disabled="past"
        :placeholder="i18n.t('plan.goal.none')"
        :input-props="{ 'aria-label': `${i18n.t('plan.goal.due')} · ${name}` }"
        @update:value="(due: number | null) => emit('change', { due: due ?? undefined })"
      />
    </label>
    <span class="plan-goal-finish">
      <template v-if="timing?.done && !timing.late">{{ i18n.t('plan.goal.done') }}</template>
      <template v-else>{{ i18n.t('plan.goal.finish') }} <span class="busy-num"><span class="num">{{ timing?.finish === undefined ? '—' : clock(timing.finish) }}</span></span></template>
    </span>
    <p v-if="timing?.late || timing?.blocker" class="plan-goal-late bp-warn" role="status">
      <span v-if="timing.late">⚠ {{ i18n.t('plan.goal.late', { time: formatJobDuration(timing.late) }) }}</span>
      <span>{{ blocked }}</span>
    </p>
  </div>
</template>

<style scoped>
.plan-goal {
  display: flex;
  flex: 1 1 100%;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s1) var(--s3);
  font-size: var(--t-xs);
  color: var(--muted);
}
.plan-goal label {
  display: inline-flex;
  align-items: center;
  gap: var(--s1);
  white-space: nowrap;
}
.plan-goal-priority {
  width: 84px;
}
.plan-goal-due {
  width: 176px;
}
.plan-goal-finish {
  white-space: nowrap;
}
.plan-goal-late {
  display: flex;
  flex: 1 1 100%;
  flex-wrap: wrap;
  gap: 0 var(--s2);
  margin: 0;
}
</style>
