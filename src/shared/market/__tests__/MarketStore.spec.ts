// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useMarketStore } from '../MarketStore';

describe('MarketStore 全宇宙市场', () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  it('选了全宇宙后，需要单一地点的页面仍然拿到所选交易中心', () => {
    const store = useMarketStore();
    store.setHub('amarr');
    store.setMode('universe');
    expect(store.location).toEqual({ regionId: 10000043, stationId: 60008494 });
  });

  it('默认显示交易中心聚合，选择和标签都会记住', async () => {
    const store = useMarketStore();
    expect(store.universeTab).toBe('hubs');
    store.setMode('universe');
    store.setUniverseTab('all');
    await Promise.resolve();
    setActivePinia(createPinia());
    const restored = useMarketStore();
    expect(restored.mode).toBe('universe');
    expect(restored.universeTab).toBe('all');
  });

  it('旧的存档（没有标签字段）照常恢复', () => {
    localStorage.setItem('market-location', JSON.stringify({ mode: 'region', hubKey: 'jita', regionId: 10000030 }));
    const store = useMarketStore();
    expect(store.mode).toBe('region');
    expect(store.universeTab).toBe('hubs');
  });
});
