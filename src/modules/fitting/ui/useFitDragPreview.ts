import { shallowRef, watch, type Ref } from 'vue';
import type { Fit } from '@eveshipfit/dogma-engine';
import type { FitStats } from '@/modules/fitting/domain/engine/esf';
import {
  clearSlot,
  firstEmptyIndex,
  setModule,
  type RackKind,
} from '@/modules/fitting/domain/model';
import { getTypeDogma } from '@/core/sde';
import { fitDrag, type FitDrag } from './dragState';

export type GaugeName = 'cpu' | 'power' | 'calibration';
/** 放下之后资源占用的变化量和新的总量 */
export type GaugePreview = Record<GaugeName, { delta: number; total: number }>;

/** 装备（7）和子系统（32）；弹药、无人机等不预览 */
const MODULE_CATEGORIES = new Set([7, 32]);

export interface FitDragPreviewDeps {
  fit: Ref<Fit>;
  stats: Ref<FitStats | undefined>;
  counts: Ref<Record<RackKind, number>>;
  slotKindOf: (typeID: number) => Promise<RackKind | undefined>;
  calculate: (candidate: Fit) => Promise<FitStats | undefined>;
}

/** 拖拽开始时算一次放下/卸下后的装配，过程中不再计算 */
export function useFitDragPreview(deps: FitDragPreviewDeps) {
  const { fit, stats, counts, slotKindOf, calculate } = deps;
  const preview = shallowRef<GaugePreview>();

  const candidateFor = async (drag: FitDrag): Promise<Fit | undefined> => {
    if (drag.source === 'ring') {
      return drag.fromKind === undefined || drag.fromIndex === undefined
        ? undefined
        : clearSlot(fit.value, drag.fromKind, drag.fromIndex);
    }
    if (!MODULE_CATEGORIES.has(drag.categoryID ?? 0)) {
      return undefined;
    }
    const kind = drag.slotKind ?? (await slotKindOf(drag.typeID));
    if (!kind) {
      return undefined;
    }
    const index = firstEmptyIndex(fit.value, kind, counts.value[kind]);
    if (index < 0) {
      return undefined;
    }
    const dogma = await getTypeDogma(drag.typeID);
    const active = dogma?.dogmaEffects.some((effect) => effect.isDefault);
    return setModule(fit.value, kind, index, drag.typeID, active ? 'active' : 'online');
  };

  watch(fitDrag, async (drag) => {
    preview.value = undefined;
    const before = stats.value;
    if (!drag || !before) {
      return;
    }
    try {
      const candidate = await candidateFor(drag);
      const after = candidate && (await calculate(candidate));
      if (!after || fitDrag.value !== drag) {
        return;
      }
      preview.value = {
        cpu: { delta: after.cpuUsed - before.cpuUsed, total: after.cpuOutput },
        power: { delta: after.powerUsed - before.powerUsed, total: after.powerOutput },
        calibration: {
          delta: after.calibrationUsed - before.calibrationUsed,
          total: after.calibration,
        },
      };
    } catch {
      // 引擎没就绪或计算失败：不预览
    }
  });

  return preview;
}
