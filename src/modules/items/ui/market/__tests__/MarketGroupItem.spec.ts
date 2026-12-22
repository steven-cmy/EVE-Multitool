// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import { useMarketStore } from '@/shared/market/MarketStore';
import MarketGroupItem from '../MarketGroupItem.vue';

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  getType: async (id: number) => ({ typeID: id, name: { en: 'Thing' }, published: true }),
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

describe('分组列表项', () => {
  it('三个按钮分别打开详情的描述、对比、市场标签，第三个叫“市场”', async () => {
    const wrapper = mountItem({ typeId: 34 });
    await flushPromises();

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
    await flushPromises();
    const market = useMarketStore();
    market.setMode('region');

    expect(wrapper.find('a.group-item-name-link').attributes('href')).toBe('/market?type=34');
    await wrapper.find('a.group-item-name-link').trigger('click');
    await wrapper.find('a.group-item-icon').trigger('click');
    await wrapper.find('a.group-item-price-link').trigger('click');

    expect(wrapper.emitted('select')).toEqual([[34, 'description'], [34, 'description'], [34, 'market']]);
    expect(market.mode).toBe('hub');
  });

  it('没有对比标签的物品，对比按钮置灰', async () => {
    const wrapper = mountItem({ typeId: 34 });
    await flushPromises();
    expect(wrapper.findAll('button.group-btn')[1]!.attributes('disabled')).toBeDefined();
  });

  it('分组项整行是链接，没有按钮', async () => {
    const wrapper = mountItem({ group: { to: { name: 'market-group' }, name: '舰船', description: '说明' } });
    await flushPromises();

    expect(wrapper.find('.group-item-name').text()).toBe('舰船');
    expect(wrapper.findAll('button.group-btn')).toHaveLength(0);
    expect(wrapper.find('a.link').exists()).toBe(true);
    expect(wrapper.text()).toContain('舰船');
  });
});
