// @vitest-environment jsdom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import type { SdeSearchRow } from '@/core/sde';
import AppraisalView from '../AppraisalView.vue';

const TYPES: Record<number, string> = {
  34: 'Tritanium',
  35: 'Pyerite',
  44992: 'PLEX',
};

const mocks = vi.hoisted(() => ({
  getType: vi.fn(),
  searchRows: vi.fn(),
  walkBatch: vi.fn(),
  orders: vi.fn(),
  stats: vi.fn(),
  references: vi.fn(),
}));

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  findTypeByExactName: async (name: string) =>
    Object.keys(TYPES)
      .map(Number)
      .find((id) => TYPES[id]!.toLowerCase() === name.toLowerCase()),
  getType: mocks.getType,
  getSearchRowMap: mocks.searchRows,
  loadAbyssalBases: async () => new Map(),
}));
vi.mock('@/core/sde/industry', async (original) => ({
  ...(await original<typeof import('@/core/sde/industry')>()),
  getBlueprintTable: async () => [],
}));
vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<typeof import('@/core/capabilities/prices')>()),
  getMarketWalkBatch: (...args: unknown[]) => mocks.walkBatch(...args),
  getMarketOrders: (...args: unknown[]) => mocks.orders(...args),
  getMarketStatsBatch: (...args: unknown[]) => mocks.stats(...args),
  getReferencePrices: (...args: unknown[]) => mocks.references(...args),
}));

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/type/:typeid', name: 'types-showinfo', component: { template: '<div />' } }],
});

const mountView = () =>
  mount(AppraisalView, {
    global: {
      plugins: [createPinia(), i18n, router],
      stubs: { MarketLocationPicker: true, TypeImage: true },
    },
  });

const saveSession = (text: string, mode: 'exact' | 'quick' = 'exact') =>
  sessionStorage.setItem('appraisal-session', JSON.stringify({ text, mode, submitted: text }));

const fill = (average: number, quantity = 1) => ({
  filled: quantity,
  total: average * quantity,
  average,
  short: false,
});

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const waitForRows = async (wrapper: VueWrapper) => {
  await flushPromises();
  await vi.waitFor(() => expect(wrapper.findAll('tbody tr').length).toBeGreaterThan(0));
};

const order = (typeId: number, price: number) => ({
  order_id: typeId,
  type_id: typeId,
  location_id: 60003760,
  price,
  volume_remain: 100,
  volume_total: 100,
  is_buy_order: false,
  duration: 90,
  issued: '2026-12-01T00:00:00Z',
  min_volume: 1,
  range: 'region',
  system_id: 30000142,
});

const installRows = () => {
  const rows = [...Object.entries(TYPES)].map(([id, name]) => {
    const typeID = Number(id);
    return [typeID, name, '', 1, 0, {}, 1, 1] as SdeSearchRow;
  });
  mocks.searchRows.mockResolvedValue(new Map(rows.map((row) => [row[0], row])));
  mocks.getType.mockImplementation(async (id: number) => ({
    typeID: id,
    volume: 0.01,
    name: { en: TYPES[id] ?? `Item ${id}` },
    published: true,
  }));
};

describe('估价页后端批量吃单与回退', () => {
  beforeEach(() => {
    for (const key of Object.keys(TYPES)) {
      if (Number(key) >= 101 && Number(key) <= 200) delete TYPES[Number(key)];
    }
    sessionStorage.clear();
    localStorage.clear();
    i18n.global.locale.value = 'en-US';
    for (const fn of Object.values(mocks)) fn.mockReset();
    mocks.walkBatch.mockResolvedValue(undefined);
    mocks.references.mockResolvedValue(new Map());
    installRows();
  });

  it('回退直连时显示提示，取消后保留已取到的部分结果', async () => {
    for (let index = 0; index < 8; index += 1) {
      TYPES[101 + index] = `Item ${index + 1}`;
    }
    installRows();
    saveSession(Array.from({ length: 8 }, (_, index) => `Item ${index + 1} x 1`).join('\n'));
    const pending = new Map<number, ReturnType<typeof deferred<ReturnType<typeof order>[]>>>();
    mocks.orders.mockImplementation((_region: number, typeId: number) => {
      const item = deferred<ReturnType<typeof order>[]>();
      pending.set(typeId, item);
      return item.promise;
    });
    const wrapper = mountView();
    await vi.waitFor(() => expect(mocks.orders).toHaveBeenCalledTimes(6));
    expect(wrapper.text()).toContain('Backend unavailable');
    const cancel = wrapper.findAll('button').find((button) => button.text() === 'Cancel');
    expect(cancel).toBeTruthy();
    await cancel!.trigger('click');
    for (const [typeId, item] of pending) {
      item.resolve([order(typeId, 4)]);
    }
    await waitForRows(wrapper);
    expect(mocks.orders).toHaveBeenCalledTimes(6);
    const labels = wrapper.findAll('tbody .price').map((el) => el.attributes('aria-label'));
    expect(labels).toContain('ISK 4.00');
    expect(wrapper.find('.appraisal-regional').exists()).toBe(false);
  });

  it('PLEX 继续走旧逐物品订单路径，普通物品走批量', async () => {
    saveSession('Tritanium 2\nPLEX 1');
    mocks.walkBatch.mockResolvedValue(
      new Map([
        [34, { typeId: 34, quantity: 2, buy: fill(3, 2), sell: fill(4, 2), regionalAverage: null }],
      ]),
    );
    mocks.orders.mockResolvedValue([order(44992, 3_000_000)]);
    const wrapper = mountView();
    await waitForRows(wrapper);
    expect(mocks.walkBatch).toHaveBeenCalledTimes(1);
    const items = mocks.walkBatch.mock.calls[0]![1] as { typeId: number }[];
    expect(items.map((item) => item.typeId)).toEqual([34]);
    expect(mocks.orders).toHaveBeenCalledTimes(1);
    expect(mocks.orders.mock.calls[0]![1]).toBe(44992);
  });

  it('精确模式单价列显示星域均价箭头，小计列不显示；快速模式不显示', async () => {
    localStorage.setItem('appraisal-pricing', 'best');
    saveSession('Tritanium 1');
    mocks.stats.mockResolvedValue(
      new Map([
        [
          34,
          {
            typeId: 34,
            buy: {
              best: 3,
              weightedAverage: 3,
              median: 3,
              percentile: 3,
              volume: 10,
              orderCount: 1,
            },
            sell: {
              best: 4,
              weightedAverage: 4,
              median: 4,
              percentile: 4,
              volume: 10,
              orderCount: 1,
            },
            fetchedAt: 1,
            regionalAverage: { average: 3.5, volume: 1000, date: '2026-12-13' },
          },
        ],
      ]),
    );
    const wrapper = mountView();
    await waitForRows(wrapper);
    const up = wrapper.find('.appraisal-regional-up');
    const down = wrapper.find('.appraisal-regional-down');
    expect(up.exists()).toBe(true);
    expect(down.exists()).toBe(true);
    expect(up.text()).toBe('▲');
    expect(down.text()).toBe('▼');
    expect(up.attributes('title')).toContain('Higher than regional average by 14.3%');
    expect(up.attributes('title')).toContain('2026-12-13');
    expect(wrapper.findAll('.appraisal-regional')).toHaveLength(2);
    // 小计列（第 3、4 个价格）没有箭头
    const subtotalCells = wrapper.findAll('tbody tr')[0]!.findAll('td').slice(5, 7);
    expect(subtotalCells.every((cell) => !cell.find('.appraisal-regional').exists())).toBe(true);

    saveSession('Tritanium 1', 'quick');
    const quick = mountView();
    await waitForRows(quick);
    expect(quick.find('.appraisal-regional').exists()).toBe(false);
  });

  it('成交模式也使用批量结果里的星域均价显示箭头', async () => {
    saveSession('Tritanium 1');
    mocks.walkBatch.mockResolvedValue(
      new Map([
        [
          34,
          {
            typeId: 34,
            quantity: 1,
            buy: fill(3, 1),
            sell: fill(4, 1),
            regionalAverage: { average: 3.5, volume: 50, date: '2026-12-13' },
          },
        ],
      ]),
    );
    const wrapper = mountView();
    await waitForRows(wrapper);
    expect(wrapper.findAll('.appraisal-regional')).toHaveLength(2);
  });
});
