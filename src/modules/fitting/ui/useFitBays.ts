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
  addFighter,
  setFighterQuantity,
  removeFighter,
} from '@/modules/fitting/domain/model';
import {
  activatePodItem,
  deactivatePodItem,
  removePodItem,
} from '@/modules/fitting/domain/pod';
import { loadPodSlots } from '@/modules/fitting/ui/loadPodSlots';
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
  | 'activeTabId'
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
    activeTabId,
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
  const droneActiveCount = (key: string): number => droneAllocation.value.counts[key] ?? 0;
  const droneMaxActive = (key: string): number => droneAllocation.value.max[key] ?? 0;
  const fighterActiveCount = (typeID: number): number =>
    fighterAllocation.value.counts[typeID] ?? 0;
  const fighterMaxActive = (typeID: number): number => fighterAllocation.value.max[typeID] ?? 0;

  const bayUpdate = (mutate: (current: EsfFit) => EsfFit, label: string) =>
    updateFit(mutate, label, { recordHistory: !bayPopup.value });

  /** 激活一件脑插 / 增效剂：货柜里有就移过来，被换下的退回货柜 */
  const activatePod = async (typeID: number) => {
    const tab = activeTabId.value;
    const slots = await loadPodSlots(fit.value, [typeID]);
    if (activeTabId.value !== tab) {
      return;
    }
    const slot = slots.get(typeID);
    if (!slot) {
      flash(i18n.t('fitting.window.cannotFit'));
      return;
    }
    bayUpdate((current) => activatePodItem(current, slots, typeID), slot.kind);
  };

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
          (current) => setDroneQuantity(current, action.key, action.quantity),
          'drone quantity',
        );
        break;
      case 'setDroneActive':
        conditions.setDroneActive(action.key, action.quantity);
        break;
      case 'removeDrone':
        bayUpdate((current) => removeDrone(current, action.key), 'drone');
        break;
      case 'activatePod':
        void activatePod(action.typeID);
        break;
      case 'deactivatePod':
        bayUpdate(
          (current) => deactivatePodItem(current, action.slot),
          `${action.slot.kind} to cargo`,
        );
        break;
      case 'removePod':
        bayUpdate((current) => removePodItem(current, action.slot), action.slot.kind);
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
    activatePod,
    onDockAction,
  };
}
