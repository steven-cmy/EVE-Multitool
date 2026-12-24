import { useI18n } from 'vue-i18n';
import type { SavedPlan } from '@/modules/industry/domain/plan/plans';
import { usePlanStore } from '@/modules/industry/store/PlanStore';

/** 计划在列表里叫什么；没起名字的按产物显示 */
export function usePlanTitle(nameOf: (typeID: number) => string) {
  const i18n = useI18n();
  const store = usePlanStore();
  return (entry: SavedPlan): string => {
    if (entry.name) return entry.name;
    const targets = entry.id === store.activeId ? store.state.targets : entry.state.targets;
    const first = targets[0];
    if (!first) return i18n.t('plan.saved.untitled');
    const title = `${nameOf(first.typeID)} × ${i18n.n(first.quantity)}`;
    return targets.length > 1 ? i18n.t('plan.saved.more', { name: title, count: targets.length }) : title;
  };
}
