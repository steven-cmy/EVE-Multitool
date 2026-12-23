import type { Fit as EsfFit } from '@eveshipfit/dogma-engine';
import { fitsEqual, normalizeBays } from '@/modules/fitting/domain/model';
import { type FitHistoryEntry } from '@/modules/fitting/ui/useFitHistory';
import { MAX_TABS } from '@/modules/fitting/domain/tabs';
import { useFitBase } from '@/modules/fitting/ui/useFitBase';
import { useFitEngine } from '@/modules/fitting/ui/useFitEngine';
import type { BayKey, EsiFitLink, FitTab } from '@/modules/fitting/ui/useFitBase';

export type FitTabsDeps = Pick<
  ReturnType<typeof useFitBase>,
  | 'bayPopup'
  | 'fit'
  | 'history'
  | 'activeTab'
  | 'fitName'
  | 'activeId'
  | 'conditions'
  | 'TABS_KEY'
  | 'tabs'
  | 'activeTabId'
  | 'stats'
  | 'launchLimits'
  | 'violations'
  | 'selected'
  | 'slotFilter'
  | 'flash'
  | 'i18n'
  | 'EMPTY_SHIP'
  | 'CURRENT_KEY'
> &
  Pick<ReturnType<typeof useFitEngine>, 'recalculate'>;

export function useFitTabs(deps: FitTabsDeps) {
  const {
    bayPopup,
    fit,
    history,
    activeTab,
    fitName,
    activeId,
    conditions,
    TABS_KEY,
    tabs,
    activeTabId,
    stats,
    launchLimits,
    violations,
    selected,
    slotFilter,
    flash,
    i18n,
    EMPTY_SHIP,
    CURRENT_KEY,
    recalculate,
  } = deps;
  let baySnapshot: EsfFit | undefined;

  const openBay = (key: BayKey) => {
    bayPopup.value = key;
    baySnapshot = JSON.parse(JSON.stringify(fit.value)) as EsfFit;
  };

  const closeBay = () => {
    if (bayPopup.value && baySnapshot && !fitsEqual(fit.value, baySnapshot)) {
      history.record(fit.value, 'bay edit');
      persist();
    }
    bayPopup.value = undefined;
    baySnapshot = undefined;
  };

  /**
   * 舱室弹窗开着时单独记一步历史（弹窗里的修改平时到关闭才记一次）：
   * 先补记之前没记的修改，执行后以新的装配为起点，关闭弹窗时不会重复记录。
   */
  const bayStep = (apply: () => void) => {
    if (!bayPopup.value) {
      apply();
      return;
    }
    if (baySnapshot && !fitsEqual(fit.value, baySnapshot)) {
      history.record(fit.value, 'bay edit');
    }
    apply();
    baySnapshot = JSON.parse(JSON.stringify(fit.value)) as EsfFit;
  };

  const toggleBay = (key: BayKey) => {
    if (bayPopup.value === key) {
      closeBay();
      return;
    }
    closeBay();
    openBay(key);
  };

  /* ---------- 多 Tab 持久化 ---------- */
  const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

  const syncActiveTab = () => {
    const tab = activeTab.value;
    if (!tab) {
      return;
    }
    tab.name = fitName.value;
    tab.fit = clone(fit.value);
    tab.history = history.exportState(30);
    tab.savedId = activeId.value;
    tab.activeDrones = { ...conditions.activeDrones.value };
    tab.activeFighters = { ...conditions.activeFighters.value };
    tab.boosterSideEffectIDs = { ...conditions.boosterSideEffectIDs.value };
  };

  const persistTabs = () => {
    if (typeof localStorage === 'undefined') {
      return;
    }
    syncActiveTab();
    try {
      localStorage.setItem(
        TABS_KEY,
        JSON.stringify({
          tabs: tabs.value.map((tab) => ({ ...tab, fit: clone(tab.fit) })),
          activeTabId: activeTabId.value,
        }),
      );
    } catch {
      // 忽略存储错误
    }
  };

  const persist = () => persistTabs();
  const flushTabs = () => persistTabs();

  const loadTab = (tab: FitTab) => {
    const { fit: loaded, launched } = normalizeBays(clone(tab.fit));
    // 上一艘船的统计和限制不能用在这一艘上
    if (loaded.ship.type_id !== fit.value.ship.type_id) {
      stats.value = undefined;
      launchLimits.value = undefined;
      violations.value = [];
    }
    fit.value = loaded;
    fitName.value = tab.name;
    activeId.value = tab.savedId;
    if (!history.restoreState(tab.history)) {
      history.reset(fit.value, 'restore');
    }
    conditions.activeDrones.value = { ...tab.activeDrones };
    conditions.activeFighters.value = { ...tab.activeFighters, ...launched };
    conditions.boosterSideEffectIDs.value = { ...tab.boosterSideEffectIDs };
    selected.value = [];
    slotFilter.value = undefined;
    void recalculate();
  };

  const activateTab = (id: string) => {
    if (id === activeTabId.value) {
      return;
    }
    closeBay();
    const target = tabs.value.find((tab) => tab.id === id);
    if (!target) {
      return;
    }
    syncActiveTab();
    activeTabId.value = id;
    loadTab(target);
    persistTabs();
  };

  const createTabId = (): string =>
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `tab-${Date.now()}-${Math.random().toString(16).slice(2)}`;

  interface TabContent {
    fit?: EsfFit;
    name?: string;
    savedId?: string;
    esi?: EsiFitLink;
    history?: FitHistoryEntry[];
    activeFighters?: Record<number, number>;
  }

  const buildTab = (id: string, initial?: TabContent): FitTab => {
    const { fit: emptyFit, launched } = normalizeBays(
      initial?.fit ?? ({ ship: { type_id: EMPTY_SHIP }, items: [] } as EsfFit),
    );
    return {
      id,
      name: initial?.name ?? i18n.t('fitting.window.newFit'),
      fit: clone(emptyFit),
      history: {
        entries: initial?.history ?? [{ fit: clone(emptyFit), label: 'initial', at: Date.now() }],
        index: (initial?.history?.length ?? 1) - 1,
      },
      savedId: initial?.savedId,
      esi: initial?.esi,
      activeDrones: {},
      activeFighters: { ...launched, ...initial?.activeFighters },
      boosterSideEffectIDs: {},
    };
  };

  const newTab = (initial?: TabContent) => {
    closeBay();
    if (tabs.value.length >= MAX_TABS) {
      flash(i18n.t('fitting.window.maxTabs'));
      return undefined;
    }
    syncActiveTab();
    const tab = buildTab(createTabId(), initial);
    tabs.value = [...tabs.value, tab];
    activeTabId.value = tab.id;
    loadTab(tab);
    persistTabs();
    return tab;
  };

  /** 在当前标签页里换成另一套装配；历史重新开始，撤销不会退回上一套 */
  const replaceTab = (initial: TabContent) => {
    closeBay();
    const id = activeTabId.value;
    if (!id) {
      return newTab(initial);
    }
    const tab = buildTab(id, initial);
    tabs.value = tabs.value.map((entry) => (entry.id === id ? tab : entry));
    loadTab(tab);
    persistTabs();
    return tab;
  };

  const closeTab = (id: string) => {
    closeBay();
    syncActiveTab();
    const index = tabs.value.findIndex((tab) => tab.id === id);
    if (index < 0) {
      return;
    }
    const wasActive = id === activeTabId.value;
    const next = tabs.value[index + 1] ?? tabs.value[index - 1];
    tabs.value = tabs.value.filter((tab) => tab.id !== id);
    if (tabs.value.length === 0) {
      activeTabId.value = undefined;
      fit.value = { ship: { type_id: EMPTY_SHIP }, items: [] } as EsfFit;
      fitName.value = i18n.t('fitting.window.newFit');
      activeId.value = undefined;
      selected.value = [];
      history.reset(fit.value, 'empty');
      stats.value = undefined;
      launchLimits.value = undefined;
      violations.value = [];
      persistTabs();
      return;
    }
    if (wasActive) {
      activeTabId.value = next!.id;
      loadTab(next!);
    }
    persistTabs();
  };

  const restoreTabs = () => {
    if (typeof localStorage === 'undefined') {
      return;
    }
    try {
      const raw = localStorage.getItem(TABS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { tabs?: FitTab[]; activeTabId?: string };
        const restored = (parsed.tabs ?? []).filter(
          (tab) =>
            tab && typeof tab.id === 'string' && tab.fit?.ship && Array.isArray(tab.fit.items),
        );
        if (restored.length > 0) {
          tabs.value = restored.map((tab) => ({
            ...tab,
            history: tab.history ?? { entries: [], index: 0 },
            activeDrones: tab.activeDrones ?? {},
            activeFighters: tab.activeFighters ?? {},
            boosterSideEffectIDs: tab.boosterSideEffectIDs ?? {},
          }));
          const active = restored.find((tab) => tab.id === parsed.activeTabId) ?? restored[0]!;
          activeTabId.value = active.id;
          loadTab(active);
        }
        return;
      }
      // 兼容旧版单装配
      const legacy = localStorage.getItem(CURRENT_KEY);
      if (!legacy) {
        return;
      }
      const parsed = JSON.parse(legacy) as {
        fit?: EsfFit;
        name?: string;
        history?: { entries?: FitHistoryEntry[]; index?: number };
      };
      if (parsed.fit?.ship?.type_id && Array.isArray(parsed.fit.items)) {
        newTab({
          fit: parsed.fit,
          name: parsed.name,
          history: parsed.history?.entries,
        });
      }
    } catch {
      // 忽略损坏存储
    }
  };
  return {
    closeBay,
    toggleBay,
    bayStep,
    clone,
    persistTabs,
    persist,
    flushTabs,
    activateTab,
    newTab,
    replaceTab,
    closeTab,
    restoreTabs,
  };
}
