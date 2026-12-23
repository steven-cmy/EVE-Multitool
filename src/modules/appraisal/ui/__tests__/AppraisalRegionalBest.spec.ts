// @vitest-environment jsdom
import './virtualScrollEnv';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import AppraisalView from '../AppraisalView.vue';

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  findTypeByExactName: async (name: string) => ({ Tritanium: 34, Pyerite: 35 })[name],
  getType: async (id: number) => ({
    typeID: id,
    volume: 1,
    name: { en: id === 34 ? 'Tritanium' : 'Pyerite' },
  }),
}));

const side = (best: number) => ({ best, percentile: best, orderCount: 1, volume: 1000 });
const average = { average: 4, volume: 5000, date: '2026-12-13' };
const stats = vi.fn(
  async () =>
    new Map([
      // Tritanium：买 3 低于均价 4，卖 5 高于均价 4
      [34, { typeId: 34, buy: side(3), sell: side(5), fetchedAt: 0, regionalAverage: average }],
      // Pyerite：没有均价
      [35, { typeId: 35, buy: side(40), sell: side(50), fetchedAt: 0, regionalAverage: null }],
    ]),
);
const orders = vi.fn(async () => []);
const walk = vi.fn();
vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<typeof import('@/core/capabilities/prices')>()),
  getMarketStatsBatch: () => stats(),
  getMarketOrders: () => orders(),
  getMarketWalkBatch: (...args: unknown[]) => walk(...args),
  getReferencePrices: async () => new Map(),
}));

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/type/:typeid', name: 'types-showinfo', component: { template: '<div />' } }],
});

const mountView = (pricing: string) => {
  localStorage.setItem('appraisal-pricing', pricing);
  const text = 'Tritanium 100\nPyerite 10';
  sessionStorage.setItem(
    'appraisal-session',
    JSON.stringify({ text, mode: 'exact', submitted: text }),
  );
  return mount(AppraisalView, {
    global: {
      plugins: [createPinia(), i18n, router],
      stubs: { MarketLocationPicker: true, TypeImage: true },
    },
  });
};

const cell = (wrapper: ReturnType<typeof mountView>, name: string, column: number) =>
  wrapper
    .findAll('tr')
    .find((tr) => tr.text().includes(name))!
    .findAll('td')[column]!;

describe('估价页：最优价 / 5% 价模式的星域均价箭头', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    stats.mockClear();
    orders.mockClear();
    walk.mockClear();
    i18n.global.locale.value = 'en-US';
  });

  for (const pricing of ['best', 'fivePercent']) {
    it(`${pricing}：箭头来自统计请求，小计列没有，没有均价的行没有，请求数不变`, async () => {
      const wrapper = mountView(pricing);
      await vi.waitFor(() => expect(wrapper.findAll('.appraisal-delta').length).toBe(2));
      await flushPromises();
      expect(cell(wrapper, 'Tritanium', 3).find('.appraisal-delta').text()).toBe('▼ 25.0%');
      expect(cell(wrapper, 'Tritanium', 4).find('.appraisal-delta').text()).toBe('▲ 25.0%');
      expect(cell(wrapper, 'Tritanium', 4).find('.appraisal-delta').attributes('title')).toContain(
        '25.0% above the regional average (regional average 4.00 ISK, 2026-12-13, volume 5,000)',
      );
      expect(cell(wrapper, 'Pyerite', 3).find('.appraisal-delta').exists()).toBe(false);
      expect(cell(wrapper, 'Tritanium', 5).find('.appraisal-delta').exists()).toBe(false);
      expect(cell(wrapper, 'Tritanium', 6).find('.appraisal-delta').exists()).toBe(false);
      expect(wrapper.find('[data-test="regional-note"]').exists()).toBe(true);
      expect(stats).toHaveBeenCalledTimes(1);
      expect(orders).not.toHaveBeenCalled();
      expect(walk).not.toHaveBeenCalled();
    });
  }
});
