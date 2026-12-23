import { computed } from 'vue';
import { hasCore, REQUIRED_CORE_ATTRIBUTE, installCore, removeCore } from '@/modules/fitting/domain/structureCore';
import type { useFitBase } from '@/modules/fitting/ui/useFitBase';
import type { useFitEdit } from '@/modules/fitting/ui/useFitEdit';

export type FitCoreDeps = Pick<
  ReturnType<typeof useFitBase>,
  'fit' | 'shipDogma' | 'attrOf' | 'typeName' | 'flash' | 'i18n'
> &
  Pick<ReturnType<typeof useFitEdit>, 'updateFit'>;

export interface StructureCore {
  typeID: number;
  name: string;
  installed: boolean;
}

/** 建筑的量子核心槽：只有一种核心能装，点一下装上，再点一下取下 */
export function useFitCore(deps: FitCoreDeps) {
  const { fit, shipDogma, attrOf, typeName, flash, i18n, updateFit } = deps;

  /** 当前建筑要求的核心；舰船和不需要核心的建筑是 undefined */
  const core = computed<StructureCore | undefined>(() => {
    const typeID = attrOf(shipDogma.value, REQUIRED_CORE_ATTRIBUTE);
    return typeID > 0
      ? { typeID, name: typeName(typeID), installed: hasCore(fit.value, typeID) }
      : undefined;
  });

  /** 从装备列表点选或拖进来；别的建筑的核心装不上 */
  const placeCore = (typeID: number) => {
    if (core.value?.typeID !== typeID) {
      flash(i18n.t('fitting.window.cannotFit'));
      return;
    }
    if (!core.value.installed) {
      updateFit((current) => installCore(current, typeID), 'structure core');
    }
  };

  const toggleCore = () => {
    const current = core.value;
    if (!current) {
      return;
    }
    if (current.installed) {
      updateFit((target) => removeCore(target, current.typeID), 'structure core');
    } else {
      placeCore(current.typeID);
    }
  };

  return { core, placeCore, toggleCore };
}
