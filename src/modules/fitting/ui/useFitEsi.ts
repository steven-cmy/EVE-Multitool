import { computed, ref, watch } from 'vue';
import type { Fit as EsfFit } from '@eveshipfit/dogma-engine';
import { isAuthError, isEsiRequestError } from '@/core/esi/authed';
import {
  FITTING_LIMITS,
  createFitting,
  deleteFitting,
  isUnknownOutcome,
  listFittings,
  replaceFitting,
  type EsiFitting,
} from '@/core/esi/fittings';
import { SCOPE_FITTINGS_READ, SCOPE_FITTINGS_WRITE } from '@/core/esi/scopes';
import { useTokenStore } from '@/core/sso/TokenStore';
import { openTextEditor, takeReturnedText } from '@/shared/eve-text/handoff';
import { markupLength } from '@/shared/eve-text/format';
import {
  buildEsiFitting,
  esiFittingProblem,
  fitSignature,
  mutatedCount,
} from '@/modules/fitting/domain/esiFitting';
import { loadExportDetails } from '@/modules/fitting/ui/loadExportDetails';
import type { FitTab, useFitBase } from '@/modules/fitting/ui/useFitBase';
import type { useFitImport } from '@/modules/fitting/ui/useFitImport';
import type { useFitSaved } from '@/modules/fitting/ui/useFitSaved';
import type { useFitTabs } from '@/modules/fitting/ui/useFitTabs';

export type FitEsiDeps = Pick<
  ReturnType<typeof useFitBase>,
  | 'tabs'
  | 'activeTabId'
  | 'activeTab'
  | 'activeId'
  | 'fit'
  | 'fitName'
  | 'history'
  | 'hasShip'
  | 'fittingStore'
  | 'mode'
  | 'showBrowser'
  | 'flash'
  | 'i18n'
  | 'router'
> &
  Pick<ReturnType<typeof useFitTabs>, 'activateTab' | 'closeTab' | 'persistTabs' | 'clone'> &
  Pick<ReturnType<typeof useFitSaved>, 'saveFit' | 'removeSaved'> &
  Pick<ReturnType<typeof useFitImport>, 'openCharacterFitting'>;

/** 左侧列表里的一个角色 */
export interface EsiFitSection {
  id: number;
  name: string;
  scopes: string[];
  needsLogin: boolean;
  canRead: boolean;
  canWrite: boolean;
  loading: boolean;
  error?: string;
  /** 还没读到时为空 */
  list?: EsiFitting[];
}

/** “另存为”的目标：角色编号，或浏览器本地 */
export type SaveTarget = number | 'local';

/** “另存为”里填的内容 */
export interface SaveForm {
  target: SaveTarget;
  name: string;
  /** 游戏里的原文，只有存进游戏时才用 */
  description: string;
  /** 覆盖当前装配对应的那一份，不另存 */
  overwrite: boolean;
}

export interface FitQuestion {
  text: string;
  action: string;
}

/** 去文本编辑器时记下的：哪个标签页、“另存为”填到哪里 */
interface EditorContext {
  tabId: string;
  form: SaveForm;
}

/**
 * 角色的游戏内装配：左侧列表、一步保存、另存为、删除。
 *
 * ESI 不能修改装配，“保存”是先新建、确认成功后再删旧的，编号会变，列表和标签页跟着换。
 * 同一角色的读写排队执行，免得保存期间读到的旧列表盖掉刚保存的结果。
 */
export function useFitEsi(deps: FitEsiDeps) {
  const {
    tabs,
    activeTabId,
    activeTab,
    activeId,
    fit,
    fitName,
    history,
    hasShip,
    fittingStore,
    mode,
    showBrowser,
    flash,
    i18n,
    router,
    activateTab,
    closeTab,
    persistTabs,
    clone,
    saveFit,
    removeSaved,
    openCharacterFitting,
  } = deps;
  const tokens = useTokenStore();

  const lists = ref<Record<number, EsiFitting[]>>({});
  const loading = ref<Record<number, boolean>>({});
  const loadErrors = ref<Record<number, string | undefined>>({});
  /** 正在打开、保存或删除：这时不接受其他操作，标签页的内容和编号才对得上 */
  const busy = ref(false);
  /** 保存和删除的问题，一直显示到用户关掉 */
  const esiNotice = ref<string>();
  const showSaveAs = ref(false);
  const saveForm = ref<SaveForm>();

  const sections = computed<EsiFitSection[]>(() =>
    tokens.characters.map(({ id, name, scopes, needsLogin }) => ({
      id,
      name,
      scopes,
      needsLogin,
      canRead: !needsLogin && scopes.includes(SCOPE_FITTINGS_READ),
      canWrite: !needsLogin && scopes.includes(SCOPE_FITTINGS_WRITE),
      loading: loading.value[id] ?? false,
      error: loadErrors.value[id],
      list: lists.value[id],
    })),
  );
  const sectionOf = (id: number) => sections.value.find((entry) => entry.id === id);
  /** 游戏内装配用到的舰船，供“只显示有装配的舰船” */
  const esiShipTypes = computed(() => [
    ...new Set(sections.value.flatMap(({ list }) => (list ?? []).map((row) => row.ship_type_id))),
  ]);

  const errorText = (error: unknown): string => {
    if (isEsiRequestError(error)) {
      if (isAuthError(error.kind)) {
        return i18n.t(`fitting.character.error.${error.kind}`);
      }
      if (error.kind === 'rateLimited') {
        return i18n.t('fitting.character.error.rateLimited', {
          seconds: error.retryAfterSeconds ?? 60,
        });
      }
    }
    return i18n.t('fitting.character.error.other', {
      message: error instanceof Error ? error.message : String(error),
    });
  };

  /* ---------- 确认框 ---------- */
  const question = ref<FitQuestion>();
  let resolveQuestion: ((ok: boolean) => void) | undefined;
  const answer = (ok: boolean) => {
    question.value = undefined;
    resolveQuestion?.(ok);
    resolveQuestion = undefined;
  };
  const ask = (text: string, action: string): Promise<boolean> => {
    answer(false);
    question.value = { text, action };
    return new Promise((resolve) => {
      resolveQuestion = resolve;
    });
  };

  /* ---------- 读取 ---------- */
  const queues = new Map<number, Promise<unknown>>();
  const enqueue = <T>(id: number, task: () => Promise<T>): Promise<T> => {
    const run = (queues.get(id) ?? Promise.resolve()).then(task);
    queues.set(
      id,
      run.catch(() => undefined),
    );
    return run;
  };

  /** ESI 的缓存没过期时直接用本机缓存，不会多发请求 */
  const loadList = async (id: number) => {
    if (loading.value[id] || !sectionOf(id)?.canRead) {
      return;
    }
    loading.value[id] = true;
    loadErrors.value[id] = undefined;
    try {
      // 在队列里就写进列表，排在后面的保存才会改到它
      await enqueue(id, async () => {
        lists.value[id] = await listFittings(id);
      });
    } catch (error) {
      loadErrors.value[id] = errorText(error);
    } finally {
      loading.value[id] = false;
    }
  };
  watch(
    () =>
      sections.value
        .filter((entry) => entry.canRead)
        .map((entry) => entry.id)
        .join(),
    () => {
      for (const { id, canRead, list } of sections.value) {
        if (canRead && !list) {
          void loadList(id);
        }
      }
    },
    { immediate: true },
  );

  /** 写入后直接改列表：ESI 的列表要到缓存过期才更新 */
  const patchList = (id: number, removedId?: number, added?: EsiFitting) => {
    const current = lists.value[id];
    if (current) {
      lists.value[id] = [
        ...current.filter((entry) => entry.fitting_id !== removedId),
        ...(added ? [added] : []),
      ];
    }
  };

  /* ---------- 有没有改动 ---------- */
  /** 和游戏里那一份不同的标签页（只看对应着游戏内装配的） */
  const unsavedTabs = computed(
    () =>
      new Set(
        tabs.value
          .filter((tab) => {
            if (!tab.esi) {
              return false;
            }
            const current =
              tab.id === activeTabId.value
                ? fitSignature(fit.value, fitName.value)
                : fitSignature(tab.fit, tab.name);
            return tab.esi.signature !== current;
          })
          .map((tab) => tab.id),
      ),
  );

  /* ---------- 打开 ---------- */
  /**
   * 已经打开的切到那个标签页（保留没保存的改动）。否则：当前标签页是打开后没动过的游戏内装配就
   * 直接换掉，像游戏里那样在列表里逐个看，不会占满标签页；动过的留着，另开标签页（加成、
   * 环境、开关状态和突变数值存不进游戏，保存过的也可能还有这些）。
   */
  const openEsi = async (characterId: number, fitting: EsiFitting) => {
    if (busy.value) {
      return;
    }
    const existing = tabs.value.find(
      (tab) => tab.esi?.characterId === characterId && tab.esi.fittingId === fitting.fitting_id,
    );
    if (existing) {
      activateTab(existing.id);
    } else {
      busy.value = true;
      try {
        const opened = await openCharacterFitting(fitting, characterId, () => {
          const tab = activeTab.value;
          return (
            Boolean(tab?.esi) &&
            !unsavedTabs.value.has(tab!.id) &&
            history.entries.value.length <= 1
          );
        });
        if (!opened) {
          return;
        }
      } catch (error) {
        esiNotice.value = error instanceof Error ? error.message : String(error);
        return;
      } finally {
        busy.value = false;
      }
    }
    if (mode.value !== 'desktop') {
      showBrowser.value = false;
    }
  };

  /* ---------- 保存 ---------- */
  const rename = (tab: FitTab, name: string) => {
    tab.name = name;
    if (tab.id === activeTabId.value) {
      fitName.value = name;
    }
  };
  const setSavedId = (tab: FitTab, savedId?: string) => {
    tab.savedId = savedId;
    if (tab.id === activeTabId.value) {
      activeId.value = savedId;
    }
  };

  /**
   * 把当前装配写到角色，成功后返回对应的标签页（保存期间关掉了就没有）；没存成返回 false。
   * `oldId` 是保存成功后要删掉的旧装配。
   */
  const write = async (
    tabId: string,
    characterId: number,
    name: string,
    description: string,
    oldId?: number,
  ): Promise<FitTab | undefined | false> => {
    const snapshot = clone(fit.value) as EsfFit;
    busy.value = true;
    esiNotice.value = undefined;
    try {
      const body = buildEsiFitting(snapshot, name, description, await loadExportDetails(snapshot));
      const problem = esiFittingProblem(body);
      if (problem) {
        esiNotice.value = i18n.t(`fitting.character.problem.${problem}`, {
          count: problem === 'description' ? markupLength(description) : body.items.length,
          max: FITTING_LIMITS[problem === 'name' || problem === 'description' ? problem : 'items'],
        });
        return false;
      }
      const { created, deleteError } = await enqueue(characterId, async () => {
        const result =
          oldId === undefined
            ? { created: await createFitting(characterId, body), deleteError: undefined }
            : { deleteError: undefined, ...(await replaceFitting(characterId, oldId, body)) };
        patchList(characterId, result.deleteError ? undefined : oldId, result.created);
        return result;
      });
      const tab = tabs.value.find((entry) => entry.id === tabId);
      const oldName = tab?.esi?.name ?? name;
      if (tab) {
        // 名称不在这里改：保存期间用户可能又改过，那算新的改动
        tab.esi = {
          characterId,
          fittingId: created.fitting_id,
          name: created.name,
          description: created.description,
          signature: fitSignature(snapshot, name),
        };
        persistTabs();
      }
      if (deleteError) {
        esiNotice.value = i18n.t('fitting.character.deleteOldFailed', {
          name: oldName,
          reason: errorText(deleteError),
        });
      } else {
        flash(
          i18n.t('fitting.character.synced', { character: sectionOf(characterId)?.name ?? '' }),
        );
      }
      return tab;
    } catch (error) {
      esiNotice.value = isUnknownOutcome(error)
        ? i18n.t('fitting.character.unknown')
        : errorText(error);
      return false;
    } finally {
      busy.value = false;
    }
  };

  const openSaveAs = () => {
    if (!hasShip.value) {
      flash(i18n.t('fitting.window.emptyShipTitle'));
      return;
    }
    esiNotice.value = undefined;
    saveForm.value = undefined;
    showSaveAs.value = true;
  };

  /** 描述在完整的文本编辑器里改；回来后接着填“另存为” */
  const FITTING_PATH = '/fitting';
  const editInFull = (form: SaveForm) => {
    const tabId = activeTabId.value;
    if (!tabId) {
      return;
    }
    persistTabs();
    const context: EditorContext = { tabId, form };
    void openTextEditor(router, {
      markup: form.description,
      use: 'fitting',
      name: form.name,
      back: { path: FITTING_PATH, context },
    });
  };
  /** 恢复标签页之后调用 */
  const resumeEditing = () => {
    const back = takeReturnedText(FITTING_PATH);
    if (!back) {
      return;
    }
    const { tabId, form } = back.context as EditorContext;
    if (!tabs.value.some((tab) => tab.id === tabId)) {
      esiNotice.value = i18n.t('fitting.character.tabGone');
      return;
    }
    activateTab(tabId);
    saveForm.value = { ...form, description: back.markup };
    showSaveAs.value = true;
  };

  /** 从游戏里打开的直接同步回去，其他的存在浏览器本地 */
  const save = async () => {
    const tab = activeTab.value;
    const link = tab?.esi;
    if (!tab || !link || !hasShip.value) {
      saveFit();
      return;
    }
    if (busy.value) {
      return;
    }
    if (!unsavedTabs.value.has(tab.id)) {
      flash(i18n.t('fitting.character.unchanged'));
      return;
    }
    if (!sectionOf(link.characterId)?.canWrite) {
      openSaveAs();
      return;
    }
    // 突变数值存不进游戏，先问一句
    const count = mutatedCount(fit.value);
    if (
      count > 0 &&
      !(await ask(
        i18n.t('fitting.character.mutated', { count }),
        i18n.t('fitting.character.saveAnyway'),
      ))
    ) {
      return;
    }
    await write(tab.id, link.characterId, fitName.value, link.description, link.fittingId);
  };

  /**
   * 存成新的一份（或覆盖原来那份），当前标签页之后就对应它。对话框里已经写明角色、名称、描述
   * 和会丢什么，不再另外确认
   */
  const saveAs = async ({ target, name, description, overwrite }: SaveForm) => {
    const tab = activeTab.value;
    if (!tab || !hasShip.value || busy.value) {
      return;
    }
    if (target === 'local') {
      const record = fittingStore.save(name, fit.value, undefined);
      tab.esi = undefined;
      setSavedId(tab, record.id);
      rename(tab, name);
      persistTabs();
      flash(i18n.t('fitting.window.saved'));
    } else {
      const saved = await write(
        tab.id,
        target,
        name,
        description,
        overwrite && tab.esi?.characterId === target ? tab.esi.fittingId : undefined,
      );
      if (saved === false) {
        return;
      }
      if (saved) {
        setSavedId(saved, undefined);
        rename(saved, name.trim());
        persistTabs();
      }
    }
    showSaveAs.value = false;
  };

  /* ---------- 删除和关闭 ---------- */
  const removeEsi = async (characterId: number, fittingId: number, name: string) => {
    const ok = await ask(
      i18n.t('fitting.character.confirmRemove', { name }),
      i18n.t('fitting.character.remove'),
    );
    if (!ok || busy.value) {
      return;
    }
    busy.value = true;
    esiNotice.value = undefined;
    try {
      await enqueue(characterId, async () => {
        await deleteFitting(characterId, fittingId);
        patchList(characterId, fittingId);
      });
      for (const tab of tabs.value) {
        if (tab.esi?.characterId === characterId && tab.esi.fittingId === fittingId) {
          tab.esi = undefined;
        }
      }
      persistTabs();
      flash(i18n.t('fitting.character.removed', { name }));
    } catch (error) {
      esiNotice.value = errorText(error);
    } finally {
      busy.value = false;
    }
  };

  const canRemove = computed(() => {
    const link = activeTab.value?.esi;
    return link ? Boolean(sectionOf(link.characterId)?.canWrite) : Boolean(activeId.value);
  });
  const removeCurrent = async () => {
    const link = activeTab.value?.esi;
    if (link) {
      await removeEsi(link.characterId, link.fittingId, link.name);
    } else {
      removeSaved();
    }
  };

  /** 有没同步的改动时先问；切换标签页不会丢改动，不用问 */
  const requestCloseTab = async (id: string) => {
    if (
      unsavedTabs.value.has(id) &&
      !(await ask(i18n.t('fitting.character.confirmClose'), i18n.t('fitting.window.closeTab')))
    ) {
      return;
    }
    closeTab(id);
  };

  return {
    sections,
    esiShipTypes,
    busy,
    esiNotice,
    showSaveAs,
    saveForm,
    editInFull,
    resumeEditing,
    question,
    answer,
    unsavedTabs,
    loadList,
    openEsi,
    save,
    openSaveAs,
    saveAs,
    removeEsi,
    canRemove,
    removeCurrent,
    requestCloseTab,
  };
}
