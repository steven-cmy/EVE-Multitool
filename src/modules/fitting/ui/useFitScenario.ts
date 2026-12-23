import { computed } from 'vue';
import type { Fit as EsfFit } from '@eveshipfit/dogma-engine';
import type { useFitBase } from '@/modules/fitting/ui/useFitBase';
import type { useFitEdit } from '@/modules/fitting/ui/useFitEdit';
import type { GraphSettings } from '@/modules/fitting/domain/graphSettings';
import {
  scenarioOf,
  withoutScenario,
  withScenario,
  type FitBoost,
  type Scenario,
} from '@/modules/fitting/domain/scenario';

/** 指挥脉冲波（要装弹药才有加成）和泰坦的现象发生器 */
const COMMAND_BURST_GROUP = 1770;
const PHENOMENA_GENERATOR_GROUP = 1815;

/** 能当加成来源、目标等用的一套装配 */
export interface FitSource {
  key: string;
  name: string;
  shipTypeID: number;
  fit: EsfFit;
  savedId?: string;
}

export type FitScenarioDeps = Pick<
  ReturnType<typeof useFitBase>,
  'fit' | 'tabs' | 'activeTabId' | 'fittingStore' | 'indexByType'
> &
  Pick<ReturnType<typeof useFitEdit>, 'updateFit'>;

export function useFitScenario(deps: FitScenarioDeps) {
  const { fit, tabs, activeTabId, fittingStore, indexByType, updateFit } = deps;

  const scenario = computed(() => scenarioOf(fit.value));

  /** 其他标签页里的装配和已保存的装配；已保存又打开着的只列标签页里的 */
  const fitSources = computed<FitSource[]>(() => {
    const open = tabs.value
      .filter((tab) => tab.id !== activeTabId.value && tab.fit.ship.type_id > 0)
      .map((tab) => ({
        key: `tab:${tab.id}`,
        name: tab.name,
        shipTypeID: tab.fit.ship.type_id,
        fit: tab.fit,
        savedId: tab.savedId,
      }));
    const listed = new Set(open.map((source) => source.savedId));
    return [
      ...open,
      ...fittingStore.sorted
        .filter((entry) => !listed.has(entry.id))
        .map((entry) => ({
          key: `saved:${entry.id}`,
          name: entry.name,
          shipTypeID: entry.fit.ship.type_id,
          fit: entry.fit,
          savedId: entry.id,
        })),
    ];
  });

  const givesBoosts = (target: EsfFit): boolean =>
    target.items.some((item) => {
      const group = indexByType.value.get(item.type_id)?.[2];
      return (
        item.slot.type === 'high' &&
        ((group === COMMAND_BURST_GROUP && item.charge !== undefined) ||
          group === PHENOMENA_GENERATOR_GROUP)
      );
    });
  const boosterSources = computed(() => fitSources.value.filter(({ fit: own }) => givesBoosts(own)));

  /** 原装配保存过新内容：可以更新副本 */
  const newerFit = (boost: FitBoost): EsfFit | undefined => {
    const current = fittingStore.saved.find((entry) => entry.id === boost.savedId)?.fit;
    return current &&
      JSON.stringify(withoutScenario(current)) !== JSON.stringify(boost.fit)
      ? withoutScenario(current)
      : undefined;
  };

  const updateScenario = (change: Partial<Scenario>, label: string) => {
    updateFit(
      (current) => withScenario(current, { ...scenarioOf(current), ...change }),
      label,
    );
  };

  /** DPS 模拟的设置跟着装配保存，但没有改变装配：不进模拟历史，也不用重算面板 */
  const updateGraph = (graph: GraphSettings) =>
    updateFit((current) => withScenario(current, { ...scenarioOf(current), graph }), 'graph', {
      recordHistory: false,
      recalculate: false,
    });

  return { scenario, fitSources, boosterSources, newerFit, updateScenario, updateGraph };
}
