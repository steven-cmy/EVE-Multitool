// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useMarketPageStore } from '../MarketPageStore';
import { useMarketStore } from '../MarketStore';
import { applyDefaultLocation, resetDefaultLocationApplied } from '../defaultLocation';

const systems = vi.hoisted(() => ({ row: vi.fn() }));
vi.mock('@/core/sde/industry', async (original) => ({
  ...(await original<typeof import('@/core/sde/industry')>()),
  getSystemRow: (id: number) => systems.row(id),
}));

const REGION: Record<number, number> = { 30000001: 10000001, 30000002: 10000001, 30000005: 10000005 };
const AMARR = 30002187;
const JITA = 30000142;

/** 模拟刷新页面 */
const reload = async () => {
  await Promise.resolve();
  setActivePinia(createPinia());
  resetDefaultLocationApplied();
};

describe('市场页自己的地点', () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    resetDefaultLocationApplied();
    systems.row.mockReset();
    systems.row.mockImplementation(async (id: number) => (REGION[id] ? [id, 'x', 0.5, REGION[id]] : undefined));
  });

  it('选星系不影响其他工具的地点', async () => {
    const page = useMarketPageStore();
    await page.setSystem(30000001);
    expect(page.location).toEqual({ regionId: 10000001, systemId: 30000001 });
    expect(useMarketStore().location).toEqual({ regionId: 10000002, stationId: 60003760 });
  });

  it('同一星域内换星系，地点标识也变；星域粒度只看星域', async () => {
    const page = useMarketPageStore();
    await page.setSystem(30000001);
    const first = page.locationKey;
    await page.setSystem(30000002);
    expect(page.locationKey).not.toBe(first);
    page.setMode('region');
    expect(page.location).toEqual({ regionId: 10000001 });
  });

  it('选过的星系刷新后保留，不被默认位置覆盖', async () => {
    await useMarketPageStore().setSystem(30000001);
    await reload();
    await applyDefaultLocation();
    expect(useMarketPageStore().systemId).toBe(30000001);
  });

  it('没选过时用默认位置；改默认位置立即生效', async () => {
    const page = useMarketPageStore();
    page.setDefaultLocation({ kind: 'system', id: AMARR });
    await applyDefaultLocation();
    expect(page.systemId).toBe(AMARR);
    expect(page.chosen).toBe(false);

    await page.setSystem(30000001);
    page.setDefaultLocation({ kind: 'auto' });
    await applyDefaultLocation(true);
    expect(page.systemId).toBe(JITA);
  });

  it('连续换星系时只认最后一次', async () => {
    let release = () => {};
    systems.row.mockImplementationOnce(
      (id: number) => new Promise((resolve) => (release = () => resolve([id, 'x', 0.5, 10000005]))),
    );
    const page = useMarketPageStore();
    const slow = page.setSystem(30000005);
    await page.setSystem(30000001);
    release();
    await slow;
    expect(page.systemId).toBe(30000001);
  });

  it('沿用拆分之前的存档：星系、粒度', () => {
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
    const page = useMarketPageStore();
    expect(page.mode).toBe('universe');
    expect(page.systemId).toBe(30000001);
    expect(page.chosen).toBe(true);
  });
});
