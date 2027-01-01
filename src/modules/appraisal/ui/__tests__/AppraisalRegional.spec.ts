// @vitest-environment jsdom
import './virtualScrollEnv';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import type { MarketWalkResult } from '@/core/capabilities/prices';
import AppraisalView from '../AppraisalView.vue';

const NAMES: Record<number, string> = { 1: 'Above', 2: 'Below', 3: 'NoHistory', 4: 'Equal', 5: 'Mixed' };

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  findTypeByExactName: async (name: string) =>
    Object.keys(NAMES)
      .map(Number)
      .find((id) => NAMES[id] === name)
      ? 9_000_000 + Object.keys(NAMES).map(Number).find((id) => NAMES[id] === name)!
      : undefined,
  getType: async (id: number) => ({ typeID: id, volume: 1, name: { en: NAMES[id - 9_000_000] } }),
}));

const fill = (average: number) => ({ filled: 10, total: average * 10, average, short: false });
const regional = (average: number) => ({ average, volume: 123456, date: '2026-12-13' });

/** 单价：买 / 卖；星域均价 */
const DATA: Record<number, { buy: number; sell: number; regional: ReturnType<typeof regional> | null | undefined }> = {
  1: { buy: 9, sell: 12.5, regional: regional(10) },
  2: { buy: 7.5, sell: 8, regional: regional(10) },
  3: { buy: 5, sell: 6, regional: null },
  4: { buy: 10, sell: 10, regional: regional(10) },
  5: { buy: 12, sell: 8, regional: regional(10) },
};

const walkBatch = vi.fn(async (_location: unknown, items: { typeId: number; quantity: number }[]) => {
  const results = new Map<number, MarketWalkResult>();
  for (const item of items) {
    const data = DATA[item.typeId - 9_000_000]!;
    results.set(item.typeId, {
      buy: fill(data.buy),
      sell: fill(data.sell),
      ...(data.regional !== undefined && { regionalAverage: data.regional }),
    });
  }
  return { results, viaBackend: true };
});
const orders = vi.fn(async () => []);
vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<typeof import('@/core/capabilities/prices')>()),
  getMarketWalkBatch: (...args: Parameters<typeof walkBatch>) => walkBatch(...args),
  getMarketOrders: () => orders(),
  getReferencePrices: async () => new Map(),
}));

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/type/:typeid', name: 'types-showinfo', component: { template: '<div />' } }],
});

const text = Object.values(NAMES)
  .map((name) => `${name} 10`)
  .join('\n');

const mountWith = (mode: 'exact' | 'quick' = 'exact') => {
  sessionStorage.setItem('appraisal-session', JSON.stringify({ text, mode, submitted: text }));
  return mount(AppraisalView, {
    global: { plugins: [createPinia(), i18n, router], stubs: { MarketLocationPicker: true, TypeImage: true } },
  });
};

/** 某一行的某一列单元格 */
const cell = (wrapper: VueWrapper, name: string, column: number) => {
  const row = wrapper.findAll('tr').find((tr) => tr.text().includes(name));
  expect(row, `row ${name}`).toBeTruthy();
  return row!.findAll('td')[column]!;
};

// 列：0 图标，1 名称，2 数量，3 买单均价，4 卖单均价，5 买单小计，6 卖单小计
/** 点开页面上所有问号，返回弹出说明里的文字 */
async function helpText(wrapper: VueWrapper) {
  for (const button of wrapper.findAll('[data-test="help"]')) await button.trigger('click');
  return [...document.querySelectorAll('[data-test="help-text"]')].map((el) => el.textContent).join(' ');
}

describe('估价页：星域均价箭头', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    walkBatch.mockClear();
    orders.mockClear();
    i18n.global.locale.value = 'en-US';
  });

  it('单价高于星域均价显示 ▲ 并写出相差的百分比，提示写明百分比、均价、日期和成交量', async () => {
    const wrapper = mountWith();
    await vi.waitFor(() => expect(wrapper.findAll('.appraisal-delta').length).toBeGreaterThan(0));
    await flushPromises();
    const sell = cell(wrapper, 'Above', 4).find('.appraisal-delta');
    expect(sell.text()).toBe('▲ 25.0%');
    // 卖单价偏高是差，买单价偏低也是差
    expect(sell.classes()).toContain('appraisal-worse');
    expect(sell.attributes('title')).toBe(
      '25.0% above the regional average (regional average 10.00 ISK, 2026-12-13, volume 123,456)',
    );
    // 买单均价 9 低于 10
    const buy = cell(wrapper, 'Above', 3).find('.appraisal-delta');
    expect(buy.text()).toBe('▼ 10.0%');
    expect(buy.classes()).toContain('appraisal-worse');
    expect(buy.attributes('title')).toContain('10.0% below the regional average');
  });

  it('两侧可以一高一低；相等不显示；没有均价（null）不显示', async () => {
    const wrapper = mountWith();
    await vi.waitFor(() => expect(wrapper.findAll('.appraisal-delta').length).toBeGreaterThan(0));
    await flushPromises();
    expect(cell(wrapper, 'Mixed', 3).find('.appraisal-delta').text()).toBe('▲ 20.0%');
    expect(cell(wrapper, 'Mixed', 4).find('.appraisal-delta').text()).toBe('▼ 20.0%');
    // 买单价偏高、卖单价偏低都是好
    expect(cell(wrapper, 'Mixed', 3).find('.appraisal-delta').classes()).toContain('appraisal-better');
    expect(cell(wrapper, 'Mixed', 4).find('.appraisal-delta').classes()).toContain('appraisal-better');
    expect(cell(wrapper, 'Below', 3).find('.appraisal-delta').text()).toBe('▼ 25.0%');
    expect(cell(wrapper, 'Equal', 3).find('.appraisal-delta').exists()).toBe(false);
    expect(cell(wrapper, 'Equal', 4).find('.appraisal-delta').exists()).toBe(false);
    expect(cell(wrapper, 'NoHistory', 3).find('.appraisal-delta').exists()).toBe(false);
    expect(cell(wrapper, 'NoHistory', 4).find('.appraisal-delta').exists()).toBe(false);
  });

  it('小计列没有箭头；页面说明里写了来源 EVE Ref 并带链接', async () => {
    const wrapper = mountWith();
    await vi.waitFor(() => expect(wrapper.findAll('.appraisal-delta').length).toBeGreaterThan(0));
    await flushPromises();
    for (const name of Object.values(NAMES)) {
      expect(cell(wrapper, name, 5).find('.appraisal-delta').exists()).toBe(false);
      expect(cell(wrapper, name, 6).find('.appraisal-delta').exists()).toBe(false);
    }
    const note = wrapper.find('[data-test="regional-note"]');
    const help = await helpText(wrapper);
    expect(help).toContain('latest full trading day');
    expect(help).toContain('may differ slightly from the game');
    const link = note.find('a');
    expect(link.text()).toBe('EVE Ref');
    expect(link.attributes('href')).toBe('https://everef.net');
  });

  it('系数只改价格，箭头和百分比仍按原价比较', async () => {
    localStorage.setItem('appraisal-coefficient', '50');
    const wrapper = mountWith();
    await vi.waitFor(() => expect(wrapper.findAll('.appraisal-delta').length).toBeGreaterThan(0));
    await flushPromises();
    expect(cell(wrapper, 'Above', 4).text()).toContain('6.25');
    expect(cell(wrapper, 'Above', 4).find('.appraisal-delta').text()).toBe('▲ 25.0%');
  });

  it('快速模式没有箭头，也不发成交请求', async () => {
    const wrapper = mountWith('quick');
    await flushPromises();
    expect(wrapper.findAll('.appraisal-delta')).toHaveLength(0);
    expect(wrapper.find('[data-test="regional-note"]').exists()).toBe(false);
    expect(walkBatch).not.toHaveBeenCalled();
  });

  it('带箭头不增加请求：5 个物品一批、没有订单请求', async () => {
    const wrapper = mountWith();
    await vi.waitFor(() => expect(wrapper.findAll('.appraisal-delta').length).toBeGreaterThan(0));
    expect(walkBatch).toHaveBeenCalledTimes(1);
    expect(orders).not.toHaveBeenCalled();
  });

  it('后端没给均价字段的结果（直连兜底）没有箭头', async () => {
    for (const data of Object.values(DATA)) {
      data.regional = undefined;
    }
    const wrapper = mountWith();
    await vi.waitFor(() => expect(walkBatch).toHaveBeenCalled());
    await flushPromises();
    expect(wrapper.findAll('.appraisal-delta')).toHaveLength(0);
    DATA[1]!.regional = regional(10);
    DATA[2]!.regional = regional(10);
    DATA[3]!.regional = null;
    DATA[4]!.regional = regional(10);
    DATA[5]!.regional = regional(10);
  });
});
