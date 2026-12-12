import { computed } from 'vue';
import { allocateDrones, allocateFighters } from '@/modules/fitting/domain/launch';
import type { Fit as EsfFit } from '@eveshipfit/dogma-engine';
import { type DockAction } from '@/modules/fitting/ui/FitDock.vue';
import {
  addCargo,
  setCargoQuantity,
  removeCargo,
  addDrone,
  setDroneQuantity,
  removeDrone,
  setImplant,
  clearImplantToCargo,
  setBooster,
  clearBoosterToCargo,
  addFighter,
  setFighterQuantity,
  removeFighter,
} from '@/modules/fitting/domain/model';
import { useFitBase } from '@/modules/fitting/ui/useFitBase';
import { useFitEdit } from '@/modules/fitting/ui/useFitEdit';
import { useFitTabs } from '@/modules/fitting/ui/useFitTabs';
import { useFitEngine } from '@/modules/fitting/ui/useFitEngine';

export type FitBaysDeps = Pick<
  ReturnType<typeof useFitBase>,
  | 'drones'
  | 'conditions'
  | 'launchLimits'
  | 'fighters'
  | 'fit'
  | 'indexByType'
  | 'bayPopup'
  | 'flash'
  | 'i18n'
  | 'boosterSideEffects'
> &
  Pick<ReturnType<typeof useFitEdit>, 'updateFit'> &
  Pick<ReturnType<typeof useFitTabs>, 'persist'> &
  Pick<ReturnType<typeof useFitEngine>, 'recalculate'>;

export function useFitBays(deps: FitBaysDeps) {
  const {
    drones,
    conditions,
    launchLimits,
    fighters,
    fit,
    indexByType,
    bayPopup,
    flash,
    i18n,
    boosterSideEffects,
    updateFit,
    persist,
    recalculate,
  } = deps;
  const droneAllocation = computed(() =>
    allocateDrones(drones.value, conditions.activeDrones.value, launchLimits.value),
  );
  const fighterAllocation = computed(() =>
    allocateFighters(fighters.value, conditions.activeFighters.value, launchLimits.value),
  );
  const droneActiveCount = (typeID: number): number => droneAllocation.value.counts[typeID] ?? 0;
  const droneMaxActive = (typeID: number): number => droneAllocation.value.max[typeID] ?? 0;
  const fighterActiveCount = (typeID: number): number =>
    fighterAllocation.value.counts[typeID] ?? 0;
  const fighterMaxActive = (typeID: number): number => fighterAllocation.value.max[typeID] ?? 0;

  /** 第一个空脑插/增效剂槽；满了返回 -1 */
  const freeImplantIndex = (): number => {
    for (let index = 1; index <= 10; index++) {
      if (
        !fit.value.items.some(
          (item) =>
            item.slot.type === 'implant' && 'index' in item.slot && item.slot.index === index,
        )
      ) {
        return index;
      }
    }
    return -1;
  };

  const boosterSlotOf = (typeID: number): number => {
    const slot = indexByType.value.get(typeID)?.[13] ?? 0;
    return typeof slot === 'number' && slot > 0 ? slot : 1;
  };

  const bayUpdate = (mutate: (current: EsfFit) => EsfFit, label: string) =>
    updateFit(mutate, label, { recordHistory: !bayPopup.value });

  const onDockAction = (action: DockAction) => {
    switch (action.type) {
      case 'addCargo':
        bayUpdate((current) => addCargo(current, action.typeID), 'cargo');
        break;
      case 'setCargo':
        bayUpdate(
          (current) => setCargoQuantity(current, action.typeID, action.quantity),
          'cargo quantity',
        );
        break;
      case 'removeCargo':
        bayUpdate((current) => removeCargo(current, action.typeID), 'cargo');
        break;
      case 'addDrone':
        bayUpdate((current) => addDrone(current, action.typeID), 'drone');
        break;
      case 'setDrone':
        bayUpdate(
          (current) => setDroneQuantity(current, action.typeID, action.quantity),
          'drone quantity',
        );
        break;
      case 'setDroneActive':
        conditions.setDroneActive(action.typeID, action.quantity);
        break;
      case 'removeDrone':
        bayUpdate((current) => removeDrone(current, action.typeID), 'drone');
        break;
      case 'addImplant': {
        const index = freeImplantIndex();
        if (index < 0) {
          flash(i18n.t('fitting.window.dock.fullImplants'));
          return;
        }
        bayUpdate((current) => setImplant(current, index, action.typeID), 'implant');
        break;
      }
      case 'removeImplant':
        bayUpdate((current) => clearImplantToCargo(current, action.index), 'implant to cargo');
        break;
      case 'addBooster': {
        const index = boosterSlotOf(action.typeID);
        bayUpdate((current) => setBooster(current, index, action.typeID), 'booster');
        break;
      }
      case 'removeBooster':
        bayUpdate((current) => clearBoosterToCargo(current, action.index), 'booster to cargo');
        break;
      case 'setBoosterSideEffect': {
        const others = boosterSideEffects(action.typeID).filter((id) => id !== action.effectID);
        conditions.boosterSideEffectIDs.value = {
          ...conditions.boosterSideEffectIDs.value,
          [action.typeID]: action.enabled ? [...others, action.effectID] : others,
        };
        persist();
        break;
      }
      case 'addFighter':
        bayUpdate((current) => addFighter(current, action.typeID), 'fighter');
        break;
      case 'setFighter':
        bayUpdate(
          (current) => setFighterQuantity(current, action.typeID, action.quantity),
          'fighter quantity',
        );
        break;
      case 'setFighterActive':
        conditions.activeFighters.value = {
          ...conditions.activeFighters.value,
          [action.typeID]: Math.max(0, Math.round(action.quantity)),
        };
        void recalculate();
        break;
      case 'removeFighter':
        bayUpdate((current) => removeFighter(current, action.typeID), 'fighter');
        break;
    }
  };
  return {
    droneActiveCount,
    droneMaxActive,
    fighterActiveCount,
    fighterMaxActive,
    freeImplantIndex,
    boosterSlotOf,
    onDockAction,
  };
}
