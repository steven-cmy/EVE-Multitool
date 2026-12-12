// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const structure = 1_044_752_365_771;
const other = 1_044_752_365_772;

const get = vi.fn();
vi.mock('../authed', () => {
  class EsiRequestError extends Error {
    constructor(
      readonly kind: string,
      message: string,
      readonly details: { status?: number } = {},
    ) {
      super(message);
    }
    get status() {
      return this.details.status;
    }
  }
  return {
    esiAuthedGet: (path: string, request: unknown) => get(path, request),
    isEsiRequestError: (error: unknown) => error instanceof EsiRequestError,
    MAX_PAGES: 100,
    EsiRequestError,
  };
});

const { getStructureOrders, resetStructureMarketCaches } = await import('../structureMarket');
const { EsiRequestError } = await import('../authed');

const order = (id: number, typeId: number, location: number) => ({
  order_id: id,
  type_id: typeId,
  location_id: location,
  price: id,
  volume_remain: 1,
  is_buy_order: false,
});

beforeEach(() => {
  resetStructureMarketCaches();
  get.mockReset();
});

const route = (handlers: Record<string, (params?: { page?: number }) => unknown>) => {
  get.mockImplementation(async (path: string, request: { params?: { page?: number } }) => {
    const key = Object.keys(handlers).find((prefix) => path.startsWith(prefix));
    if (!key) throw new EsiRequestError('notFound', 'x', { status: 404 });
    return handlers[key]!(request.params);
  });
};

describe('玩家建筑市场', () => {
  it('翻完所有页，按物品过滤，订单带上建筑所在星系', async () => {
    route({
      '/characters/': () => ({ data: [{ location_id: structure }, { location_id: 60003760 }] }),
      '/universe/structures/': () => ({ data: { solar_system_id: 30000142 } }),
      '/markets/structures/': (params) => ({
        data: params?.page === 1 ? [order(1, 34, structure), order(2, 35, structure)] : [order(3, 34, structure)],
        pages: 2,
      }),
    });
    const result = await getStructureOrders({ characterId: 1, typeId: 34, extraIds: [] });
    expect(result.orders.map((item) => item.order_id)).toEqual([1, 3]);
    expect(result.orders[0]!.system_id).toBe(30000142);
    expect(result.total).toBe(1);
    expect(result.loaded).toBe(1);
  });

  it('同一个建筑五分钟内只取一次订单簿（换物品不重取）', async () => {
    route({
      '/characters/': () => ({ data: [{ location_id: structure }] }),
      '/universe/structures/': () => ({ data: { solar_system_id: 1 } }),
      '/markets/structures/': () => ({ data: [order(1, 34, structure), order(2, 35, structure)], pages: 1 }),
    });
    await getStructureOrders({ characterId: 1, typeId: 34, extraIds: [] });
    const second = await getStructureOrders({ characterId: 1, typeId: 35, extraIds: [] });
    expect(second.orders).toHaveLength(1);
    expect(get.mock.calls.filter(([path]) => String(path).startsWith('/markets/structures/'))).toHaveLength(1);
  });

  it('按星系/星域过滤时，范围外的建筑不去下载订单簿', async () => {
    route({
      '/characters/': () => ({ data: [] }),
      '/universe/structures/': () => ({ data: { solar_system_id: 1 } }),
      '/markets/structures/': () => ({ data: [], pages: 1 }),
    });
    const none = await getStructureOrders({ characterId: 1, typeId: 34, extraIds: [structure], filter: { systemId: 2 } });
    expect(none.total).toBe(0);
    const inRegion = await getStructureOrders({
      characterId: 1,
      typeId: 34,
      extraIds: [structure],
      filter: { regionId: 7 },
      regionOf: async () => 7,
    });
    expect(inRegion.total).toBe(1);
  });

  it('没有权限的建筑记为无权限且本次会话不再问，其它失败只计数', async () => {
    route({
      '/characters/': () => ({ data: [] }),
      '/universe/structures/': () => ({ data: { solar_system_id: 1 } }),
      '/markets/structures/1044752365771': () => {
        throw new EsiRequestError('missingScope', 'forbidden', { status: 403 });
      },
      '/markets/structures/1044752365772': () => {
        throw new EsiRequestError('rateLimited', 'slow');
      },
    });
    const first = await getStructureOrders({ characterId: 1, typeId: 34, extraIds: [structure, other] });
    expect(first).toMatchObject({ total: 2, loaded: 0, denied: 1, failed: 1 });
    const second = await getStructureOrders({ characterId: 1, typeId: 34, extraIds: [structure, other] });
    expect(second.total).toBe(1);
  });
});
