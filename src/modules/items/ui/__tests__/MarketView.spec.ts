// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';
import { NPagination, NTabPane, NTabs } from 'naive-ui';
import { createRouter, createMemoryHistory } from 'vue-router';
import i18n from '@/core/i18n';
import MarketView from '../MarketView.vue';

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  getMarketGroup: async () => ({ marketGroupID: 1, hasTypes: true, name: { en: 'Group' } }),
  getMarketGroupPath: async () => [],
  getRepresentativeTypes: async () => ({ byMarketGroup: new Map() }),
  getType: async (id: number) => ({ typeID: id, published: true }),
}));
vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<typeof import('@/core/capabilities/prices')>()),
  getMarketGroupTypeIds: async () => Array.from({ length: 60 }, (_, index) => index + 1),
}));

const mountView = async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/market/:marketgroupid?', component: { template: '<div />' } }],
  });
  await router.push('/market/1');
  const wrapper = mount(MarketView, {
    props: { marketgroupid: '1' },
    global: {
      plugins: [createPinia(), i18n, router],
      components: { NTabs, NTabPane },
      stubs: {
        ItemBrowserLayout: { template: '<div><slot /></div>' },
        LazyRow: { template: '<div class="lazy-stub"><slot /></div>' },
        MarketGroupItem: true,
        MarketTicker: true,
        TypeMarketPanel: true,
      },
    },
  });
  await flushPromises();
  return wrapper;
};

describe('市场浏览器', () => {
  it('进入分组默认显示分组标签，条目全部渲染且不分页', async () => {
    const wrapper = await mountView();

    expect(wrapper.findAll('market-group-item-stub')).toHaveLength(60);
    expect(wrapper.findComponent(NPagination).exists()).toBe(false);
  });

  it('有详情和分组两个标签，页面带滚动价格条', async () => {
    const wrapper = await mountView();

    const labels = wrapper.findAll('.n-tabs-tab').map((tab) => tab.text());
    expect(labels).toEqual([i18n.global.t('marketBrowser.tabDetails'), i18n.global.t('marketBrowser.tabGroups')]);
    expect(wrapper.find('market-ticker-stub').exists()).toBe(true);
  });
});
