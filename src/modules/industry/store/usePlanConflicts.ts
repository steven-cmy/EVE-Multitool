import { computed, ref, watch } from 'vue';
import { packUses, slotConflicts, slotUses, unpackUses } from '@/modules/industry/domain/plan/conflicts';
import { usePlanStore } from '@/modules/industry/store/PlanStore';
import type { usePlan } from '@/modules/industry/store/usePlan';

/** 和别的计划抢槽位：正在执行的都算，没开始执行的由用户选 */
export function usePlanConflicts(data: ReturnType<typeof usePlan>) {
  const store = usePlanStore();
  const others = computed(() => store.plans.filter((entry) => entry.id !== store.activeId && entry.state.targets.length > 0));
  const running = computed(() => others.value.filter((entry) => entry.state.run && !entry.state.run.finishedAt));
  const drafts = computed(() => others.value.filter((entry) => !entry.state.run));
  /** 用户选来一起比较的、没开始执行的计划 */
  const picked = ref<string[]>([]);
  watch(
    () => store.activeId,
    () => (picked.value = []),
  );
  const chosen = computed(() => drafts.value.filter((entry) => picked.value.includes(entry.id)));
  /** 换了计划、还没算完时，不拿上一份的结果来比 */
  const timings = computed(() => (data.planId.value === store.activeId ? data.timings.value : undefined));

  const conflicts = computed(() => {
    const mine = timings.value;
    if (!mine || (!running.value.length && !chosen.value.length)) return [];
    const { now } = mine;
    const members = data.members.value;
    const read = new Set(members.flatMap((member) => member.running.map((job) => job.jobId)));
    return slotConflicts({
      mine: mine.uses,
      members,
      running: members.flatMap((member) => member.running.map((job) => ({ memberId: member.id, pool: job.pool, start: now, end: now + job.remainingSeconds * 1000 }))),
      others: [
        ...running.value.map((entry) => ({ planId: entry.id, uses: slotUses(entry.state.run!, now, (step) => !step.jobIds?.some((id) => read.has(id))) })),
        ...chosen.value.map((entry) => ({ planId: entry.id, uses: unpackUses(entry.uses ?? [], now) })),
      ],
    });
  });

  // 规划时记下排出来的结果，打开别的计划时才有得比
  watch(
    [timings, () => !!store.state.run],
    ([mine, started]) => {
      if (started) void store.setUses(store.activeId, undefined);
      else if (mine && !data.busy.value) void store.setUses(store.activeId, packUses(mine.uses, mine.now));
    },
    { immediate: true },
  );

  return { running, drafts, picked, chosen, conflicts };
}
export type PlanConflictsData = ReturnType<typeof usePlanConflicts>;
