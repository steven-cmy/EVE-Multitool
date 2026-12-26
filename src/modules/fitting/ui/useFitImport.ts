import {
  extractEsfLink,
  detectImportFormat,
  normalizeEft,
} from '@/modules/fitting/domain/importDetect';
import { applyGroups, extractGroups, GROUPS_PARAM } from '@/modules/fitting/domain/weaponGroups';
import { getEngineClient } from '@/modules/fitting/domain/engine/client';
import { computed, watch } from 'vue';
import type { Fit as EsfFit } from '@eveshipfit/dogma-engine';
import { normalizeBays } from '@/modules/fitting/domain/model';
import { boosterItems, implantItems, podToCargo, settlePod } from '@/modules/fitting/domain/pod';
import { loadPodSlots } from '@/modules/fitting/ui/loadPodSlots';
import { fitSignature } from '@/modules/fitting/domain/esiFitting';
import { newFitTarget } from '@/modules/fitting/domain/tabs';
import { parseFittingXml, xmlSlots } from '@/modules/fitting/domain/formats';
import { findTypeByExactName, getDogmaAttributes, getTypeDogma, getType } from '@/core/sde';
import { normalizeDna } from '@/modules/fitting/domain/dna';
import { parseEft } from '@/modules/fitting/domain/eft';
import { parseSingleItem } from '@/modules/fitting/domain/mutation';
import { attachEftMutations } from '@/modules/fitting/ui/resolveMutation';
import { useFitMutation } from '@/modules/fitting/ui/useFitMutation';
import { decodeEft } from '@/shared/fit/fit';
import { withScenario } from '@/modules/fitting/domain/scenario';
import {
  decodeScenario,
  extractScenario,
  SCENARIO_PARAM,
} from '@/modules/fitting/domain/scenarioLink';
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

  /**
   * 导入前整理脑插 / 增效剂：货柜里的各移一件到空着的对应槽位，多余的和同槽位冲突的留在货柜。
   * 分享链接本身写明了哪些激活、哪些在货柜，保持原样（`activateCargo` 传 false）。
   */
  const settleImported = async (imported: EsfFit, activateCargo = true) => {
    if (isStructureType(imported.ship.type_id)) {
      return { settled: podToCargo(imported), activated: 0 };
    }
    const count = (target: EsfFit) => implantItems(target).length + boosterItems(target).length;
    const settled = settlePod(imported, await loadPodSlots(imported), activateCargo);
    return {
      settled,
      activated: activateCargo ? Math.max(0, count(settled) - count(imported)) : 0,
    };
  };

  /** 分享链接里的附加条件（指挥加成等）加到装配上；没有这个参数时原样返回 */
  const attachScenario = async (imported: EsfFit, encoded: string | undefined | null) =>
    encoded
      ? withScenario(
          imported,
          await decodeScenario(encoded, async (esf) => {
            const { fit: own } = await getEngineClient().importFit('esf', esf, {
              ...skillStore.skills,
            });
            return own;
          }),
        )
      : imported;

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
      const { settled, activated } = await settleImported(imported);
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
          await attachScenario(imported, params.get(SCENARIO_PARAM)),
          params.get(GROUPS_PARAM) ?? '',
        ),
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

  const buildXmlFit = async (text: string): Promise<EsfFit> => {
    const parsed = parseFittingXml(text)[0];
    if (!parsed) {
      throw new Error(i18n.t('fitting.errors.xmlEmpty'));
    }
    const shipID = await findTypeByExactName(parsed.ship);
    if (!shipID) {
      throw new Error(i18n.t('fitting.errors.unknownShip', { name: parsed.ship }));
    }
    const entries = xmlSlots(parsed).items;
    const attributeIDs = entries.some((entry) => entry.mutation)
      ? new Map([...(await getDogmaAttributes())].map(([id, row]) => [row.name, id]))
      : new Map<string, number>();
    const items: EsfFit['items'] = [];
    for (const entry of entries) {
      const typeID = await findTypeByExactName(entry.typeName);
      if (!typeID) {
        continue;
      }
      const slot = entry.kind
        ? { type: entry.kind, index: entry.index ?? 0 }
        : entry.special === 'drone'
          ? { type: 'drone_bay' as const }
          : entry.special === 'fighter'
            ? { type: 'fighter_bay' as const }
            : { type: 'cargo' as const };
      // 原版装备或某个属性认不出时不带突变，按没有属性值的深渊装备处理（标为无效，不会算错）
      const base = entry.mutation && (await findTypeByExactName(entry.mutation.base));
      const mutaplasmid =
        entry.mutation?.mutaplasmid && (await findTypeByExactName(entry.mutation.mutaplasmid));
      const rolls = entry.mutation?.attributes.map(
        ({ name, value }) => [attributeIDs.get(name), value] as const,
      );
      items.push({
        type_id: typeID,
        slot,
        state: 'active',
        quantity: entry.quantity,
        ...(base && rolls?.every(([id]) => id !== undefined)
          ? {
              mutation: {
                base,
                attributes: Object.fromEntries(rolls),
                ...(mutaplasmid ? { mutaplasmid } : {}),
              },
            }
          : {}),
      } as EsfFit['items'][number]);
    }
    return { ship: { type_id: shipID }, name: parsed.name, items } as EsfFit;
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
      const rawFormat =
        importFormat.value === 'auto'
          ? /^\s*(<\?xml|<fittings)/i.test(text)
            ? 'xml'
            : detectImportFormat(text)
          : importFormat.value;
      const format = rawFormat as 'eft' | 'dna' | 'xml' | 'esi' | 'esf';

      if (format === 'xml') {
        const imported = await buildXmlFit(text);
        const { settled, activated } = await settleImported(imported);
        if (!applyImported(settled, imported.name)) {
          importError.value = i18n.t('fitting.window.maxTabs');
          return;
        }
        showImport.value = false;
        importText.value = '';
        flash(importedMessage('XML', { activated }));
        return;
      }

      let payload: string | object = text;
      if (format === 'esf') {
        const link = extractEsfLink(text);
        if (!link) {
          throw new Error(i18n.t('fitting.window.importBadLink'));
        }
        payload = link;
      } else if (format === 'dna') {
        payload = normalizeDna(text);
      } else if (format === 'esi') {
        payload = JSON.parse(text) as object;
      } else if (format === 'eft') {
        payload = normalizeEft(text);
      }

      const parsed = format === 'eft' ? parseEft(text) : undefined;
      const { fit: loaded, skipped } = await getEngineClient().importFit(
        format,
        payload as string,
        {
          ...skillStore.skills,
        },
      );
      const { fit: imported, unresolved } = parsed
        ? await attachEftMutations(loaded, parsed)
        : {
            fit:
              format === 'esf'
                ? applyGroups(
                    await attachScenario(loaded, extractScenario(text)),
                    extractGroups(text) ?? '',
                  )
                : loaded,
            unresolved: 0,
          };
      const importedName =
        parsed?.fitName ??
        (typeof imported === 'object' && 'name' in imported && typeof imported.name === 'string'
          ? imported.name
          : undefined);
      const { settled, activated } = await settleImported(imported, format !== 'esf');
      if (!applyImported(settled, importedName)) {
        importError.value = i18n.t('fitting.window.maxTabs');
        return;
      }
      showImport.value = false;
      importText.value = '';
      flash(importedMessage(format.toUpperCase(), { activated, skipped, unresolved }));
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
    const { settled, activated } = await settleImported(imported);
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
