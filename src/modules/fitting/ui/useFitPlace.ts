import { type BrowserTab } from '@/modules/fitting/ui/ModuleBrowser.vue';
import { newFitTarget } from '@/modules/fitting/domain/tabs';
import {
  setShip,
  type RackKind,
  stripTemplateAbyssal,
  setModule,
  addDrone,
  addCargo,
  addFighter,
  setBooster,
  setImplant,
  firstEmptyIndex,
} from '@/modules/fitting/domain/model';
import { getTypeDogma } from '@/core/sde';
import { moduleSlotKind } from '@/modules/fitting/domain/slots';
import type { Fit as EsfFit, Violation, State } from '@eveshipfit/dogma-engine';
import { getEngineClient } from '@/modules/fitting/domain/engine/client';
import { blockingViolation } from '@/modules/fitting/domain/placement';
import { useFitBase } from '@/modules/fitting/ui/useFitBase';
import { useFitTabs } from '@/modules/fitting/ui/useFitTabs';
import { useFitEdit } from '@/modules/fitting/ui/useFitEdit';
import { useFitBays } from '@/modules/fitting/ui/useFitBays';
import { useFitInfo } from '@/modules/fitting/ui/useFitInfo';

export type FitPlaceDeps = Pick<
  ReturnType<typeof useFitBase>,
  | 'requestedTab'
  | 'mode'
  | 'showBrowser'
  | 'tabs'
  | 'activeTab'
  | 'fit'
  | 'selected'
  | 'abyssalTypes'
  | 'skillStore'
  | 'hasShip'
  | 'flash'
  | 'i18n'
  | 'violationText'
  | 'bayPopup'
  | 'typeName'
  | 'indexByType'
  | 'primarySelected'
> &
  Pick<ReturnType<typeof useFitTabs>, 'closeBay' | 'newTab'> &
  Pick<ReturnType<typeof useFitEdit>, 'updateFit'> &
  Pick<ReturnType<typeof useFitBays>, 'boosterSlotOf' | 'freeImplantIndex'> &
  Pick<ReturnType<typeof useFitInfo>, 'counts' | 'rackTitles'>;

export function useFitPlace(deps: FitPlaceDeps) {
  const {
    requestedTab,
    mode,
    showBrowser,
    tabs,
    activeTab,
    fit,
    selected,
    abyssalTypes,
    skillStore,
    hasShip,
    flash,
    i18n,
    violationText,
    bayPopup,
    typeName,
    indexByType,
    primarySelected,
    closeBay,
    newTab,
    updateFit,
    boosterSlotOf,
    freeImplantIndex,
    counts,
    rackTitles,
  } = deps;
  /* ---------- 浏览器 / 槽位交互 ---------- */
  const openBrowser = (tab: BrowserTab) => {
    requestedTab.value = undefined;
    requestedTab.value = tab;
    if (mode.value !== 'desktop') {
      showBrowser.value = true;
    }
  };

  const onShip = async (typeID: number) => {
    closeBay();
    // 开满标签页时直接放弃，不能改到当前装配上
    if (newFitTarget(tabs.value.length, activeTab.value && fit.value) !== 'reuse' && !newTab()) {
      return;
    }
    updateFit((current) => setShip(current, typeID));
    selected.value = [];
    if (mode.value !== 'desktop') {
      showBrowser.value = false;
    }
  };

  const slotKindOf = async (typeID: number): Promise<RackKind | undefined> => {
    const dogma = await getTypeDogma(typeID);
    const kind = moduleSlotKind((dogma?.dogmaEffects ?? []).map((effect) => effect.effectID));
    if (kind === 'high' || kind === 'low' || kind === 'rig' || kind === 'subsystem') {
      return kind;
    }
    return kind === 'mid' ? 'medium' : undefined;
  };

  /** 放置前用引擎校验船体/槽位/改装件限制；resource/skill 只警告不阻断 */
  const validateCandidate = async (candidate: EsfFit): Promise<Violation | undefined> => {
    try {
      const result = await getEngineClient().calculate({
        fit: JSON.parse(
          JSON.stringify(stripTemplateAbyssal(candidate, abyssalTypes.value)),
        ) as EsfFit,
        skills: { ...skillStore.skills },
        validate: true,
      });
      return blockingViolation((result.violations ?? []) as Violation[]);
    } catch {
      return undefined;
    }
  };

  const placeModule = async (
    kind: RackKind,
    index: number,
    typeID: number,
    label = 'place module',
  ): Promise<boolean> => {
    if (!hasShip.value) {
      flash(i18n.t('fitting.window.emptyShipTitle'));
      return false;
    }
    const dogma = await getTypeDogma(typeID);
    const state: State = dogma?.dogmaEffects.some((effect) => effect.isDefault)
      ? 'active'
      : 'online';
    const candidate = setModule(fit.value, kind, index, typeID, state);
    const blocked = await validateCandidate(candidate);
    if (blocked) {
      flash(violationText(blocked));
      return false;
    }
    updateFit(() => candidate, label);
    selected.value = [{ kind, index }];
    return true;
  };

  const onModule = async (typeID: number, categoryID: number) => {
    if (!hasShip.value) {
      flash(i18n.t('fitting.window.emptyShipTitle'));
      return;
    }
    if (bayPopup.value) {
      closeBay();
    }
    if (categoryID === 18) {
      updateFit((current) => addDrone(current, typeID));
      flash(i18n.t('fitting.window.droneAdded', { name: typeName(typeID) }));
      return;
    }
    if ([22, 23, 65, 66].includes(categoryID)) {
      updateFit((current) => addCargo(current, typeID), 'cargo');
      flash(i18n.t('fitting.window.cargoAdded', { name: typeName(typeID) }));
      return;
    }
    if (categoryID === 87) {
      updateFit((current) => addFighter(current, typeID), 'fighter');
      flash(i18n.t('fitting.window.fighterAdded', { name: typeName(typeID) }));
      return;
    }
    if (categoryID === 20) {
      const groupID = indexByType.value.get(typeID)?.[2];
      if (groupID === 303) {
        const index = boosterSlotOf(typeID);
        updateFit((current) => setBooster(current, index, typeID), 'booster');
      } else {
        const index = freeImplantIndex();
        if (index < 0) {
          flash(i18n.t('fitting.window.dock.fullImplants'));
          return;
        }
        updateFit((current) => setImplant(current, index, typeID), 'implant');
      }
      return;
    }
    const kind = await slotKindOf(typeID);
    if (!kind) {
      flash(i18n.t('fitting.window.cannotFit'));
      return;
    }
    const total = counts.value[kind];
    // 选中了同类型的槽位就装在那里，否则装进第一个空槽
    const index =
      primarySelected.value?.kind === kind && primarySelected.value.index < total
        ? primarySelected.value.index
        : firstEmptyIndex(fit.value, kind, total);
    if (index < 0) {
      flash(i18n.t('fitting.window.noFreeSlot', { slot: rackTitles.value[kind] }));
      return;
    }
    const placed = await placeModule(kind, index, typeID, 'fit module');
    if (placed && mode.value === 'mobile') {
      showBrowser.value = false;
    }
  };
  return { openBrowser, onShip, slotKindOf, validateCandidate, placeModule, onModule };
}
