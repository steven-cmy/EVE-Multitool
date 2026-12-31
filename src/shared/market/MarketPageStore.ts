import { computed, ref, watch } from 'vue';
import { defineStore } from 'pinia';
import { DEFAULT_HUB_KEY, TRADE_HUBS, getTradeHub } from '@/core/capabilities/prices/hubs';
import type { MarketLocation } from '@/core/capabilities/prices/source';
import { getSystemRow } from '@/core/sde/industry';
import type { DefaultLocation } from '@/shared/market/defaultLocation';

/** 看所选星系、它所在的星域，还是所有已采集星域的聚合 */
export type MarketPageMode = 'hub' | 'region' | 'universe';

interface StoredSelection {
  mode: MarketPageMode;
  systemId: number;
  systemRegionId: number;
  /** 用户在市场页选过星系；没选过时每次打开页面都用默认位置 */
  chosen: boolean;
}

const STORAGE_KEY = 'market-page-location';
const DEFAULT_KEY = 'market-default-location';
/** 拆分之前和其他工具共用的存档 */
const LEGACY_KEY = 'market-location';

const readJson = (key: string): Record<string, unknown> | undefined => {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
};
const writeJson = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 忽略配额/隐私模式错误
  }
};

const positive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

const readDefaultLocation = (): DefaultLocation => {
  const parsed = readJson(DEFAULT_KEY);
  if (parsed?.kind === 'system' && positive(parsed.id)) return { kind: 'system', id: parsed.id };
  // 旧版本存过交易中心：星系就是它所在的星系
  const legacy =
    parsed?.kind === 'hub' && typeof parsed.key === 'string' ? getTradeHub(parsed.key) : undefined;
  return legacy ? { kind: 'system', id: legacy.systemId } : { kind: 'auto' };
};

const defaultHub = getTradeHub(DEFAULT_HUB_KEY)!;

const readSelection = (): StoredSelection => {
  const initial: StoredSelection = {
    mode: 'hub',
    systemId: defaultHub.systemId,
    systemRegionId: defaultHub.regionId,
    chosen: false,
  };
  const own = readJson(STORAGE_KEY);
  const legacy = own ? undefined : readJson(LEGACY_KEY);
  // 只有拆分之前的存档才带 universeTab；沿用当时的选择
  const saved = own ?? (legacy && 'universeTab' in legacy ? legacy : undefined);
  if (!saved) return initial;
  const mode = saved.mode === 'region' || saved.mode === 'universe' ? saved.mode : ('hub' as const);
  const chosen = own ? own.chosen === true : true;
  if (positive(saved.systemId) && positive(saved.systemRegionId)) {
    return { mode, systemId: saved.systemId, systemRegionId: saved.systemRegionId, chosen };
  }
  // 更旧的存档没有星系：用所选交易中心
  const hub = typeof saved.hubKey === 'string' ? getTradeHub(saved.hubKey) : undefined;
  return hub
    ? { mode, systemId: hub.systemId, systemRegionId: hub.regionId, chosen }
    : { ...initial, mode };
};

/** 市场浏览器自己的地点：任意星系加粒度，和其他工具的地点互不影响 */
export const useMarketPageStore = defineStore('MarketPageStore', () => {
  const stored = readSelection();
  /** 用户选的粒度，会记住 */
  const ownMode = ref<MarketPageMode>(stored.mode);
  /** 从别处的链接带来的粒度，只在这次打开时用，不记住 */
  const visiting = ref<MarketPageMode>();
  const mode = computed(() => visiting.value ?? ownMode.value);
  /** 星系和它的星域一起换，避免中间状态触发取价 */
  const system = ref({ id: stored.systemId, regionId: stored.systemRegionId });
  const chosen = ref(stored.chosen);

  const systemId = computed(() => system.value.id);

  const location = computed<MarketLocation>(() => {
    const { id, regionId } = system.value;
    if (mode.value === 'region') return { regionId };
    // 所选星系正好是交易中心时，用它的空间站（更精确）；全宇宙没有单一地点，也用所选星系
    const hub = TRADE_HUBS.find((entry) => entry.systemId === id);
    return hub ? { regionId, stationId: hub.stationId } : { regionId, systemId: id };
  });
  /** 地点变化的判断依据：任何影响取价的部分变了都不同 */
  const locationKey = computed(() => {
    const { regionId, stationId, systemId: inSystem } = location.value;
    return [mode.value, regionId, stationId ?? 0, inSystem ?? 0].join('|');
  });

  const setMode = (next: MarketPageMode) => {
    visiting.value = undefined;
    ownMode.value = next;
  };
  /** 不传时回到用户自己选的 */
  const visit = (next?: MarketPageMode) => {
    visiting.value = next;
  };

  // 查星域是异步的：连续换星系时只认最后一次
  let ticket = 0;
  const moveTo = async (id: number): Promise<void> => {
    const mine = ++ticket;
    const hub = TRADE_HUBS.find((entry) => entry.systemId === id);
    const regionId = hub?.regionId ?? (await getSystemRow(id).catch(() => undefined))?.[3];
    if (mine === ticket && regionId) system.value = { id, regionId };
  };

  /** 用户在市场页选星系：记住，以后不再被默认位置覆盖 */
  const setSystem = (id: number): Promise<void> => {
    chosen.value = true;
    return moveTo(id);
  };

  const defaultLocation = ref<DefaultLocation>(readDefaultLocation());
  /** 改默认位置（设置里）：重新按默认位置显示，直到用户再选别的星系 */
  const setDefaultLocation = (next: DefaultLocation) => {
    defaultLocation.value = next;
    chosen.value = false;
    writeJson(DEFAULT_KEY, next);
  };

  watch([ownMode, system, chosen], () => {
    const payload: StoredSelection = {
      mode: ownMode.value,
      systemId: system.value.id,
      systemRegionId: system.value.regionId,
      chosen: chosen.value,
    };
    writeJson(STORAGE_KEY, payload);
  });

  return {
    mode,
    systemId,
    chosen,
    location,
    locationKey,
    defaultLocation,
    setDefaultLocation,
    setMode,
    visit,
    setSystem,
    moveTo,
  };
});
