import { computed, ref, shallowRef, watch } from 'vue';
import { usePlanStore } from '@/modules/industry/store/PlanStore';
import type { usePlan } from '@/modules/industry/store/usePlan';
import {
  boardOf,
  finishStep,
  ignoreJobs,
  openBefore,
  openIssues,
  projectTimes,
  settle,
  shortages,
  startStep,
  type PlanRun,
  type RunStep,
} from '@/modules/industry/domain/plan/run';
import { leftoversOf, runTotals } from '@/modules/industry/domain/plan/runStock';
import { acceptMatch, matchJobs, type MatchSuggestion } from '@/modules/industry/domain/plan/runMatch';
import { diffRuns, replaceOpen, startRun, type RunDiff } from '@/modules/industry/domain/plan/runSteps';

/** 工业任务的官方缓存是 5 分钟，再快也读不到新的 */
const REFRESH_MS = 5 * 60 * 1000;

/** 执行中的计划：现在能做什么、更新进度、跟着游戏里的任务走、重排剩下的 */
export function usePlanRun(data: ReturnType<typeof usePlan>) {
  const store = usePlanStore();
  const { run, now, crew } = data;
  const board = computed(() => (run.value ? boardOf(run.value) : undefined));
  const times = computed(() => (run.value ? projectTimes(run.value, now.value) : new Map<string, { start: number; end: number }>()));
  const totals = computed(() => (run.value ? runTotals(run.value, now.value) : undefined));
  const issues = computed(() => (run.value ? openIssues(run.value) : []));
  /** 有步骤缺东西，又没有别的步骤会送来 */
  const stuck = computed(() => (run.value && !run.value.finishedAt ? [...shortages(run.value).keys()] : []));
  /** 目标数量改过，步骤还是按原来的 */
  const drifted = computed(() => {
    if (!run.value || run.value.finishedAt) return false;
    const planned = new Map<number, number>();
    for (const step of run.value.steps) {
      if (step.kind !== 'sell') continue;
      const flow = step.takes[0]!;
      planned.set(flow.typeID, (planned.get(flow.typeID) ?? 0) + (step.status === 'done' ? (step.got?.[flow.typeID] ?? flow.quantity) : flow.quantity));
    }
    const goals = store.state.targets;
    return goals.length !== planned.size || goals.some((goal) => Math.abs((planned.get(goal.typeID) ?? 0) - goal.quantity) > 1e-6);
  });

  const canStart = computed(() => !run.value && !data.busy.value && store.state.targets.length > 0 && !!data.plan.value && !!data.assignment.value && !data.pricesLoading.value);
  const start = () => {
    const fresh = data.freshSteps();
    if (!fresh || !data.plan.value) return;
    data.now.value = fresh.now;
    store.beginRun(startRun(fresh.steps, data.plan.value, fresh.sites, fresh.links, fresh.now, data.pile.value));
  };
  const stop = () => store.endRun();
  /** 做完以后剩下的东西 */
  const leftovers = computed(() => (run.value?.finishedAt ? leftoversOf(run.value) : []));
  const update = (change: (run: PlanRun, at: number) => PlanRun) => {
    if (!run.value) return;
    const at = Date.now();
    now.value = at;
    store.setRun(change(run.value, at));
  };
  const before = (id: string): RunStep[] => (run.value ? openBefore(run.value, id) : []);
  /** 标成开始或完成；前面没做完的一起标成完成 */
  const mark = (ids: readonly string[], status: 'doing' | 'done') =>
    update((current, at) => {
      let next = current;
      for (const id of ids) {
        for (const step of openBefore(next, id)) next = finishStep(next, step.id, at);
        next = status === 'done' ? finishStep(next, id, at) : startStep(next, id, at);
      }
      return next;
    });
  const dismiss = () => update((current) => ({ ...current, steps: settle(current.steps) }));

  // ---- 重排：先看对比，确认了才换 ----
  const preview = shallowRef<{ next: PlanRun; diff: RunDiff; basis: 'now' | 'plan' }>();
  const replan = () => {
    const fresh = data.freshSteps();
    if (!run.value || !fresh) return;
    const next = replaceOpen(run.value, fresh.steps, fresh.sites, fresh.links, fresh.now);
    const diff = diffRuns(run.value, next, fresh.now);
    // 现在的步骤已经做不下去时，它的花费和利润没有意义，改和原计划比
    if (!stuck.value.length) preview.value = { next, diff, basis: 'now' };
    else {
      const { finish, cost = Number.NaN, income = Number.NaN } = run.value.baseline;
      preview.value = { next, diff: { ...diff, before: { ...diff.before, finish, cost, income, profit: income - cost } }, basis: 'plan' };
    }
  };
  const adopt = () => {
    if (preview.value) store.setRun(preview.value.next);
    preview.value = undefined;
  };
  const closePreview = () => (preview.value = undefined);
  const undo = () => {
    const last = run.value?.previous;
    if (last && run.value) store.setRun({ ...run.value, ...last, previous: undefined });
  };
  // 对比打开时进度又变了，按新的重算
  watch(run, () => preview.value && replan());
  watch(
    () => store.activeId,
    () => (preview.value = undefined),
  );

  // ---- 游戏里的工业任务 ----
  const synced = ref(0);
  /** 别的计划已经对上的任务不再用 */
  const rows = computed(() => {
    const used = new Set(store.plans.flatMap((entry) => (entry.id === store.activeId ? [] : (entry.state.run?.steps.flatMap((step) => step.jobIds ?? []) ?? []))));
    return crew.jobRows.value.filter((row) => !used.has(row.job_id));
  });
  watch(
    [rows, run],
    ([list, current]) => {
      if (!current || current.finishedAt || !list.length) return;
      const result = matchJobs(current, list, Date.now());
      if (!result.updated.length) return;
      synced.value += result.updated.length;
      store.setRun(result.run);
    },
    { immediate: true },
  );
  const suggestions = computed(() => (run.value && !run.value.finishedAt ? matchJobs(run.value, rows.value, now.value).suggestions : []));
  const accept = (entry: MatchSuggestion) => update((current, at) => acceptMatch(current, entry, at));
  const ignore = (entry: MatchSuggestion) => update((current) => ignoreJobs(current, [entry.row.job_id]));
  let asked = 0;
  watch(
    [now, () => crew.scopedIds('jobs').join()],
    ([at, ids]) => {
      if (!run.value || run.value.finishedAt || !ids || document.hidden || at - asked < REFRESH_MS || crew.waitMs('jobs') > 0) return;
      asked = at;
      void crew.refreshJobs();
    },
    { immediate: true },
  );

  return {
    run,
    now,
    board,
    times,
    totals,
    issues,
    stuck,
    drifted,
    canStart,
    start,
    stop,
    leftovers,
    update,
    before,
    mark,
    dismiss,
    preview,
    replan,
    adopt,
    closePreview,
    undo,
    synced,
    suggestions,
    accept,
    ignore,
  };
}

export type PlanExecution = ReturnType<typeof usePlanRun>;
