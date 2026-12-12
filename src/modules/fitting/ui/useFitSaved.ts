import { computed } from 'vue';
import { useFitBase } from '@/modules/fitting/ui/useFitBase';
import { useFitTabs } from '@/modules/fitting/ui/useFitTabs';

export type FitSavedDeps = Pick<
  ReturnType<typeof useFitBase>,
  | 'violations'
  | 'violationText'
  | 'i18n'
  | 'typeName'
  | 'fittingStore'
  | 'hasShip'
  | 'flash'
  | 'fitName'
  | 'fit'
  | 'activeId'
  | 'activeTab'
  | 'tabs'
  | 'mode'
  | 'showBrowser'
> &
  Pick<ReturnType<typeof useFitTabs>, 'persistTabs' | 'closeBay' | 'activateTab' | 'newTab'>;

export function useFitSaved(deps: FitSavedDeps) {
  const {
    violations,
    violationText,
    i18n,
    typeName,
    fittingStore,
    hasShip,
    flash,
    fitName,
    fit,
    activeId,
    activeTab,
    tabs,
    mode,
    showBrowser,
    persistTabs,
    closeBay,
    activateTab,
    newTab,
  } = deps;
  const groupedViolations = computed(() => {
    const map = new Map<string, { key: string; label: string; count: number; details: string[] }>();
    for (const violation of violations.value) {
      const rule = violation.rule as {
        type: string;
        resource?: string;
        type_id?: number;
        required?: number;
        level?: number;
      };
      const key =
        rule.type === 'resource'
          ? `resource:${rule.resource}`
          : rule.type === 'skill'
            ? `skill:${rule.type_id}`
            : rule.type;
      const group = map.get(key) ?? {
        key,
        label:
          rule.type === 'resource' && rule.resource
            ? `${violationText(violation)}: ${i18n.t(`fitting.editor.resources.${rule.resource}`)}`
            : violationText(violation),
        count: 0,
        details: [],
      };
      group.count += 1;
      if (violation.typeID !== undefined) {
        const charge =
          violation.chargeTypeID !== undefined ? ` · ${typeName(violation.chargeTypeID)}` : '';
        group.details.push(`${typeName(violation.typeID)}${charge}`);
      }
      if (rule.type === 'skill' && rule.type_id) {
        group.details.push(`${typeName(rule.type_id)} L${rule.level ?? 0}/${rule.required ?? 0}`);
      }
      map.set(key, group);
    }
    return [...map.values()];
  });

  /* ---------- 保存 / 载入 / 导出 / 导入 ---------- */
  const savedFits = computed(() =>
    fittingStore.sorted.map((entry) => ({
      id: entry.id,
      name: entry.name,
      shipTypeID: entry.fit?.ship?.type_id,
    })),
  );

  const saveFit = () => {
    if (!hasShip.value) {
      flash(i18n.t('fitting.window.emptyShipTitle'));
      return;
    }
    const record = fittingStore.save(fitName.value, fit.value, activeId.value);
    activeId.value = record.id;
    if (activeTab.value) {
      activeTab.value.savedId = record.id;
    }
    persistTabs();
    flash(i18n.t('fitting.window.saved'));
  };

  const loadSaved = (id: string) => {
    closeBay();
    const loaded = fittingStore.load(id);
    if (!loaded) {
      return;
    }
    const existing = tabs.value.find((tab) => tab.savedId === id);
    if (existing) {
      activateTab(existing.id);
    } else {
      newTab({
        fit: loaded,
        name: fittingStore.saved.find((entry) => entry.id === id)?.name,
        savedId: id,
      });
    }
    if (mode.value !== 'desktop') {
      showBrowser.value = false;
    }
  };

  const removeSaved = () => {
    if (activeId.value) {
      fittingStore.remove(activeId.value);
      activeId.value = undefined;
      if (activeTab.value) {
        activeTab.value.savedId = undefined;
      }
      persistTabs();
    }
  };
  return { groupedViolations, savedFits, saveFit, loadSaved, removeSaved };
}
