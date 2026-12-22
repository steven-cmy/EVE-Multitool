// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import { useMarketPageStore } from '@/shared/market/MarketPageStore';
import MarketGroupItem from '../MarketGroupItem.vue';

const getType = vi.hoisted(() =>
  vi.fn(async (id: number) => ({ typeID: id, name: { en: 'Thing' }, published: true })),
);
vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  getType,
}));
vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<typeof import('@/core/capabilities/prices')>()),
  getMarketStats: async () => ({ sell: { best: 5, volume: 10, orderCount: 2 } }),
}));
vi.mock('vue-router', async (original) => ({
  ...(await original<typeof import('vue-router')>()),
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ resolve: (to: { query: Record<string, string> }) => ({ href: `/market?type=${to.query.type}` }) }),
}));

const mountItem = (props: Record<string, unknown>) =>
  mount(MarketGroupItem, {
    props,
    global: {
      plugins: [createPinia(), i18n],
      stubs: { RouterLink: { props: ['to'], template: '<a class="link"><slot /></a>' }, TypeImage: true, CrumbIcon: true },
    },
  });

/** 行停留一小段时间后才请求描述和价格 */
const settle = async () => {
  await vi.advanceTimersByTimeAsync(200);
  await flushPromises();
};

beforeEach(() => {
  vi.useFakeTimers();
  getType.mockClear();
});
afterEach(() => vi.useRealTimers());

describe('分组列表项', () => {
  it('快速滚过的行不发请求，停留后才取', async () => {
    const passed = mountItem({ typeId: 34, name: '三钛合金' });
    expect(passed.find('.group-item-name').text()).toContain('三钛合金');
    await vi.advanceTimersByTimeAsync(50);
    passed.unmount();
    await settle();
    expect(getType).not.toHaveBeenCalled();

    mountItem({ typeId: 34, name: '三钛合金' });
    await settle();
    expect(getType).toHaveBeenCalledWith(34);
  });

  it('三个按钮分别打开详情的描述、对比、市场标签，第三个叫“市场”', async () => {
    const wrapper = mountItem({ typeId: 34 });
    await settle();

    const buttons = wrapper.findAll('button.group-btn');
    expect(buttons.map((button) => button.text())).toEqual([
      i18n.global.t('marketBrowser.viewDetails'),
      i18n.global.t('marketBrowser.compare'),
      i18n.global.t('marketBrowser.market'),
    ]);
    for (const button of buttons) await button.trigger('click');
    expect(wrapper.emitted('select')).toEqual([[34, 'description'], [34, 'market']]); // 对比按钮在没有变体时置灰，点不动
  });

  it('名称和图标链到详情的描述标签，最优价链到市场标签并把范围切到星系', async () => {
    const wrapper = mountItem({ typeId: 34 });
    await settle();
    const market = useMarketPageStore();
    market.setMode('region');
    await settle(); // 换范围会重新取价

    expect(wrapper.find('a.group-item-name-link').attributes('href')).toBe('/market?type=34');
    await wrapper.find('a.group-item-name-link').trigger('click');
    await wrapper.find('a.group-item-icon').trigger('click');
    await wrapper.find('a.group-item-price-link').trigger('click');

    expect(wrapper.emitted('select')).toEqual([[34, 'description'], [34, 'description'], [34, 'market']]);
    expect(market.mode).toBe('hub');
  });

  it('没有对比标签的物品，对比按钮置灰', async () => {
    const wrapper = mountItem({ typeId: 34 });
    await settle();
    expect(wrapper.findAll('button.group-btn')[1]!.attributes('disabled')).toBeDefined();
  });

  it('分组项整行是链接，没有按钮', async () => {
    const wrapper = mountItem({ group: { to: { name: 'market-group' }, name: '舰船', description: '说明' } });
    await settle();

    expect(wrapper.find('.group-item-name').text()).toBe('舰船');
    expect(wrapper.findAll('button.group-btn')).toHaveLength(0);
    expect(wrapper.find('a.link').exists()).toBe(true);
    expect(wrapper.text()).toContain('舰船');
  });
});
