import { computed, ref, watch } from 'vue';
import { defineStore } from 'pinia';
import { DEFAULT_HUB_KEY, TRADE_HUBS, getTradeHub } from '@/core/capabilities/prices/hubs';
import { getSystemRow } from '@/core/sde/industry';
import type { MarketLocation } from '@/core/capabilities/prices/source';
import type { DefaultLocation } from '@/shared/market/defaultLocation';
import { readPriceMethod, writePriceMethod, type PriceMethod } from '@/shared/market/priceMethod';

/** `universe` 只有市场浏览器会选；其它页面取价时按所选交易中心处理 */
export type MarketMode = 'hub' | 'region' | 'universe';
/** 全宇宙市场现在就是所有已采集星域聚合（不再提供交易中心聚合的切换） */
export type UniverseTab = 'all';

interface StoredSelection {
  mode: MarketMode;
  universeTab: UniverseTab;
  hubKey: string;
  regionId: number;
  /** 所选星系（任意星系）与它所在的星域 */
  systemId: number;
  systemRegionId: number;
}

const STORAGE_KEY = 'market-location';
const DEFAULT_KEY = 'market-default-location';

const readDefaultLocation = (): DefaultLocation => {
  try {
    const parsed = JSON.parse(localStorage.getItem(DEFAULT_KEY) ?? 'null') as Partial<DefaultLocation> | null;
    if (parsed?.kind === 'system' && Number.isFinite(parsed.id) && Number(parsed.id) > 0) {
      return { kind: 'system', id: Number(parsed.id) };
    }
    // 旧版本存过交易中心：星系就是它所在的星系
    const legacy = parsed as { kind?: string; key?: string } | null;
    if (legacy?.kind === 'hub' && typeof legacy.key === 'string' && getTradeHub(legacy.key)) {
      return { kind: 'system', id: getTradeHub(legacy.key)!.systemId };
    }
  } catch {
    // 本地存储损坏时用自动
  }
  return { kind: 'auto' };
};

const defaultHub = getTradeHub(DEFAULT_HUB_KEY)!;

/**
 * 市场地点选择（交易中心 / 整个星域），持久化到 localStorage。
 * 页面取价格时用 `marketStore.location` 调 `@/api/market` 的门面。
 */
export const useMarketStore = defineStore('MarketStore', () => {
  const mode = ref<MarketMode>('hub');
  const hubKey = ref<string>(defaultHub.key);
  const regionId = ref<number>(defaultHub.regionId);
  const universeTab = ref<UniverseTab>('all');
  const systemId = ref<number>(defaultHub.systemId);
  const systemRegionId = ref<number>(defaultHub.regionId);

  const restore = () => {
    if (typeof localStorage === 'undefined') {
      return;
    }
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return;
      }
      const parsed = JSON.parse(raw) as Partial<StoredSelection>;
      if (parsed.mode === 'hub' || parsed.mode === 'region' || parsed.mode === 'universe') {
        mode.value = parsed.mode;
      }
      if (typeof parsed.hubKey === 'string' && getTradeHub(parsed.hubKey)) {
        hubKey.value = parsed.hubKey;
        // 旧存档没有星系字段：星系就是所选交易中心
        systemId.value = getTradeHub(parsed.hubKey)!.systemId;
        systemRegionId.value = getTradeHub(parsed.hubKey)!.regionId;
      }
      if (
        typeof parsed.systemId === 'number' &&
        Number.isFinite(parsed.systemId) &&
        typeof parsed.systemRegionId === 'number' &&
        parsed.systemRegionId > 0
      ) {
        systemId.value = parsed.systemId;
        systemRegionId.value = parsed.systemRegionId;
      }
      if (
        typeof parsed.regionId === 'number' &&
        Number.isFinite(parsed.regionId) &&
        parsed.regionId > 0
      ) {
        regionId.value = parsed.regionId;
      }
    } catch {
      // 本地存储损坏时用默认值
    }
  };

  restore();

  /** 全局默认取价方式（装配页用；估价页有自己的计价方式） */
  const priceMethod = ref<PriceMethod>(readPriceMethod());
  watch(priceMethod, writePriceMethod);

  const hub = computed(() => getTradeHub(hubKey.value) ?? defaultHub);

  /** 所选星系正好是交易中心时，用它的空间站（更精确） */
  const systemHub = computed(() => TRADE_HUBS.find((entry) => entry.systemId === systemId.value));

  const location = computed<MarketLocation>(() => {
    if (mode.value === 'region') {
      return { regionId: regionId.value };
    }
    // 星系 / 全宇宙：全宇宙没有单一地点，需要单一地点的页面用所选星系
    const found = systemHub.value;
    if (found) return { regionId: found.regionId, stationId: found.stationId };
    return { regionId: systemRegionId.value, systemId: systemId.value };
  });

  /** 默认市场位置（设置里改）：进入市场页时应用一次 */
  const defaultLocation = ref<DefaultLocation>(readDefaultLocation());
  const setDefaultLocation = (next: DefaultLocation) => {
    defaultLocation.value = next;
    try {
      localStorage.setItem(DEFAULT_KEY, JSON.stringify(next));
    } catch {
      // 忽略配额/隐私模式错误
    }
  };

  const setMode = (next: MarketMode) => {
    mode.value = next;
  };

  const setUniverseTab = (next: UniverseTab) => {
    universeTab.value = next;
  };

  const setHub = (key: string) => {
    const found = getTradeHub(key);
    if (found) {
      hubKey.value = key;
      systemId.value = found.systemId;
      systemRegionId.value = found.regionId;
      regionId.value = found.regionId;
      mode.value = 'hub';
    }
  };

  /** 选任意星系：星域跟着更新；不改当前粒度（星系 / 星域 / 全宇宙） */
  const setSystem = async (id: number): Promise<void> => {
    const found = TRADE_HUBS.find((entry) => entry.systemId === id);
    if (found) {
      hubKey.value = found.key;
      systemId.value = id;
      systemRegionId.value = found.regionId;
      regionId.value = found.regionId;
      return;
    }
    const row = await getSystemRow(id);
    const region = row?.[3];
    if (!region) return;
    systemId.value = id;
    systemRegionId.value = region;
    regionId.value = region;
  };

  const setRegion = (id: number) => {
    if (Number.isFinite(id) && id > 0) {
      regionId.value = id;
      mode.value = 'region';
    }
  };

  watch([mode, hubKey, regionId, universeTab, systemId, systemRegionId], () => {
    if (typeof localStorage === 'undefined') {
      return;
    }
    const payload: StoredSelection = {
      mode: mode.value,
      universeTab: universeTab.value,
      hubKey: hubKey.value,
      regionId: regionId.value,
      systemId: systemId.value,
      systemRegionId: systemRegionId.value,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // 忽略配额/隐私模式错误
    }
  });

  return {
    mode,
    hubKey,
    regionId,
    universeTab,
    systemId,
    systemRegionId,
    priceMethod,
    hub,
    location,
    defaultLocation,
    setDefaultLocation,
    setMode,
    setUniverseTab,
    setHub,
    setSystem,
    setRegion,
  };
});
