import { computed, ref, watch } from 'vue';
import { defineStore } from 'pinia';
import { DEFAULT_HUB_KEY, getTradeHub } from '@/core/capabilities/prices/hubs';
import type { MarketLocation } from '@/core/capabilities/prices/source';
import { readPriceMethod, writePriceMethod, type PriceMethod } from '@/shared/market/priceMethod';

export type MarketMode = 'hub' | 'region';

interface StoredSelection {
  mode: MarketMode;
  hubKey: string;
  regionId: number;
}

const STORAGE_KEY = 'market-location';

const defaultHub = getTradeHub(DEFAULT_HUB_KEY)!;

/**
 * 各工具共用的市场地点（交易中心 / 整个星域），由 `MarketLocationPicker` 选，持久化到 localStorage。
 * 页面取价格时用 `marketStore.location` 调价格门面。
 * 市场浏览器能选任意星系，用自己的 `MarketPageStore`，不影响这里。
 */
export const useMarketStore = defineStore('MarketStore', () => {
  const mode = ref<MarketMode>('hub');
  const hubKey = ref<string>(defaultHub.key);
  const regionId = ref<number>(defaultHub.regionId);

  const restore = () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return;
      }
      const parsed = JSON.parse(raw) as Partial<StoredSelection>;
      // 旧存档可能是 universe（市场浏览器选的）：按交易中心处理
      if (parsed.mode === 'region') {
        mode.value = 'region';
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
      // 本地存储不可用或损坏时用默认值
    }
  };

  restore();

  /** 全局默认取价方式（装配页用；估价页有自己的计价方式） */
  const priceMethod = ref<PriceMethod>(readPriceMethod());
  watch(priceMethod, writePriceMethod);

  const hub = computed(() => getTradeHub(hubKey.value) ?? defaultHub);

  const location = computed<MarketLocation>(() =>
    mode.value === 'region'
      ? { regionId: regionId.value }
      : { regionId: hub.value.regionId, stationId: hub.value.stationId },
  );

  const setMode = (next: MarketMode) => {
    mode.value = next;
  };

  const setHub = (key: string) => {
    const found = getTradeHub(key);
    if (found) {
      hubKey.value = key;
      regionId.value = found.regionId;
      mode.value = 'hub';
    }
  };

  const setRegion = (id: number) => {
    if (Number.isFinite(id) && id > 0) {
      regionId.value = id;
      mode.value = 'region';
    }
  };

  watch([mode, hubKey, regionId], () => {
    const payload: StoredSelection = {
      mode: mode.value,
      hubKey: hubKey.value,
      regionId: regionId.value,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // 忽略配额/隐私模式错误
    }
  });

  return { mode, hubKey, regionId, priceMethod, hub, location, setMode, setHub, setRegion };
});
