// @vitest-environment jsdom
import './virtualScrollEnv';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import AppraisalView from '../AppraisalView.vue';

const COUNT = 5000;
const BASE = 9_000_000;
const BLUEPRINTS = 100;

const searchRows = new Map(
  Array.from({ length: COUNT }, (_, i) => {
    const id = BASE + i + 1;
    return [id, [id, `Item${i + 1}`, `物品${i + 1}`, 25, 64, {}, 2, 0]] as const;
  }),
);
const getType = vi.fn(async (id: number) => ({ typeID: id, volume: 2, name: { en: `Item${id - BASE}` }, published: true }));

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  findTypeByExactName: async (name: string) => {
    const match = /^Item(\d+)$/.exec(name);
    return match ? BASE + Number(match[1]) : undefined;
  },
  getSearchRowMap: async () => searchRows,
  getType: (id: number) => getType(id),
  loadAbyssalBases: async () => new Map(),
}));
// 前 100 个物品是 T1 蓝图，成品是后面 100 个物品
vi.mock('@/core/sde/industry', async (original) => ({
  ...(await original<typeof import('@/core/sde/industry')>()),
  getBlueprintTable: async () =>
    Array.from({ length: BLUEPRINTS }, (_, i) => ({
      blueprintTypeID: BASE + i + 1,
      activities: { manufacturing: { products: [{ typeID: BASE + 1000 + i, quantity: 1 }] } },
    })),
}));
vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<typeof import('@/core/capabilities/prices')>()),
  getMarketWalkBatch: async () => ({ results: new Map(), viaBackend: true }),
  getReferencePrices: async () => new Map(),
}));

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/type/:typeid', name: 'types-showinfo', component: { template: '<div />' } }],
});

describe('估价页：物品资料来自搜索索引', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    getType.mockClear();
    i18n.global.locale.value = 'en-US';
  });

  it('5000 种已发布物品（含 100 个蓝图）估价时一条 SDE 记录请求都不发', { timeout: 60_000 }, async () => {
    const text = Array.from({ length: COUNT }, (_, i) => `Item${i + 1} 3`).join('\n');
    sessionStorage.setItem('appraisal-session', JSON.stringify({ text, mode: 'exact', submitted: text }));
    const wrapper = mount(AppraisalView, {
      global: { plugins: [createPinia(), i18n, router], stubs: { MarketLocationPicker: true, TypeImage: true } },
    });
    await vi.waitFor(() => expect(wrapper.text()).toContain('Total volume'), { timeout: 30_000 });
    await flushPromises();
    // 5000 个 × 每个 3 件 × 体积 2 = 30000 m³
    expect(wrapper.text()).toContain('30,000 m³');
    expect(getType).not.toHaveBeenCalled();
  });
});
