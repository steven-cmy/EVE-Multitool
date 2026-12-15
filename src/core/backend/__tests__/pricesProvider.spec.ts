// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MarketDataSource } from '../../capabilities/prices/source';
import { probeBackend } from '..';
import { createBackendMarketSource } from '../pricesProvider';

const meta = { name: 'eve-multitool', api: 'v1', version: '1', build: 'x', tenant: 'tranquility', modules: [], uptime_seconds: 1 };
const side = (best: number) => ({ best, weightedAverage: best, median: best, percentile: best, volume: 10, orderCount: 1 });

const fallback = (): MarketDataSource => ({
  id: 'esi',
  capabilities: { batchStats: false, batchWalk: false, structures: false, referencePrices: true },
  getStats: vi.fn(async (_location, typeIds: number[]) => new Map(typeIds.map((id) => [id, { typeId: id, buy: side(1), sell: side(1), fetchedAt: 0 }]))),
  getHistory: vi.fn(async () => []),
  getOrders: vi.fn(async () => []),
  getReferencePrices: vi.fn(async () => new Map()),
});

const goOnline = async () => {
  vi.stubEnv('VITE_BACKEND_BASE', 'https://api.example');
  await probeBackend(async () => ({ ok: true, json: async () => meta }));
};

afterEach(async () => {
  vi.unstubAllEnvs();
  await probeBackend();
});

const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });

describe('价格能力的后端提供者', () => {
  it('后端在线时批量取统计，没有订单的物品补全零统计', async () => {
    await goOnline();
    const fetchImpl = vi.fn(async () => reply(200, { types: [{ typeId: 34, buy: side(4), sell: side(5) }] }));
    const source = createBackendMarketSource(fallback(), fetchImpl);
    const stats = await source.getStats({ regionId: 10000002, stationId: 60003760 }, [34, 35]);
    expect(stats.get(34)?.sell.best).toBe(5);
    expect(stats.get(35)?.sell.orderCount).toBe(0);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('离线、建筑市场、请求失败都退回直连', async () => {
    const direct = fallback();
    const fetchImpl = vi.fn(async () => reply(500, {}));
    const source = createBackendMarketSource(direct, fetchImpl);

    await source.getStats({ regionId: 10000002 }, [34]);
    expect(fetchImpl).not.toHaveBeenCalled();

    await goOnline();
    await source.getStats({ regionId: 10000002, structureId: 1 }, [34]);
    expect(fetchImpl).not.toHaveBeenCalled();

    const stats = await source.getStats({ regionId: 10000002 }, [34]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(direct.getStats).toHaveBeenCalledTimes(3);
    expect(stats.get(34)?.sell.best).toBe(1);
  });

  it('后端说不镜像这个星域后，本次会话不再问', async () => {
    await goOnline();
    const direct = fallback();
    const fetchImpl = vi.fn(async () => reply(404, {}));
    const source = createBackendMarketSource(direct, fetchImpl);
    await source.getStats({ regionId: 19000001 }, [44992]);
    await source.getStats({ regionId: 19000001 }, [44992]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(direct.getStats).toHaveBeenCalledTimes(2);
  });

  it('历史转成前端格式并按日期升序，参考价缺字段补 0', async () => {
    await goOnline();
    const fetchImpl = vi.fn(async (url: string) =>
      url.endsWith('/reference')
        ? reply(200, [{ type_id: 35, average_price: 9 }])
        : reply(200, [
            { date: '2026-12-09', average: 2, highest: 3, lowest: 1, volume: 5, order_count: 7 },
            { date: '2026-12-08', average: 1, highest: 2, lowest: 1, volume: 4, order_count: 6 },
          ]),
    );
    const source = createBackendMarketSource(fallback(), fetchImpl);
    const history = await source.getHistory(10000002, 34);
    expect(history.map((row) => row.date)).toEqual(['2026-12-08', '2026-12-09']);
    expect(history[0]?.orderCount).toBe(6);
    expect((await source.getReferencePrices()).get(35)).toEqual({ typeId: 35, averagePrice: 9, adjustedPrice: 0 });
  });
});

describe('全宇宙聚合', () => {
  const universe = {
    typeId: 34,
    mirroredRegions: [10000002, 10000043],
    loadedRegions: [10000002],
    oldestFetchedAt: 1000,
    newestFetchedAt: 2000,
    orders: [{ order_id: 1, type_id: 34, location_id: 1, price: 1, volume_remain: 1, is_buy_order: false }],
  };

  it('后端在线时取聚合订单与覆盖范围', async () => {
    await goOnline();
    const fetchImpl = vi.fn(async () => reply(200, universe));
    const source = createBackendMarketSource(fallback(), fetchImpl);
    const result = await source.getUniverseOrders!(34);
    expect(result.loadedRegions).toEqual([10000002]);
    expect(result.mirroredRegions).toHaveLength(2);
    expect(result.orders).toHaveLength(1);
    expect(fetchImpl).toHaveBeenCalledWith(expect.stringContaining('/v1/market/universe/34/orders'), expect.anything());
  });

  it('离线或后端报错时抛出，由门面退回直连', async () => {
    const fetchImpl = vi.fn(async () => reply(503, {}));
    const source = createBackendMarketSource(fallback(), fetchImpl);
    await expect(source.getUniverseOrders!(34)).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
    await goOnline();
    await expect(source.getUniverseOrders!(34)).rejects.toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('成交模式批量吃单', () => {
  it('2500 种物品按 1000 一批发 3 个 walk 请求，不发 orders 请求', async () => {
    await goOnline();
    const calls: { url: string; size: number; inflight: number }[] = [];
    let inflight = 0;
    let maxInflight = 0;
    const fetchImpl = vi.fn(async (url: string, init?: { body?: string }) => {
      if (url.endsWith('/v1/market/walk')) {
        const body = JSON.parse(init!.body!) as { items: { typeId: number; quantity: number }[] };
        inflight++;
        maxInflight = Math.max(maxInflight, inflight);
        await new Promise((resolve) => setTimeout(resolve, 1));
        inflight--;
        calls.push({ url, size: body.items.length, inflight });
        return reply(200, {
          regionId: 10000002,
          fetchedAt: 1,
          items: body.items.map((item) => ({
            typeId: item.typeId,
            quantity: item.quantity,
            buy: { filled: item.quantity, total: item.quantity, average: 1, short: false },
            sell: { filled: item.quantity, total: item.quantity * 2, average: 2, short: false },
            regionalAverage: null,
          })),
        });
      }
      return reply(500, {});
    });
    const source = createBackendMarketSource(fallback(), fetchImpl);
    const items = Array.from({ length: 2500 }, (_, index) => ({ typeId: index + 1, quantity: 3 }));
    const result = await source.walkBatch!({ regionId: 10000002, stationId: 60003760 }, items);
    expect(result.size).toBe(2500);
    expect(calls).toHaveLength(3);
    expect(calls.map((call) => call.size).sort((a, b) => a - b)).toEqual([500, 1000, 1000]);
    expect(maxInflight).toBeLessThanOrEqual(2);
    expect(fetchImpl.mock.calls.every(([url]) => !String(url).includes('/orders'))).toBe(true);
    expect(result.get(1)?.sell.average).toBe(2);
  });

  it('离线、建筑市场或后端报错时抛错，由门面回退直连', async () => {
    const fetchImpl = vi.fn(async () => reply(503, {}));
    const source = createBackendMarketSource(fallback(), fetchImpl);
    await expect(source.walkBatch!({ regionId: 10000002 }, [{ typeId: 34, quantity: 1 }])).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
    await goOnline();
    await expect(source.walkBatch!({ regionId: 10000002, structureId: 1 }, [{ typeId: 34, quantity: 1 }])).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
    await expect(source.walkBatch!({ regionId: 10000002 }, [{ typeId: 34, quantity: 1 }])).rejects.toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
