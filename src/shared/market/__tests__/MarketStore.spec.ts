// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useMarketStore } from '../MarketStore';

describe('各工具共用的市场地点', () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  it('选交易中心或星域，选择会记住', async () => {
    const store = useMarketStore();
    store.setHub('amarr');
    expect(store.location).toEqual({ regionId: 10000043, stationId: 60008494 });
    store.setRegion(10000030);
    await Promise.resolve();
    setActivePinia(createPinia());
    expect(useMarketStore().location).toEqual({ regionId: 10000030 });
  });

  it('旧存档里市场页选的星系不影响这里：显示的交易中心就是取价的地点', () => {
    localStorage.setItem(
      'market-location',
      JSON.stringify({
        mode: 'universe',
        universeTab: 'all',
        hubKey: 'jita',
        regionId: 10000001,
        systemId: 30000001,
        systemRegionId: 10000001,
      }),
    );
    const store = useMarketStore();
    expect(store.mode).toBe('hub');
    expect(store.hubKey).toBe('jita');
    expect(store.location).toEqual({ regionId: 10000002, stationId: 60003760 });
  });
});
