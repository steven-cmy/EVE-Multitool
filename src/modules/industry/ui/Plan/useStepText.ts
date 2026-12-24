import { useI18n } from 'vue-i18n';
import type { RunStep } from '@/modules/industry/domain/plan/run';
import type { usePlan } from '@/modules/industry/store/usePlan';

/** 执行步骤的文字：叫什么、几点 */
export function useStepText(data: ReturnType<typeof usePlan>, nameOf: (typeID: number) => string) {
  const i18n = useI18n();
  /** 数量按整数显示；发明用掉的期望值向上取整 */
  const count = (quantity: number) => Math.ceil(quantity - 1e-6).toLocaleString(i18n.locale.value);
  const titleOf = (step: RunStep): string => {
    if (step.leg) {
      const first = step.gives[0]!;
      const what = step.gives.length === 1 ? `${nameOf(first.typeID)} × ${count(first.quantity)}` : i18n.t('plan.freight.items', { n: step.gives.length });
      return i18n.t('plan.run.name.haul', { what, from: data.freightData.systemName(step.leg.from), to: data.freightData.systemName(step.leg.to) });
    }
    if (step.job) return i18n.t('plan.run.name.job', { activity: i18n.t(`plan.activity.${step.job.kind}`), name: nameOf(step.job.typeID), runs: count(step.job.runs) });
    const flow = (step.kind === 'sell' ? step.takes : step.gives)[0]!;
    return i18n.t(`plan.run.name.${step.self ? 'self' : step.kind}`, { name: nameOf(flow.typeID), n: count(flow.quantity) });
  };
  const clock = (at: number) =>
    new Date(at).toLocaleString(i18n.locale.value, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return { titleOf, clock, count };
}
