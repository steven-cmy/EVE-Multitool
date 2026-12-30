import {
  extractEsfLink,
  detectImportFormat,
  normalizeEft,
} from '@/modules/fitting/domain/importDetect';
import { applyGroups, GROUPS_PARAM } from '@/modules/fitting/domain/weaponGroups';
import { getEngineClient } from '@/modules/fitting/domain/engine/client';
import { computed, watch } from 'vue';
import type { Fit as EsfFit } from '@eveshipfit/dogma-engine';
import { normalizeBays } from '@/modules/fitting/domain/model';
import { fitSignature } from '@/modules/fitting/domain/esiFitting';
import { newFitTarget } from '@/modules/fitting/domain/tabs';
import { findTypeByExactName, getTypeDogma, getType } from '@/core/sde';
import { parseEft } from '@/modules/fitting/domain/eft';
import { parseSingleItem } from '@/modules/fitting/domain/mutation';
import { attachEftMutations } from '@/modules/fitting/ui/resolveMutation';
import {
  attachScenario,
  type FitReading,
  type FitTextFormat,
  readFitText,
  settleImported,
} from '@/modules/fitting/ui/readFit';
import { useFitMutation } from '@/modules/fitting/ui/useFitMutation';
import { decodeEft } from '@/shared/fit/fit';
import { SCENARIO_PARAM } from '@/modules/fitting/domain/scenarioLink';
import type { EsiFitting } from '@/core/esi/fittings';
import { useFitPlace } from '@/modules/fitting/ui/useFitPlace';
import { useFitBase, type EsiFitLink } from '@/modules/fitting/ui/useFitBase';
import { useFitTabs } from '@/modules/fitting/ui/useFitTabs';
import { useFitEngine } from '@/modules/fitting/ui/useFitEngine';
import { useFitModes } from '@/modules/fitting/ui/useFitModes';

export type FitImportDeps = Pick<ReturnType<typeof useFitPlace>, 'onShip'> &
  Pick<
    ReturnType<typeof useFitBase>,
    | 'route'
    | 'router'
    | 'skillStore'
    | 'flash'
    | 'i18n'
    | 'importFormat'
    | 'tabs'
    | 'activeTab'
    | 'fit'
    | 'history'
    | 'fitName'
    | 'activeId'
    | 'conditions'
    | 'selected'
    | 'slotFilter'
    | 'importError'
    | 'importText'
    | 'showImport'
    | 'shipDogma'
    | 'shipCapacity'
    | 'isStructureType'
  > &
  Pick<ReturnType<typeof useFitTabs>, 'closeBay' | 'newTab' | 'replaceTab' | 'clone' | 'persist'> &
  Pick<ReturnType<typeof useFitEngine>, 'recalculate'> &
  Pick<ReturnType<typeof useFitModes>, 'loadShipModes'> &
  Pick<ReturnType<typeof useFitMutation>, 'importSingle'>;

export function useFitImport(deps: FitImportDeps) {
  const {
    onShip,
    route,
    router,
    skillStore,
    flash,
    i18n,
    importFormat,
    tabs,
    activeTab,
    fit,
    history,
    fitName,
    activeId,
    conditions,
    selected,
    slotFilter,
    importError,
    importText,
    showImport,
    shipDogma,
    shipCapacity,
    isStructureType,
    closeBay,
    newTab,
    replaceTab,
    clone,
    persist,
    recalculate,
    loadShipModes,
    importSingle,
  } = deps;
  /** 物品详情页“装配”按钮：/fitting?ship=<typeID> 选中该舰船（空标签页复用，否则开新标签页） */
  const shipFromQuery = async () => {
    const id = Number(new URLSearchParams(window.location.search).get('ship'));
    if (!Number.isInteger(id) || id <= 0) {
      return;
    }
    await onShip(id);
    const query = { ...route.query };
    delete query.ship;
    await router.replace({ query, hash: route.hash });
  };

  /** 读装配文字要用的：技能、哪些是建筑、出错时的文案 */
  const reading = (): FitReading => ({
    skills: { ...skillStore.skills },
    isStructureType,
    t: (key, named) => i18n.t(key, named ?? {}),
  });

  /** 导入成功的提示；有自动激活、跳过的物品或认不出突变的无人机时一并说明 */
  const importedMessage = (
    format: string,
    notes: { activated: number; skipped?: string[]; unresolved?: number },
  ): string => {
    const parts = [i18n.t('fitting.window.imported', { format })];
    if (notes.activated > 0) {
      parts.push(i18n.t('fitting.window.podActivated', { count: notes.activated }));
    }
    if (notes.skipped?.length) {
      parts.push(i18n.t('fitting.window.importSkipped', { names: notes.skipped.join(', ') }));
    }
    if (notes.unresolved) {
      parts.push(i18n.t('fitting.window.droneMutationIgnored'));
    }
    return parts.join(' · ');
  };

  /** 装配弹窗的“导入装配工具”：/fitting?eft=<base64url 的 EFT 文本> */
  const eftFromQuery = async () => {
    const encoded = new URLSearchParams(window.location.search).get('eft');
    if (!encoded) {
      return;
    }
    try {
      const text = decodeEft(encoded);
      const parsed = parseEft(text);
      const { fit: loaded, skipped } = await getEngineClient().importFit(
        'eft',
        normalizeEft(text),
        { ...skillStore.skills },
      );
      const { fit: imported, unresolved } = await attachEftMutations(loaded, parsed);
      const { settled, activated } = await settleImported(imported, isStructureType);
      if (!applyImported(settled, parsed.fitName)) {
        // 标签页开满：保留链接，关掉一个后刷新即可导入
        flash(i18n.t('fitting.window.maxTabs'));
        return;
      }
      flash(importedMessage('EFT', { activated, skipped, unresolved }));
      const query = { ...route.query };
      delete query.eft;
      await router.replace({ query, hash: route.hash });
    } catch (err) {
      flash(err instanceof Error ? err.message : String(err));
    }
  };

  const importFromQuery = async () => {
    await eftFromQuery();
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('fit');
    if (!raw) {
      return;
    }
    const link = extractEsfLink(raw) ?? raw.replace(/^esf1:/i, '');
    try {
      const { fit: imported } = await getEngineClient().importFit('esf', link, {
        ...skillStore.skills,
      });
      const { settled } = await settleImported(
        applyGroups(
          await attachScenario(imported, params.get(SCENARIO_PARAM), { ...skillStore.skills }),
          params.get(GROUPS_PARAM) ?? '',
        ),
        isStructureType,
        false,
      );
      if (!applyImported(settled)) {
        // 标签页开满：保留链接，关掉一个后刷新即可导入
        return;
      }
      flash(i18n.t('fitting.window.imported', { format: 'ESF' }));
      // 导入一次后从地址栏去掉，刷新不会重复导入
      const query = { ...route.query };
      delete query.fit;
      delete query[SCENARIO_PARAM];
      delete query[GROUPS_PARAM];
      await router.replace({ query, hash: route.hash });
    } catch (err) {
      flash(err instanceof Error ? err.message : String(err));
    }
  };

  const importFormatOptions = computed(() => [
    { value: 'auto', label: i18n.t('fitting.editor.importFormat.auto') },
    { value: 'eft', label: i18n.t('fitting.editor.importFormat.eft') },
    { value: 'dna', label: i18n.t('fitting.editor.importFormat.dna') },
    { value: 'xml', label: 'XML' },
    { value: 'esi', label: i18n.t('fitting.editor.importFormat.esi') },
    { value: 'esf', label: i18n.t('fitting.editor.importFormat.esf') },
    { value: 'item', label: i18n.t('fitting.editor.importFormat.item') },
  ]);

  const importPlaceholder = computed(() =>
    importFormat.value === 'esi'
      ? '{"name":"…","ship_type_id":587,"items":[…]}'
      : importFormat.value === 'dna'
        ? i18n.t('fitting.window.importDnaHint')
        : importFormat.value === 'item'
          ? i18n.t('fitting.mutation.importHint')
          : i18n.t('fitting.window.importHint'),
  );

  /** 导入永远不覆盖已有装配：当前标签页非空就开新标签页；开满时返回 false */
  const applyImported = (
    imported: EsfFit,
    name?: string,
    esi?: EsiFitLink,
    replaceCurrent = false,
  ): boolean => {
    closeBay();
    const { fit: next, launched } = normalizeBays(imported);
    const reuse = newFitTarget(tabs.value.length, activeTab.value && fit.value) === 'reuse';
    const replace = replaceCurrent || (reuse && esi !== undefined);
    if (replace || !reuse) {
      return Boolean(
        (replace ? replaceTab : newTab)({
          fit: next,
          name,
          esi,
          history: [{ fit: clone(next), label: 'import', at: Date.now() }],
          activeFighters: launched,
        }),
      );
    }
    fit.value = next;
    history.record(next, 'import');
    if (name) {
      fitName.value = name;
    }
    activeId.value = undefined;
    if (activeTab.value) {
      activeTab.value.esi = esi;
    }
    conditions.activeDrones.value = {};
    conditions.activeFighters.value = launched;
    selected.value = [];
    slotFilter.value = undefined;
    persist();
    void recalculate();
    return true;
  };

  /**
   * 单件深渊装备（游戏物品链接 / PyFa 的单件文本）装进当前装配；不是单件时返回 false。
   * 自动识别时三行文本的第一行必须真是物品名，否则交给后面按整套装配报错。
   */
  const importItem = async (text: string): Promise<boolean> => {
    const explicit = importFormat.value === 'item';
    const looksLikeFit =
      /^\s*(<\?xml|<fittings|\[)/i.test(text) || detectImportFormat(text) !== 'eft';
    if (!explicit && (importFormat.value !== 'auto' || looksLikeFit)) {
      return false;
    }
    const single = parseSingleItem(text);
    if (!single) {
      if (explicit) {
        throw new Error(i18n.t('fitting.mutation.notItem'));
      }
      return false;
    }
    if (!explicit && single.kind === 'text' && !(await findTypeByExactName(single.baseName))) {
      return false;
    }
    const name = await importSingle(single);
    showImport.value = false;
    importText.value = '';
    flash(i18n.t('fitting.mutation.added', { name }));
    return true;
  };

  const importFit = async () => {
    importError.value = undefined;
    try {
      const text = importText.value;
      if (await importItem(text)) {
        return;
      }
      const format = importFormat.value === 'auto' ? undefined : importFormat.value;
      const read = await readFitText(text, reading(), format as FitTextFormat | undefined);
      if (!applyImported(read.fit, read.name)) {
        importError.value = i18n.t('fitting.window.maxTabs');
        return;
      }
      showImport.value = false;
      importText.value = '';
      flash(importedMessage(read.format.toUpperCase(), read));
    } catch (err) {
      importError.value = err instanceof Error ? err.message : String(err);
    }
  };

  /**
   * 打开角色保存在游戏里的装配，并记下它的来源；标签页开满时返回 false。
   * `replaceCurrent` 在导入完成后才判断：这期间当前标签页可能又有改动。
   */
  const openCharacterFitting = async (
    fitting: EsiFitting,
    characterId: number,
    replaceCurrent: () => boolean = () => false,
  ): Promise<boolean> => {
    // 列表是 Vue 响应式对象，不能直接传给 Worker
    const payload = JSON.parse(JSON.stringify(fitting)) as EsiFitting;
    const { fit: imported } = await getEngineClient().importFit('esi', payload, {
      ...skillStore.skills,
    });
    const { settled, activated } = await settleImported(imported, isStructureType);
    const { fitting_id: fittingId, name, description } = fitting;
    const signature = fitSignature(settled, name);
    const link = { characterId, fittingId, name, description, signature };
    if (!applyImported(settled, name, link, replaceCurrent())) {
      return false;
    }
    flash(importedMessage('ESI', { activated }));
    return true;
  };

  /* ---------- 联动 ---------- */
  watch(
    () => fit.value.ship.type_id,
    async (typeID) => {
      if (typeID <= 0) {
        shipDogma.value = undefined;
        shipCapacity.value = 0;
        return;
      }
      shipDogma.value = undefined;
      const [dogma, shipType] = await Promise.all([getTypeDogma(typeID), getType(typeID)]);
      if (fit.value.ship.type_id !== typeID) {
        return;
      }
      shipDogma.value = dogma;
      shipCapacity.value = shipType?.capacity ?? 0;
      void loadShipModes(typeID, shipType);
    },
    { immediate: true },
  );
  return {
    shipFromQuery,
    importFromQuery,
    importFormatOptions,
    importPlaceholder,
    importFit,
    openCharacterFitting,
  };
}
