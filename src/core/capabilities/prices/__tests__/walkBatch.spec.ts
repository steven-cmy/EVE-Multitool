// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { probeBackend } from '@/core/backend';
import { createBackendMarketSource } from '@/core/backend/pricesProvider';
import { getMarketWalkBatch, pricesCapability, setMarketSource } from '..';
import { GLOBAL_PLEX_REGION_ID, PLEX_TYPE_ID } from '../globalMarket';
import type { MarketDataSource, MarketWalkResult } from '../source';

const meta = { name: 'eve-multitool', api: 'v1', version: '1', build: 'x', tenant: 'tranquility', modules: [], uptime_seconds: 1 };
const fill = (average: number) => ({ filled: 1, total: average, average, short: false });
const result = (average: number): MarketWalkResult => ({ buy: fill(average), sell: fill(average) });
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });

/** 直连的 ESI 数据源占位：这些测试里它不应该被调用 */
const direct = (): MarketDataSource => ({
  id: 'esi',
  capabilities: { batchStats: false, structures: false, referencePrices: true },
  getStats: vi.fn(async () => new Map()),
  getHistory: vi.fn(async () => []),
  getOrders: vi.fn(async () => []),
  getReferencePrices: vi.fn(async () => new Map()),
});

const walkBody = (init?: { body?: string }) => {
  const body = JSON.parse(init?.body ?? '{}') as { items: { typeId: number }[] };
  return { items: body.items.map((item) => ({ typeId: item.typeId, quantity: 1, buy: fill(1), sell: fill(2) })) };
};

const range = (count: number, from = 1000) => Array.from({ length: count }, (_, i) => ({ typeId: from + i, quantity: 5 }));

beforeEach(async () => {
  vi.stubEnv('VITE_BACKEND_BASE', 'https://api.example');
  await probeBackend(async () => ({ ok: true, json: async () => meta }));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await probeBackend();
  pricesCapability.use('esi');
});

describe('批量成交（getMarketWalkBatch）', () => {
  it('后端可用时 2500 种物品只发 3 个 walk 请求，不发订单请求，同时最多 2 批在途', async () => {
    let active = 0;
    let peak = 0;
    const fetchImpl = vi.fn(async (_url: string, init?: { body?: string }) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active--;
      return reply(200, walkBody(init));
    });
    const fallbackSource = direct();
    setMarketSource(createBackendMarketSource(fallbackSource, fetchImpl));
    const fallback = vi.fn(async () => new Map<number, MarketWalkResult>());
    const progress: number[] = [];

    const { results, viaBackend } = await getMarketWalkBatch({ regionId: 10000002, stationId: 60003760 }, range(2500), {
      fallback,
      onProgress: (done) => progress.push(done),
    });

    expect(viaBackend).toBe(true);
    expect(results.size).toBe(2500);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(fetchImpl.mock.calls.every(([url]) => String(url).endsWith('/v1/market/walk'))).toBe(true);
    expect(fetchImpl.mock.calls.some(([url]) => String(url).includes('/orders'))).toBe(false);
    expect(fallbackSource.getOrders).not.toHaveBeenCalled();
    expect(fallback).not.toHaveBeenCalled();
    expect(peak).toBeLessThanOrEqual(2);
    expect(progress[progress.length - 1]).toBe(2500);
  });

  it('后端返回星域均价时原样带到结果里，请求数不变（2500 种物品仍是 3 个 walk 请求）', async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: { body?: string }) => {
      const body = walkBody(init);
      return reply(200, {
        items: body.items.map((item, index) => ({
          ...item,
          regionalAverage: index % 2 === 0 ? { average: 3.5, volume: 10, date: '2026-12-13' } : null,
        })),
      });
    });
    setMarketSource(createBackendMarketSource(direct(), fetchImpl));
    const { results } = await getMarketWalkBatch({ regionId: 10000002, stationId: 60003760 }, range(2500), {
      fallback: async () => new Map(),
    });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(results.get(1000)?.regionalAverage).toEqual({ average: 3.5, volume: 10, date: '2026-12-13' });
    expect(results.get(1001)?.regionalAverage).toBeNull();
  });

  it('物品先去重：同一物品只请求一次', async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: { body?: string }) => reply(200, walkBody(init)));
    setMarketSource(createBackendMarketSource(direct(), fetchImpl));
    const items = [...range(10), ...range(10)];
    const { results } = await getMarketWalkBatch({ regionId: 10000002 }, items, { fallback: async () => new Map() });
    expect(results.size).toBe(10);
    const sent = JSON.parse((fetchImpl.mock.calls[0]![1] as { body: string }).body) as { items: unknown[] };
    expect(sent.items).toHaveLength(10);
  });

  it.each([
    ['后端 503', async () => reply(503, {})],
    ['请求失败', async () => Promise.reject(new Error('network'))],
  ])('%s：整体回退到逐物品路径，不截断', async (_name, respond) => {
    const fetchImpl = vi.fn(respond as never);
    setMarketSource(createBackendMarketSource(direct(), fetchImpl));
    const fallback = vi.fn(async (items: { typeId: number }[]) => new Map(items.map((item) => [item.typeId, result(3)])));
    const onFallback = vi.fn();
    const { results, viaBackend } = await getMarketWalkBatch({ regionId: 10000002 }, range(2500), { fallback, onFallback });
    expect(viaBackend).toBe(false);
    expect(onFallback).toHaveBeenCalledTimes(1);
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(fallback.mock.calls[0]![0]).toHaveLength(2500);
    expect(results.size).toBe(2500);
  });

  it('后端离线、玩家建筑市场也直接回退', async () => {
    const fetchImpl = vi.fn(async () => reply(200, {}));
    setMarketSource(createBackendMarketSource(direct(), fetchImpl));
    const fallback = vi.fn(async (items: { typeId: number }[]) => new Map(items.map((item) => [item.typeId, result(3)])));

    await getMarketWalkBatch({ regionId: 10000002, structureId: 1 }, range(5), { fallback });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(fallback).toHaveBeenCalledTimes(1);

    vi.unstubAllEnvs();
    await probeBackend();
    await getMarketWalkBatch({ regionId: 10000002 }, range(5), { fallback });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(fallback).toHaveBeenCalledTimes(2);
  });

  it('PLEX 走旧的逐物品路径，其余物品照常走后端', async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: { body?: string }) => reply(200, walkBody(init)));
    setMarketSource(createBackendMarketSource(direct(), fetchImpl));
    const fallback = vi.fn(async (items: { typeId: number }[]) => new Map(items.map((item) => [item.typeId, result(9)])));
    const { results } = await getMarketWalkBatch(
      { regionId: 10000002, stationId: 60003760 },
      [...range(3), { typeId: PLEX_TYPE_ID, quantity: 100 }],
      { fallback },
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const sent = JSON.parse((fetchImpl.mock.calls[0]![1] as { body: string }).body) as { items: { typeId: number }[] };
    expect(sent.items.map((item) => item.typeId)).not.toContain(PLEX_TYPE_ID);
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(fallback.mock.calls[0]![0]).toEqual([{ typeId: PLEX_TYPE_ID, quantity: 100 }]);
    expect(results.get(PLEX_TYPE_ID)?.sell.average).toBe(9);
    expect(results.size).toBe(4);
    expect(GLOBAL_PLEX_REGION_ID).toBe(19000001);
  });

  it('取消后不再发新的批次，已取到的结果保留', async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn(async (_url: string, init?: { body?: string }) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      controller.abort();
      return reply(200, walkBody(init));
    });
    setMarketSource(createBackendMarketSource(direct(), fetchImpl));
    const { results } = await getMarketWalkBatch({ regionId: 10000002 }, range(5000), {
      fallback: async () => new Map(),
      signal: controller.signal,
    });
    // 第一轮同时发出的 2 批已经完成，之后不再发
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(results.size).toBe(2000);
  });
});
