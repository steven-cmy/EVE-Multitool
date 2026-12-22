import { computed, ref, watch } from 'vue';
import { defineStore } from 'pinia';
import { DEFAULT_HUB_KEY, getTradeHub } from '@/core/capabilities/prices/hubs';
import type { MarketLocation } from '@/core/capabilities/prices/source';
import type { DefaultLocation } from '@/shared/market/defaultLocation';
import { readPriceMethod, writePriceMethod, type PriceMethod } from '@/shared/market/priceMethod';

/** `universe` 只有市场浏览器会选；其它页面取价时按所选交易中心处理 */
export type MarketMode = 'hub' | 'region' | 'universe';
/** 全宇宙市场的两个标签：几个交易中心聚合（默认）/ 所有已采集星域聚合 */
export type UniverseTab = 'hubs' | 'all';

interface StoredSelection {
  mode: MarketMode;
  universeTab: UniverseTab;
  hubKey: string;
  regionId: number;
}

const STORAGE_KEY = 'market-location';
const DEFAULT_KEY = 'market-default-location';

const readDefaultLocation = (): DefaultLocation => {
  try {
    const parsed = JSON.parse(localStorage.getItem(DEFAULT_KEY) ?? 'null') as Partial<DefaultLocation> | null;
    if (parsed?.kind === 'hub' && typeof parsed.key === 'string' && getTradeHub(parsed.key)) {
      return { kind: 'hub', key: parsed.key };
    }
    if (parsed?.kind === 'region' && Number.isFinite(parsed.id) && Number(parsed.id) > 0) {
      return { kind: 'region', id: Number(parsed.id) };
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
  const universeTab = ref<UniverseTab>('hubs');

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
      if (parsed.universeTab === 'hubs' || parsed.universeTab === 'all') {
        universeTab.value = parsed.universeTab;
      }
      if (typeof parsed.hubKey === 'string' && getTradeHub(parsed.hubKey)) {
        hubKey.value = parsed.hubKey;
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

  const location = computed<MarketLocation>(() => {
    if (mode.value !== 'region') {
      // 全宇宙市场没有单一地点；需要单一地点的页面用所选交易中心
      return { regionId: hub.value.regionId, stationId: hub.value.stationId };
    }
    return { regionId: regionId.value };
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
    if (getTradeHub(key)) {
      hubKey.value = key;
      mode.value = 'hub';
    }
  };

  const setRegion = (id: number) => {
    if (Number.isFinite(id) && id > 0) {
      regionId.value = id;
      mode.value = 'region';
    }
  };

  watch([mode, hubKey, regionId, universeTab], () => {
    if (typeof localStorage === 'undefined') {
      return;
    }
    const payload: StoredSelection = {
      mode: mode.value,
      universeTab: universeTab.value,
      hubKey: hubKey.value,
      regionId: regionId.value,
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
    priceMethod,
    hub,
    location,
    defaultLocation,
    setDefaultLocation,
    setMode,
    setUniverseTab,
    setHub,
    setRegion,
  };
});
