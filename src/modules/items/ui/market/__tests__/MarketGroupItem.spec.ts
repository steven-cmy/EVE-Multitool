// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import MarketGroupItem from '../MarketGroupItem.vue';

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  getType: async (id: number) => ({ typeID: id, name: { en: 'Thing' }, published: true }),
}));
vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<typeof import('@/core/capabilities/prices')>()),
  getMarketStats: async () => undefined,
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
    expect(wrapper.emitted('select')).toEqual([[34, 'description'], [34, 'compare'], [34, 'market']]);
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
