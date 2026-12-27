import type { Fit as EsfFit } from '@eveshipfit/dogma-engine';
import { normalizeGroups } from '@/modules/fitting/domain/weaponGroups';
import { fitsEqual, normalizeBays } from '@/modules/fitting/domain/model';
import { scenarioOf, withScenario } from '@/modules/fitting/domain/scenario';
import { useFitTabs } from '@/modules/fitting/ui/useFitTabs';
import { useFitBase } from '@/modules/fitting/ui/useFitBase';
import { useFitEngine } from '@/modules/fitting/ui/useFitEngine';

export type FitEditDeps = Pick<
  ReturnType<typeof useFitTabs>,
  'closeBay' | 'persist' | 'persistTabs'
> &
  Pick<
    ReturnType<typeof useFitBase>,
    | 'viewMode'
    | 'fit'
    | 'history'
    | 'fittingStore'
    | 'showHistory'
    | 'snapshotName'
    | 'i18n'
    | 'showSnapshot'
    | 'activeTab'
    | 'flash'
  > &
  Pick<ReturnType<typeof useFitEngine>, 'recalculate'>;

export function useFitEdit(deps: FitEditDeps) {
  const {
    closeBay,
    persist,
    persistTabs,
    viewMode,
    fit,
    history,
    fittingStore,
    showHistory,
    snapshotName,
    i18n,
    showSnapshot,
    activeTab,
    flash,
    recalculate,
  } = deps;
  const toggleViewMode = () => {
    closeBay();
    viewMode.value = viewMode.value === 'ring' ? 'list' : 'ring';
    try {
      localStorage.setItem('fitting-view-mode', viewMode.value);
    } catch {
      // 忽略存储失败
    }
  };

  /** 所有对装配的修改都走这里：没有实际变化就不记历史、不重算 */
  const updateFit = (
    mutate: (current: EsfFit) => EsfFit,
    label = 'edit',
    options: { recordHistory?: boolean; recalculate?: boolean } = {},
  ) => {
    const next = normalizeGroups(mutate(fit.value));
    if (fitsEqual(next, fit.value)) {
      return;
    }
    fit.value = next;
    if (options.recordHistory !== false) {
      history.record(fit.value, label);
    }
    fittingStore.markDirty();
    persist();
    if (options.recalculate !== false) {
      void recalculate();
    }
  };

  const applyHistoryFit = (next: EsfFit | undefined) => {
    if (!next) {
      return;
    }
    // DPS 模拟的设置不算历史：撤销、重做、跳转都保留现在的
    const { graph } = scenarioOf(fit.value);
    // 旧版本记录的历史里可能还有放在发射管里的舰载机
    const { fit: restored } = normalizeBays(next);
    fit.value = withScenario(restored, { ...scenarioOf(restored), graph });
    fittingStore.markDirty();
    persist();
    void recalculate();
  };

  const undoFit = () => applyHistoryFit(history.undo());
  const redoFit = () => applyHistoryFit(history.redo());
  const jumpHistory = (index: number) => {
    applyHistoryFit(history.jump(index));
    showHistory.value = false;
  };

  const openSnapshot = () => {
    snapshotName.value = i18n.t('fitting.window.snapshotDefault', {
      time: new Date().toLocaleTimeString(),
    });
    showSnapshot.value = true;
  };

  const saveSnapshot = () => {
    if (!activeTab.value) {
      return;
    }
    history.recordSnapshot(fit.value, snapshotName.value.trim() || 'Snapshot');
    showSnapshot.value = false;
    persistTabs();
    flash(i18n.t('fitting.window.snapshotSaved'));
  };

  const removeSnapshot = (index: number) => {
    history.removeSnapshot(index);
    persistTabs();
    flash(i18n.t('fitting.window.snapshotRemoved'));
  };

  /** 有选中文字时 Ctrl+C 要留给浏览器复制 */
  const hasTextSelection = (): boolean => (window.getSelection()?.toString() ?? '') !== '';
  return {
    toggleViewMode,
    updateFit,
    undoFit,
    redoFit,
    jumpHistory,
    openSnapshot,
    saveSnapshot,
    removeSnapshot,
    hasTextSelection,
  };
}
