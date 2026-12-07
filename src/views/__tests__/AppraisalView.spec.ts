import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import AppraisalView from '../AppraisalView.vue';

const TYPES: Record<number, string> = { 34: 'Tritanium', 35: 'Pyerite' };

vi.mock('@/api/sde', async (original) => ({
  ...(await original<typeof import('@/api/sde')>()),
  findTypeByExactName: async (name: string) => {
    return Object.keys(TYPES).map(Number).find((id) => TYPES[id] === name);
  },
  getType: async (id: number) => ({ typeID: id, volume: 0.01, name: { en: TYPES[id] } }),
}));
vi.mock('@/api/market', async (original) => ({
  ...(await original<typeof import('@/api/market')>()),
  getMarketStatsBatch: async () =>
    new Map([
      [34, { buy: { best: 3 }, sell: { best: 4 } }],
      [35, { buy: { best: 40 }, sell: { best: 50 } }],
    ]),
  getReferencePrices: async () =>
    new Map([
      [34, { averagePrice: 5 }],
      [35, { averagePrice: 20 }],
    ]),
}));

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/type/:typeid', name: 'types-showinfo', component: { template: '<div />' } }],
});

const mountView = () =>
  mount(AppraisalView, {
    global: {
      plugins: [createPinia(), i18n, router],
      stubs: { MarketLocationPicker: true, PriceMethodPicker: true, TypeImage: true },
    },
  });

const waitForRows = async (wrapper: VueWrapper) => {
  await flushPromises();
  await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(2));
};

const headers = (wrapper: VueWrapper) => wrapper.findAll('thead th').map((th) => th.text());
const cells = (wrapper: VueWrapper) =>
  wrapper.findAll('tbody tr').map((tr) => tr.findAll('td').map((td) => td.text()));
const priceLabels = (wrapper: VueWrapper) =>
  wrapper.findAll('tbody .price').map((el) => el.attributes('aria-label'));

const saveSession = (mode: 'exact' | 'quick') =>
  sessionStorage.setItem(
    'appraisal-session',
    JSON.stringify({ text: 'Tritanium 100\nPyerite 10', mode }),
  );

describe('估价页', () => {
  beforeEach(() => {
    sessionStorage.clear();
    i18n.global.locale.value = 'en-US';
  });

  it('快速模式显示参考单价与小计，按小计从高到低排', async () => {
    saveSession('quick');
    const wrapper = mountView();
    await waitForRows(wrapper);

    expect(headers(wrapper)).toEqual(['', 'Item', 'Qty', 'Reference (unit)', 'Subtotal', 'Volume']);
    // Tritanium 5×100=500 排在 Pyerite 20×10=200 前面
    expect(cells(wrapper).map((row) => row[1])).toEqual(['Tritanium', 'Pyerite']);
    expect(priceLabels(wrapper)).toEqual(['ISK 5.00', 'ISK 500.00', 'ISK 20.00', 'ISK 200.00']);
    expect(wrapper.text()).not.toContain('Total buy');
    expect(wrapper.text()).toContain('Total reference');
    expect(wrapper.find('market-location-picker-stub').exists()).toBe(false);
    expect(wrapper.find('price-method-picker-stub').exists()).toBe(false);
  });

  it('精确模式不显示参考价列', async () => {
    saveSession('exact');
    const wrapper = mountView();
    await waitForRows(wrapper);

    expect(headers(wrapper)).toEqual(['', 'Item', 'Qty', 'Buy (unit)', 'Sell (unit)', 'Subtotal', 'Volume']);
    // 按卖单小计排：Pyerite 50×10=500 在 Tritanium 4×100=400 前面
    expect(cells(wrapper).map((row) => row[1])).toEqual(['Pyerite', 'Tritanium']);
    expect(priceLabels(wrapper)).toEqual([
      'ISK 40.00',
      'ISK 50.00',
      'ISK 500.00',
      'ISK 3.00',
      'ISK 4.00',
      'ISK 400.00',
    ]);
    expect(wrapper.text()).toContain('Total buy');
    const actions = wrapper.find('.appraisal-actions');
    expect(actions.find('market-location-picker-stub').exists()).toBe(true);
    expect(actions.find('price-method-picker-stub').exists()).toBe(true);
  });

  it('离开后再进页面恢复输入与模式', async () => {
    const first = mountView();
    await first.find('textarea').setValue('Pyerite 10\nTritanium 100');
    first.findAll('input[type="radio"]')[1]!.element.dispatchEvent(new Event('change'));
    await flushPromises();
    first.unmount();

    const second = mountView();
    await waitForRows(second);
    expect(second.find('textarea').element.value).toBe('Pyerite 10\nTritanium 100');
    expect(headers(second)).toContain('Reference (unit)');
  });
});
