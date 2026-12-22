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

  it('全宇宙就是所有星域，选择会记住', async () => {
    const store = useMarketStore();
    expect(store.universeTab).toBe('all');
    store.setMode('universe');
    await Promise.resolve();
    setActivePinia(createPinia());
    const restored = useMarketStore();
    expect(restored.mode).toBe('universe');
    expect(restored.universeTab).toBe('all');
  });

  it('旧的存档（没有星系字段）照常恢复，星系就是所选交易中心', () => {
    localStorage.setItem('market-location', JSON.stringify({ mode: 'region', hubKey: 'amarr', regionId: 10000030 }));
    const store = useMarketStore();
    expect(store.mode).toBe('region');
    expect(store.systemId).toBe(30002187);
  });

  it('选了不是交易中心的星系：按星系过滤，星域跟着更新（星系名在 SDE 里查）', async () => {
    localStorage.setItem(
      'market-location',
      JSON.stringify({ mode: 'hub', hubKey: 'jita', regionId: 10000002, systemId: 30000001, systemRegionId: 10000001 }),
    );
    const store = useMarketStore();
    expect(store.location).toEqual({ regionId: 10000001, systemId: 30000001 });
    store.setMode('region');
    expect(store.location).toEqual({ regionId: 10000002 });
  });
});
