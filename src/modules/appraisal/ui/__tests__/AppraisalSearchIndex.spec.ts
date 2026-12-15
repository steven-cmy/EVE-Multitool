// @vitest-environment jsdom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import type { SdeBlueprint, SdeSearchRow } from '@/core/sde';
import AppraisalView from '../AppraisalView.vue';

const mocks = vi.hoisted(() => ({
  getType: vi.fn(),
  searchRows: vi.fn(),
  blueprintTable: vi.fn(),
  references: vi.fn(),
  stats: vi.fn(),
  orders: vi.fn(),
  walk: vi.fn(),
  find: vi.fn(),
}));

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  findTypeByExactName: mocks.find,
  getType: mocks.getType,
  getSearchRowMap: mocks.searchRows,
  loadAbyssalBases: async () => new Map(),
}));
vi.mock('@/core/sde/industry', async (original) => ({
  ...(await original<typeof import('@/core/sde/industry')>()),
  getBlueprintTable: mocks.blueprintTable,
}));
vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<typeof import('@/core/capabilities/prices')>()),
  getMarketWalkBatch: mocks.walk,
  getMarketOrders: mocks.orders,
  getMarketStatsBatch: mocks.stats,
  getReferencePrices: mocks.references,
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

const waitForRows = async (wrapper: VueWrapper) => {
  await flushPromises();
  await vi.waitFor(() => expect(wrapper.findAll('tbody tr').length).toBeGreaterThan(0));
};

describe('物品资料查搜索索引', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    i18n.global.locale.value = 'en-US';
    for (const fn of Object.values(mocks)) fn.mockReset();
    mocks.references.mockResolvedValue(new Map());
  });

  it('5000 种已发布物品（含 100 个蓝图）不调用 getType', async () => {
    const rows: SdeSearchRow[] = [];
    const nameToId = new Map<string, number>();
    const blueprints: SdeBlueprint[] = [];
    for (let id = 1; id <= 5000; id += 1) {
      const isBlueprint = id > 4900;
      const name = isBlueprint ? `Blueprint ${id}` : `Item ${id}`;
      nameToId.set(name.toLowerCase(), id);
      rows.push([id, name, '', isBlueprint ? 105 : 18, 0, { en: name }, 0.01, 1]);
      if (isBlueprint) {
        blueprints.push({
          blueprintTypeID: id,
          activities: {
            copying: { time: 1 },
            manufacturing: {
              materials: [{ typeID: 34, quantity: 1 }],
              products: [{ typeID: id + 100000, quantity: 1 }],
            },
          },
        });
      }
    }
    // 成品 id 也在索引里
    for (let id = 4901; id <= 5000; id += 1) {
      const productID = id + 100000;
      const name = `Product ${id}`;
      rows.push([productID, name, '', 18, 0, { en: name }, 1, 1]);
    }
    mocks.find.mockImplementation(async (name: string) => nameToId.get(name.toLowerCase()));
    mocks.searchRows.mockResolvedValue(new Map(rows.map((row) => [row[0], row])));
    mocks.blueprintTable.mockResolvedValue(blueprints);
    mocks.getType.mockImplementation(async (id: number) => ({
      typeID: id,
      volume: 1,
      name: { en: `Item ${id}` },
      published: true,
    }));
    const text = Array.from({ length: 5000 }, (_, index) => {
      const id = index + 1;
      return `${id > 4900 ? 'Blueprint' : 'Item'} ${id} x 1`;
    }).join('\n');
    sessionStorage.setItem(
      'appraisal-session',
      JSON.stringify({ text, mode: 'quick', submitted: text }),
    );
    const wrapper = mountView();
    await waitForRows(wrapper);
    expect(mocks.getType).not.toHaveBeenCalled();
  });

  it('旧的 6 列搜索索引行视为缺失，回退 getType', async () => {
    mocks.find.mockImplementation(async (name: string) => (name === 'Rare' ? 777 : undefined));
    mocks.searchRows.mockResolvedValue(
      new Map([[777, [777, 'Rare', '', 18, 0, {}] as unknown as SdeSearchRow]]),
    );
    mocks.blueprintTable.mockResolvedValue([]);
    mocks.getType.mockResolvedValue({
      typeID: 777,
      volume: 2.5,
      metaGroupID: 1,
      name: { en: 'Rare' },
      published: true,
    });
    sessionStorage.setItem(
      'appraisal-session',
      JSON.stringify({ text: 'Rare 2', mode: 'quick', submitted: 'Rare 2' }),
    );
    const wrapper = mountView();
    await waitForRows(wrapper);
    expect(mocks.getType).toHaveBeenCalledWith(777);
  });

  it('索引里没有的 id 仍回退 getType', async () => {
    mocks.find.mockImplementation(async (name: string) => (name === 'Rare' ? 777 : undefined));
    mocks.searchRows.mockResolvedValue(new Map());
    mocks.blueprintTable.mockResolvedValue([]);
    mocks.getType.mockResolvedValue({
      typeID: 777,
      volume: 1,
      name: { en: 'Rare' },
      published: true,
    });
    sessionStorage.setItem(
      'appraisal-session',
      JSON.stringify({ text: 'Rare 2', mode: 'quick', submitted: 'Rare 2' }),
    );
    const wrapper = mountView();
    await waitForRows(wrapper);
    expect(mocks.getType).toHaveBeenCalledTimes(1);
    expect(mocks.getType).toHaveBeenCalledWith(777);
  });
});
