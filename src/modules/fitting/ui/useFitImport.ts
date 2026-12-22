import {
  extractEsfLink,
  detectImportFormat,
  hasDroneMutation,
  normalizeEft,
} from '@/modules/fitting/domain/importDetect';
import { getEngineClient } from '@/modules/fitting/domain/engine/client';
import { computed, watch } from 'vue';
import type { Fit as EsfFit } from '@eveshipfit/dogma-engine';
import { normalizeBays } from '@/modules/fitting/domain/model';
import { newFitTarget } from '@/modules/fitting/domain/tabs';
import { parseFittingXml, xmlSlots } from '@/modules/fitting/domain/formats';
import { findTypeByExactName, getDogmaAttributes, getTypeDogma, getType } from '@/core/sde';
import { normalizeDna } from '@/modules/fitting/domain/dna';
import { parseEft } from '@/modules/fitting/domain/eft';
import { decodeEft } from '@/shared/fit/fit';
import { fetchCharacterFittings, type EsiFittingSummary } from '@/core/esi/character';
import { useFitPlace } from '@/modules/fitting/ui/useFitPlace';
import { useFitBase } from '@/modules/fitting/ui/useFitBase';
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
    | 'esiToken'
    | 'esiCharacterID'
    | 'esiError'
    | 'esiLoading'
    | 'esiFittings'
    | 'shipDogma'
    | 'shipCapacity'
  > &
  Pick<ReturnType<typeof useFitTabs>, 'closeBay' | 'newTab' | 'clone' | 'persist'> &
  Pick<ReturnType<typeof useFitEngine>, 'recalculate'> &
  Pick<ReturnType<typeof useFitModes>, 'loadShipModes'>;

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
    esiToken,
    esiCharacterID,
    esiError,
    esiLoading,
    esiFittings,
    shipDogma,
    shipCapacity,
    closeBay,
    newTab,
    clone,
    persist,
    recalculate,
    loadShipModes,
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

  /** 导入成功的提示；EFT 里有突变无人机时说明按原版计算 */
  const importedMessage = (format: string, text = ''): string => {
    const message = i18n.t('fitting.window.imported', { format });
    return format === 'EFT' && hasDroneMutation(text)
      ? `${message} · ${i18n.t('fitting.window.droneMutationIgnored')}`
      : message;
  };

  /** 装配弹窗的“导入装配工具”：/fitting?eft=<base64url 的 EFT 文本> */
  const eftFromQuery = async () => {
    const encoded = new URLSearchParams(window.location.search).get('eft');
    if (!encoded) {
      return;
    }
    try {
      const text = decodeEft(encoded);
      const imported = await getEngineClient().importEft('eft', normalizeEft(text), {
        ...skillStore.skills,
      });
      if (!applyImported(imported, parseEft(text).fitName)) {
        // 标签页开满：保留链接，关掉一个后刷新即可导入
        flash(i18n.t('fitting.window.maxTabs'));
        return;
      }
      flash(importedMessage('EFT', text));
      const query = { ...route.query };
      delete query.eft;
      await router.replace({ query, hash: route.hash });
    } catch (err) {
      flash(err instanceof Error ? err.message : String(err));
    }
  };

  const importFromQuery = async () => {
    await eftFromQuery();
    const raw = new URLSearchParams(window.location.search).get('fit');
    if (!raw) {
      return;
    }
    const link = extractEsfLink(raw) ?? raw.replace(/^esf1:/i, '');
    try {
      const imported = await getEngineClient().importEft('esf', link, { ...skillStore.skills });
      if (!applyImported(imported)) {
        // 标签页开满：保留链接，关掉一个后刷新即可导入
        return;
      }
      flash(i18n.t('fitting.window.imported', { format: 'ESF' }));
      // 导入一次后从地址栏去掉，刷新不会重复导入
      const query = { ...route.query };
      delete query.fit;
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
  ]);

  const importPlaceholder = computed(() =>
    importFormat.value === 'esi'
      ? '{"name":"…","ship_type_id":587,"items":[…]}'
      : importFormat.value === 'dna'
        ? i18n.t('fitting.window.importDnaHint')
        : i18n.t('fitting.window.importHint'),
  );

  /** 导入永远不覆盖已有装配：当前标签页非空就开新标签页；开满时返回 false */
  const applyImported = (imported: EsfFit, name?: string): boolean => {
    closeBay();
    const { fit: next, launched } = normalizeBays(imported);
    if (newFitTarget(tabs.value.length, activeTab.value && fit.value) !== 'reuse') {
      return Boolean(
        newTab({
          fit: next,
          name,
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
      const rolls = entry.mutation?.attributes.map(
        ({ name, value }) => [attributeIDs.get(name), value] as const,
      );
      items.push({
        type_id: typeID,
        slot,
        state: 'active',
        quantity: entry.quantity,
        ...(base && rolls?.every(([id]) => id !== undefined)
          ? { mutation: { base, attributes: Object.fromEntries(rolls) } }
          : {}),
      } as EsfFit['items'][number]);
    }
    return { ship: { type_id: shipID }, name: parsed.name, items } as EsfFit;
  };

  const importFit = async () => {
    importError.value = undefined;
    try {
      const text = importText.value;
      const rawFormat =
        importFormat.value === 'auto'
          ? /^\s*(<\?xml|<fittings)/i.test(text)
            ? 'xml'
            : detectImportFormat(text)
          : importFormat.value;
      const format = rawFormat as 'eft' | 'dna' | 'xml' | 'esi' | 'esf';

      if (format === 'xml') {
        const imported = await buildXmlFit(text);
        if (!applyImported(imported, imported.name)) {
          importError.value = i18n.t('fitting.window.maxTabs');
          return;
        }
        showImport.value = false;
        importText.value = '';
        flash(i18n.t('fitting.window.imported', { format: 'XML' }));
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
      const imported = await getEngineClient().importEft(format, payload as string, {
        ...skillStore.skills,
      });
      const importedName =
        parsed?.fitName ??
        (typeof imported === 'object' && 'name' in imported && typeof imported.name === 'string'
          ? imported.name
          : undefined);
      if (!applyImported(imported, importedName)) {
        importError.value = i18n.t('fitting.window.maxTabs');
        return;
      }
      showImport.value = false;
      importText.value = '';
      flash(importedMessage(format.toUpperCase(), text));
    } catch (err) {
      importError.value = err instanceof Error ? err.message : String(err);
    }
  };

  const fetchEsiFittings = async () => {
    if (!esiToken.value.trim() || !esiCharacterID.value) {
      esiError.value = i18n.t('fitting.editor.esi.needInput');
      return;
    }
    esiLoading.value = true;
    esiError.value = undefined;
    try {
      esiFittings.value = await fetchCharacterFittings(esiCharacterID.value, esiToken.value);
    } catch (err) {
      esiError.value = err instanceof Error ? err.message : String(err);
    } finally {
      esiLoading.value = false;
    }
  };

  const importEsiFitting = async (fitting: EsiFittingSummary) => {
    try {
      const imported = await getEngineClient().importEft('esi', fitting, { ...skillStore.skills });
      if (!applyImported(imported, fitting.name)) {
        esiError.value = i18n.t('fitting.window.maxTabs');
        return;
      }
      showImport.value = false;
    } catch (err) {
      esiError.value = err instanceof Error ? err.message : String(err);
    }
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
    fetchEsiFittings,
    importEsiFitting,
  };
}
