<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { formatJobDuration } from '@/modules/industry/ui/format';
import PriceText from '@/shared/price/PriceText.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import type { AssignResult, CrewMember } from '@/modules/industry/domain/plan/assign';
import { jobItem, type ResolvedPlan } from '@/modules/industry/domain/plan/resolve';

const props = defineProps<{
  plan: ResolvedPlan;
  nameOf: (typeID: number) => string;
  assignment?: AssignResult;
  members: CrewMember[];
  /** 手动指定：任务 key → 角色 id */
  manual: Record<string, string>;
}>();
const emit = defineEmits<{ assign: [key: string, memberId: string | undefined]; clear: [] }>();
const i18n = useI18n();
const kindOrder = { reaction: 0, copying: 1, invention: 2, manufacturing: 3 } as const;
/** 先做的在前：反应 → 拷贝 → 发明 → 制造；同类里下层（拓扑序靠后）的在前 */
const rows = computed(() => {
  const depth = new Map(props.plan.order.map((typeID, index) => [typeID, index]));
  return [...props.plan.jobs].sort(
    (a, b) =>
      kindOrder[a.kind] - kindOrder[b.kind] || (depth.get(b.typeID) ?? 0) - (depth.get(a.typeID) ?? 0) || a.key.localeCompare(b.key),
  );
});
/** 旗舰这类计划有上千个任务，一次全画出来页面会卡，先画前面的 */
const PAGE = 100;
const limit = ref(PAGE);
watch(() => props.plan.targets.map((target) => target.typeID).join(), () => (limit.value = PAGE));
const shown = computed(() => rows.value.slice(0, limit.value));
const AUTO = '';
const options = computed(() => [
  { value: AUTO, label: i18n.t('plan.crew.auto') },
  ...props.members.map((member) => ({ value: member.id, label: member.name })),
]);
const nameOfMember = (id: string | undefined) => props.members.find((member) => member.id === id)?.name ?? '—';
const manualCount = computed(() => Object.keys(props.manual).length);
const multi = computed(() => props.members.length > 1);
</script>

<template>
  <p v-if="rows.length && assignment" class="bp-note plan-jobs-total">
    {{ i18n.t('plan.jobs.total', { jobs: assignment.jobCount, rounds: assignment.rounds, finish: formatJobDuration(assignment.makespan) }) }}
  </p>
  <div v-if="multi && manualCount" class="bp-row">
    <n-button size="tiny" quaternary @click="emit('clear')">{{ i18n.t('plan.crew.clearManual', { n: manualCount }) }}</n-button>
  </div>
  <div class="bp-table-wrap">
    <table class="bp-table">
      <thead>
        <tr>
          <th>{{ i18n.t('plan.jobs.activity') }}</th>
          <th>{{ i18n.t('plan.jobs.product') }}</th>
          <th class="num">{{ i18n.t('plan.jobs.runs') }}</th>
          <th>{{ i18n.t('plan.jobs.member') }}</th>
          <th class="num">{{ i18n.t('plan.jobs.time') }}</th>
          <th class="num">{{ i18n.t('plan.jobs.fee') }}</th>
          <th class="num">{{ i18n.t('plan.jobs.window') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="job in shown" :key="job.key" :class="{ 'plan-job-unassigned': assignment && !assignment.assignments.get(job.key)?.memberId }">
          <td>{{ i18n.t(`plan.activity.${job.kind}`) }}</td>
          <td><TypeLabel :type-id="jobItem(job)" :name="nameOf(jobItem(job))" :icon="false" /></td>
          <td class="num">{{ job.runs.toLocaleString() }}</td>
          <td class="plan-job-member">
            <n-select
              v-if="multi"
              :value="manual[job.key] ?? AUTO"
              :options="options"
              size="tiny"
              style="min-width: 130px"
              :aria-label="i18n.t('plan.jobs.member')"
              @update:value="(v: string) => emit('assign', job.key, v === AUTO ? undefined : v)"
            />
            <template v-if="multi && assignment?.assignments.get(job.key)?.memberId && !manual[job.key]">
              <small class="bp-note"> → {{ nameOfMember(assignment.assignments.get(job.key)!.memberId) }}</small>
            </template>
            <template v-else-if="!multi">{{ nameOfMember(assignment?.assignments.get(job.key)?.memberId) }}</template>
            <small v-if="assignment && !assignment.assignments.get(job.key)?.memberId" class="bp-warn">{{ i18n.t('plan.jobs.unassigned') }}</small>
          </td>
          <td class="num">{{ formatJobDuration(assignment?.assignments.get(job.key)?.memberId ? assignment.assignments.get(job.key)!.seconds : job.seconds) }}</td>
          <td class="num"><PriceText :value="Math.round(assignment?.assignments.get(job.key)?.memberId ? assignment.assignments.get(job.key)!.cost : job.cost)" /></td>
          <td class="num plan-job-window">
            <template v-if="assignment?.assignments.get(job.key)?.memberId">
              {{ formatJobDuration(assignment.assignments.get(job.key)!.start) }} → {{ formatJobDuration(assignment.assignments.get(job.key)!.end) }}
            </template>
            <template v-else>—</template>
          </td>
        </tr>
        <tr v-if="rows.length === 0">
          <td colspan="7" class="bp-note">{{ i18n.t('plan.jobs.empty') }}</td>
        </tr>
      </tbody>
    </table>
  </div>
  <n-button v-if="rows.length > shown.length" size="small" quaternary @click="limit += PAGE">{{ i18n.t('plan.jobs.more', { n: rows.length - shown.length }) }}</n-button>
  <p v-if="rows.length" class="bp-note">{{ $t('help.calc') }}<HelpHint :label="$t('help.calc')">{{ i18n.t('plan.jobs.note') }}</HelpHint></p>
</template>

<style scoped>
.plan-job-window {
  white-space: nowrap;
  color: var(--muted);
}
.plan-job-unassigned td {
  background: color-mix(in srgb, var(--danger) 8%, transparent);
}
</style>
