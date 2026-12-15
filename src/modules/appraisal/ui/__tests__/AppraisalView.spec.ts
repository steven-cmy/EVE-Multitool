// @vitest-environment jsdom
import './virtualScrollEnv';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import AppraisalView from '../AppraisalView.vue';


const TYPES: Record<number, string> = { 34: 'Tritanium', 35: 'Pyerite' };

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  findTypeByExactName: async (name: string) => {
    return Object.keys(TYPES)
      .map(Number)
      .find((id) => TYPES[id] === name);
  },
  getType: async (id: number) => ({ typeID: id, volume: 0.01, name: { en: TYPES[id] } }),
}));
const order = (price: number, volume: number, isBuy = false) => ({
  price,
  volume_remain: volume,
  is_buy_order: isBuy,
  location_id: 60003760,
  type_id: 0,
});
// Tritanium 两侧都够；Pyerite 卖单只有 4 个、没有买单
const orders = vi.fn(async (_regionId: number, typeId: number) =>
  typeId === 34
    ? [order(4, 60), order(6, 500), order(3, 1000, true)]
    : [order(50, 1), order(100, 3)],
);
vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<typeof import('@/core/capabilities/prices')>()),
  getMarketStatsBatch: async () =>
    new Map([
      [34, { buy: { best: 3 }, sell: { best: 4 } }],
      [35, { buy: { best: 40 }, sell: { best: 50 } }],
    ]),
  getMarketOrders: (regionId: number, typeId: number) => orders(regionId, typeId),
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
      stubs: { MarketLocationPicker: true, TypeImage: true },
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
    JSON.stringify({
      text: 'Tritanium 100\nPyerite 10',
      mode,
      submitted: 'Tritanium 100\nPyerite 10',
    }),
  );

describe('估价页', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    orders.mockClear();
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
    expect(wrapper.find('.appraisal-pricing').exists()).toBe(false);
  });

  it('最优价计价：单价 × 数量，不显示参考价列', async () => {
    localStorage.setItem('appraisal-pricing', 'best');
    saveSession('exact');
    const wrapper = mountView();
    await waitForRows(wrapper);

    expect(headers(wrapper)).toEqual([
      '',
      'Item',
      'Qty',
      'Buy (unit)',
      'Sell (unit)',
      'Buy subtotal',
      'Sell subtotal',
      'Volume',
    ]);
    // 按卖单小计排：Pyerite 50×10=500 在 Tritanium 4×100=400 前面
    expect(cells(wrapper).map((row) => row[1])).toEqual(['Pyerite', 'Tritanium']);
    expect(priceLabels(wrapper)).toEqual([
      'ISK 40.00',
      'ISK 50.00',
      'ISK 400.00',
      'ISK 500.00',
      'ISK 3.00',
      'ISK 4.00',
      'ISK 300.00',
      'ISK 400.00',
    ]);
    expect(wrapper.text()).toContain('Total buy');
    const actions = wrapper.find('.appraisal-actions');
    expect(actions.find('market-location-picker-stub').exists()).toBe(true);
    expect(actions.find('.appraisal-pricing').exists()).toBe(true);
    expect(orders).not.toHaveBeenCalled();
  });

  it('默认成交模式：按挂单累计，不足的只算有的部分并标红', async () => {
    saveSession('exact');
    const wrapper = mountView();
    await waitForRows(wrapper);

    expect(headers(wrapper)).toEqual([
      '',
      'Item',
      'Qty',
      'Buy (average)',
      'Sell (average)',
      'Buy subtotal',
      'Sell subtotal',
      'Volume',
    ]);
    // Tritanium 卖 4×60 + 6×40 = 480；Pyerite 要 10 个只有 4 个：50×1 + 100×3 = 350
    expect(priceLabels(wrapper)).toEqual([
      'ISK 3.00',
      'ISK 4.80',
      'ISK 300.00',
      'ISK 480.00',
      'ISK 0.00',
      'ISK 87.50',
      'ISK 0.00',
      'ISK 350.00',
    ]);
    const totals = wrapper
      .findAll('.appraisal-total .price')
      .map((el) => el.attributes('aria-label'));
    expect(totals).toEqual(['ISK 300.00', 'ISK 830.00']);
    const [full, short] = wrapper.findAll('tbody tr');
    expect(full!.find('.appraisal-short').exists()).toBe(false);
    expect(short!.find('.appraisal-tag.appraisal-short').attributes('title')).toBe(
      'Not enough sell orders: only 4 of 10 counted\nNot enough buy orders: only 0 of 10 counted',
    );
    expect(wrapper.text()).toContain('Items short of orders: 1');
  });

  it('输入后不自动估价；单独回车不算，Ctrl+Enter 才估', async () => {
    const wrapper = mountView();
    const textarea = wrapper.find('textarea');
    await textarea.setValue('Tritanium 100\nPyerite 10');
    await textarea.trigger('keydown', { key: 'Enter' });
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(orders).not.toHaveBeenCalled();
    expect(wrapper.findAll('tbody tr')).toHaveLength(0);

    await textarea.trigger('keydown', { key: 'Enter', ctrlKey: true });
    await waitForRows(wrapper);
  });

  it('只输入过没估价的内容，回到页面时不自动估价', async () => {
    const first = mountView();
    await first.find('textarea').setValue('Tritanium 100');
    await flushPromises();
    first.unmount();

    const second = mountView();
    await flushPromises();
    expect(second.find('textarea').element.value).toBe('Tritanium 100');
    expect(orders).not.toHaveBeenCalled();
  });

  it('离开后再进页面恢复输入与模式', async () => {
    const first = mountView();
    await first.find('textarea').setValue('Pyerite 10\nTritanium 100');
    await first.find('.appraisal-actions button').trigger('click');
    await waitForRows(first);
    first.findAll('input[type="radio"]')[1]!.element.dispatchEvent(new Event('change'));
    await flushPromises();
    first.unmount();

    const second = mountView();
    await waitForRows(second);
    expect(second.find('textarea').element.value).toBe('Pyerite 10\nTritanium 100');
    expect(headers(second)).toContain('Reference (unit)');
  });
});
