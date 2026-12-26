import { computed, onScopeDispose, shallowRef, watch, type Ref } from 'vue';
import type { Fit } from '@eveshipfit/dogma-engine';
import type { FitStats } from '@/modules/fitting/domain/engine/esf';
import {
  clearSlot,
  firstEmptyIndex,
  itemAt,
  setModule,
  type RackKind,
} from '@/modules/fitting/domain/model';
import { getTypeDogma } from '@/core/sde';
import { fitDrag, fitHover, type FitDrag } from './dragState';

export type GaugeName = 'cpu' | 'power' | 'calibration';
/** 装上或卸下之后资源占用的变化量和新的总量 */
export type GaugePreview = Record<GaugeName, { delta: number; total: number }>;

/** 预览装上的装备放在哪个空槽 */
export interface PreviewSlot {
  kind: RackKind;
  index: number;
  typeID: number;
}

interface FitPreview {
  stats?: FitStats;
  slot?: PreviewSlot;
  /** 装不上的原因；这时不预览属性 */
  blocked?: string;
}

/** 装备（7）、子系统（32）和建筑装备（66）；弹药、无人机等不预览 */
const MODULE_CATEGORIES = new Set([7, 32, 66]);
/** 鼠标在列表上划过时不逐行计算 */
const HOVER_DELAY = 90;

export interface FitPreviewDeps {
  fit: Ref<Fit>;
  stats: Ref<FitStats | undefined>;
  counts: Ref<Record<RackKind, number>>;
  /** 选中的空槽：同类装备会装在这里 */
  target: Ref<{ kind: RackKind; index: number } | undefined>;
  slotKindOf: (typeID: number) => Promise<RackKind | undefined>;
  /** 引擎没就绪时没有结果；不能装时返回原因，卸下不用检查 */
  calculate: (
    candidate: Fit,
    placing: boolean,
  ) => Promise<{ stats: FitStats; blocked?: string } | undefined>;
  noFreeSlot: (kind: RackKind) => string;
}

/** 悬停浏览器里的装备、或者拖动装备时，算一次装上（卸下）后的整套属性 */
export function useFitPreview(deps: FitPreviewDeps) {
  const { fit, stats, counts, target, slotKindOf, calculate, noFreeSlot } = deps;
  const result = shallowRef<FitPreview>();

  const candidateFor = async (
    source: FitDrag,
  ): Promise<{ fit: Fit; slot?: PreviewSlot } | { blocked: string } | undefined> => {
    if (source.source === 'ring') {
      return source.fromKind === undefined || source.fromIndex === undefined
        ? undefined
        : { fit: clearSlot(fit.value, source.fromKind, source.fromIndex) };
    }
    if (!MODULE_CATEGORIES.has(source.categoryID ?? 0)) {
      return undefined;
    }
    const kind = source.slotKind ?? (await slotKindOf(source.typeID));
    if (!kind) {
      return undefined;
    }
    const chosen = target.value;
    const index =
      chosen?.kind === kind &&
      chosen.index < counts.value[kind] &&
      !itemAt(fit.value, kind, chosen.index)
        ? chosen.index
        : firstEmptyIndex(fit.value, kind, counts.value[kind]);
    if (index < 0) {
      return { blocked: noFreeSlot(kind) };
    }
    const dogma = await getTypeDogma(source.typeID);
    // 服务模块只有在线和离线
    const active = kind !== 'service' && dogma?.dogmaEffects.some((effect) => effect.isDefault);
    return {
      fit: setModule(fit.value, kind, index, source.typeID, active ? 'active' : 'online'),
      slot: { kind, index, typeID: source.typeID },
    };
  };

  let token = 0;
  const run = async (source: FitDrag) => {
    const current = ++token;
    let next: FitPreview | undefined;
    try {
      const candidate = await candidateFor(source);
      if (candidate && 'blocked' in candidate) {
        next = candidate;
      } else if (candidate) {
        const after = await calculate(candidate.fit, source.source !== 'ring');
        next = after?.blocked
          ? { blocked: after.blocked }
          : after && { stats: after.stats, slot: candidate.slot };
      }
    } catch {
      // 引擎没就绪或计算失败：不预览
    }
    if (current === token) {
      result.value = next;
    }
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  watch([fitDrag, fitHover, stats], ([drag, hover, before], [oldDrag]) => {
    clearTimeout(timer);
    const source = drag ?? hover;
    if (drag !== oldDrag || !source || !before) {
      token += 1;
      result.value = undefined;
    }
    if (!source || !before) {
      return;
    }
    if (drag) {
      void run(drag);
    } else {
      timer = setTimeout(() => void run(source), HOVER_DELAY);
    }
  });
  onScopeDispose(() => clearTimeout(timer));

  /** 和现在的属性相减：装上以后属性先更新，预览也不会重复计入 */
  const gauges = computed<GaugePreview | undefined>(() => {
    const after = result.value?.stats;
    const before = stats.value;
    return (
      after &&
      before && {
        cpu: { delta: after.cpuUsed - before.cpuUsed, total: after.cpuOutput },
        power: { delta: after.powerUsed - before.powerUsed, total: after.powerOutput },
        calibration: {
          delta: after.calibrationUsed - before.calibrationUsed,
          total: after.calibration,
        },
      }
    );
  });

  return {
    gauges,
    previewStats: computed(() => result.value?.stats),
    previewSlot: computed(() => result.value?.slot),
    previewBlocked: computed(() => result.value?.blocked),
  };
}
