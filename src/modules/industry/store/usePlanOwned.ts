import { computed, ref, watch } from 'vue';
import { filterAssets, type EsiAssetRow } from '@/core/esi/characterData';
import { resolveStationNames, isStructureId } from '@/core/esi/names';
import { SCOPE_ASSETS, SCOPE_BLUEPRINTS } from '@/core/esi/scopes';
import { findTypeByExactName } from '@/core/sde';
import { useCharacterStore, type RefreshResult } from '@/modules/character';
import { usePlanStore } from '@/modules/industry/store/PlanStore';
import { useTokenStore } from '@/core/sso/TokenStore';
import {
  finishBlueprintPaste,
  finishStockPaste,
  libraryFromEsi,
  mergeLibrary,
  mergeStock,
  parseBlueprintPaste,
  parseLibraryJson,
  parseStockPaste,
  serializeLibrary,
  stockFromAssets,
  type Library,
  type Stock,
} from '@/modules/industry/domain/plan/library';
import { loadBlueprintMap } from '@/modules/industry/store/useBlueprintTable';

export type OwnedKind = 'blueprints' | 'assets';
const SCOPE_OF: Record<OwnedKind, string> = { blueprints: SCOPE_BLUEPRINTS, assets: SCOPE_ASSETS };

export interface LocationOption {
  id: number;
  /** 直接放在这个位置的物品条数 */
  count: number;
  name?: string;
  structure: boolean;
}

/**
 * 蓝图库与库存：ESI（可多个已登录角色合并，增量授权，手动刷新带最小间隔）+ 手填 / 粘贴 / JSON。
 * 没有授权时不请求，界面给「授权此功能」的链接并退回手填。计算只通过 `library` / `stock` 两个值进计划。
 */
export function usePlanOwned() {
  const store = usePlanStore();
  const tokens = useTokenStore();
  const characters = useCharacterStore();

  const accounts = computed(() => tokens.characters);
  /** 参与的角色：勾选的已登录角色；没勾选就用当前角色 */
  const selectedIds = computed(() => {
    const known = new Set(accounts.value.map((entry) => entry.id));
    const chosen = store.state.ownedCharacterIds.filter((id) => known.has(id));
    if (chosen.length > 0) return chosen;
    return tokens.activeId ? [tokens.activeId] : [];
  });
  watch(
    selectedIds,
    (ids) => {
      for (const id of ids) void characters.load(id);
    },
    { immediate: true },
  );

  const scopedIds = (kind: OwnedKind) =>
    selectedIds.value.filter((id) => accounts.value.find((entry) => entry.id === id)?.scopes.includes(SCOPE_OF[kind]));
  const missing = (kind: OwnedKind) =>
    selectedIds.value.filter((id) => !accounts.value.find((entry) => entry.id === id)?.scopes.includes(SCOPE_OF[kind]));
  const nameOfCharacter = (id: number) => accounts.value.find((entry) => entry.id === id)?.name ?? String(id);

  // ---- 蓝图库 ----
  const esiLibrary = computed(() =>
    store.state.library.useEsi
      ? libraryFromEsi(scopedIds('blueprints').map((id) => characters.data[id]?.blueprints ?? []))
      : new Map(),
  );
  const library = computed<Library>(() => mergeLibrary(esiLibrary.value, store.state.library.manual));
  const libraryOf = (blueprintTypeID: number) => library.value.get(blueprintTypeID);

  // ---- 库存 ----
  const assetRows = computed<EsiAssetRow[]>(() => scopedIds('assets').flatMap((id) => characters.data[id]?.assets ?? []));
  /** 所选角色的全部资产，不管位置；没读过就没有 */
  const assetStock = computed<Stock | undefined>(() => (assetRows.value.length ? stockFromAssets(assetRows.value) : undefined));
  const esiStock = computed<Stock>(() => {
    if (!store.state.stock.useEsi) return {};
    const rows = filterAssets(assetRows.value, { locationIds: store.state.stock.locationIds });
    return stockFromAssets(rows);
  });
  const stock = computed<Stock | undefined>(() =>
    store.state.stock.enabled ? mergeStock(esiStock.value, store.state.stock.pasted) : undefined,
  );

  // ---- 位置选项（资产所在的顶层位置，NPC 站名从 ESI 匿名接口解析） ----
  const locationNames = ref(new Map<number, string>());
  const locationOptions = computed<LocationOption[]>(() => {
    const rows = assetRows.value;
    const itemIds = new Set(rows.map((row) => row.item_id));
    const counts = new Map<number, number>();
    for (const row of rows) {
      if (itemIds.has(row.location_id)) continue; // 在容器里：算在容器所在位置
      counts.set(row.location_id, (counts.get(row.location_id) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([id, count]) => ({ id, count, name: locationNames.value.get(id), structure: isStructureId(id) }))
      .sort((a, b) => b.count - a.count);
  });
  watch(
    () => locationOptions.value.map((option) => option.id).join(','),
    async () => {
      const ids = locationOptions.value.filter((option) => !option.structure).map((option) => option.id);
      if (ids.length === 0) return;
      const names = await resolveStationNames(ids).catch(() => new Map<number, string>());
      locationNames.value = new Map([...locationNames.value, ...names]);
    },
    { immediate: true },
  );

  // ---- 刷新 ----
  const busy = ref<Partial<Record<OwnedKind, boolean>>>({});
  const results = ref<Partial<Record<OwnedKind, Record<number, RefreshResult>>>>({});
  const waitMs = (kind: OwnedKind) =>
    Math.max(0, ...scopedIds(kind).map((id) => characters.waitMs(id, kind)));
  const updatedAt = (kind: OwnedKind) => {
    const times = scopedIds(kind).map((id) => characters.statusOf(id, kind).updatedAt ?? 0);
    return times.length > 0 && times.every((time) => time > 0) ? Math.min(...times) : undefined;
  };
  async function refresh(kind: OwnedKind) {
    busy.value = { ...busy.value, [kind]: true };
    const out: Record<number, RefreshResult> = {};
    try {
      for (const id of scopedIds(kind)) out[id] = await characters.refresh(id, kind);
    } finally {
      busy.value = { ...busy.value, [kind]: false };
      results.value = { ...results.value, [kind]: out };
    }
  }
  const errorOf = (kind: OwnedKind) => {
    for (const id of scopedIds(kind)) {
      const status = characters.statusOf(id, kind);
      if (status.error) return { id, kind: status.error, seconds: status.retryAfterSeconds };
    }
    return undefined;
  };
  const grantQuery = (kind: OwnedKind, redirect: string) => {
    const id = missing(kind)[0] ?? tokens.activeId ?? undefined;
    const current = accounts.value.find((entry) => entry.id === id)?.scopes ?? [];
    return { character: id, scope: [...new Set([...current, SCOPE_OF[kind]])].join(' '), redirect };
  };

  // ---- 导入 / 导出 ----
  /** 名称 / typeID → 蓝图 typeID（SDE 蓝图表里有的才算） */
  const blueprintResolver = async (refs: readonly (string | number)[]) => {
    const table = await loadBlueprintMap();
    const found = new Map<string | number, number | undefined>();
    for (const ref of new Set(refs)) {
      let id: number | undefined;
      if (typeof ref === 'number') id = ref;
      else id = (await findTypeByExactName(ref)) ?? (await findTypeByExactName(`${ref} Blueprint`));
      found.set(ref, id !== undefined && table.has(id) ? id : undefined);
    }
    return (ref: string | number) => found.get(ref);
  };
  const typeResolver = async (refs: readonly (string | number)[]) => {
    const found = new Map<string | number, number | undefined>();
    for (const ref of new Set(refs)) {
      found.set(ref, typeof ref === 'number' ? ref : await findTypeByExactName(ref));
    }
    return (ref: string | number) => found.get(ref);
  };

  async function importBlueprintPaste(text: string) {
    const parsed = parseBlueprintPaste(text);
    const resolve = await blueprintResolver(parsed.rows.map((row) => row.ref));
    const done = finishBlueprintPaste(parsed.rows, resolve);
    store.upsertBlueprints(done.blueprints);
    return { added: done.blueprints.length, skipped: parsed.skipped.length, unknown: done.unknown };
  }
  async function importLibraryJson(text: string) {
    const parsed = parseLibraryJson(text);
    const table = await loadBlueprintMap();
    const valid = parsed.blueprints.filter((entry) => table.has(entry.blueprintTypeID));
    store.upsertBlueprints(valid);
    return { added: valid.length, skipped: parsed.skipped, unknown: parsed.blueprints.length - valid.length };
  }
  const exportLibraryJson = () => serializeLibrary(store.state.library.manual);

  async function importStockPaste(text: string, add: boolean) {
    const parsed = parseStockPaste(text);
    const resolve = await typeResolver(parsed.rows.map((row) => row.ref));
    const done = finishStockPaste(parsed.rows, resolve);
    store.setPastedStock(done.stock, add);
    return { added: Object.keys(done.stock).length, skipped: parsed.skipped.length, unknown: done.unknown };
  }

  return {
    accounts,
    selectedIds,
    nameOfCharacter,
    scopedIds,
    missing,
    library,
    libraryOf,
    esiLibrary,
    stock,
    esiStock,
    assetStock,
    locationOptions,
    busy,
    results,
    waitMs,
    updatedAt,
    refresh,
    errorOf,
    grantQuery,
    importBlueprintPaste,
    importLibraryJson,
    exportLibraryJson,
    importStockPaste,
  };
}
