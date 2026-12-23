import { ref } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import type { Fit } from '@eveshipfit/dogma-engine';
import { defaultGraph } from '@/modules/fitting/domain/graphSettings';
import { scenarioOf } from '@/modules/fitting/domain/scenario';
import { useFitEdit, type FitEditDeps } from '../useFitEdit';
import { useFitHistory } from '../useFitHistory';
import { useFitScenario, type FitScenarioDeps } from '../useFitScenario';

const fitOf = (ship: number): Fit => ({ ship: { type_id: ship }, items: [] });

describe('DPS 模拟的设置和模拟历史', () => {
  it('不进历史、不重算面板，撤销和重做也不改动它', () => {
    const fit = ref<Fit>(fitOf(587));
    const history = useFitHistory(fit.value);
    const recalculate = vi.fn(async () => {});
    const persist = vi.fn();
    const fittingStore = { markDirty: vi.fn(), sorted: [], saved: [] };
    const { updateFit, undoFit, redoFit } = useFitEdit({
      fit,
      history,
      fittingStore,
      persist,
      recalculate,
    } as unknown as FitEditDeps);
    const { updateGraph, updateScenario } = useFitScenario({
      fit,
      tabs: ref([]),
      activeTabId: ref(''),
      fittingStore,
      indexByType: ref(new Map()),
      updateFit,
    } as unknown as FitScenarioDeps);

    updateScenario({ environment: [30845] }, 'environment');
    expect(history.entries.value).toHaveLength(2);
    expect(recalculate).toHaveBeenCalledTimes(1);

    const graph = { ...defaultGraph(), attackerSpeed: 0.5 };
    updateGraph(graph);
    expect(history.entries.value).toHaveLength(2);
    expect(recalculate).toHaveBeenCalledTimes(1);
    // 仍然保存
    expect(persist).toHaveBeenCalledTimes(2);
    expect(fittingStore.markDirty).toHaveBeenCalledTimes(2);

    undoFit();
    expect(scenarioOf(fit.value)).toEqual({ graph });
    redoFit();
    expect(scenarioOf(fit.value)).toEqual({ environment: [30845], graph });
  });
});
