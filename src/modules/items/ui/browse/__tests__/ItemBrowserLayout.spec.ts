// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import { useBrowseStore } from '@/modules/items/store/BrowseStore';
import ItemBrowserLayout from '../ItemBrowserLayout.vue';

const groups = [
  { marketGroupID: 1, name: { en: 'Drones' } },
  { marketGroupID: 2, parentGroupID: 1, name: { en: 'Light' } },
];
vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  getMarketGroupMap: async () => new Map(groups.map((group) => [group.marketGroupID, group])),
  listCategories: async () => [],
  listAllGroups: async () => [],
  getRepresentativeTypes: async () => ({
    byMarketGroup: new Map([[1, 34], [2, 34]]),
    byGroup: new Map(),
    byCategory: new Map(),
  }),
}));

const mountLayout = async () => {
  const page = { template: '<div />' };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/market', name: 'market', component: page },
      { path: '/market/:marketgroupid', name: 'market-group', component: page },
    ],
  });
  await router.push('/market');
  const wrapper = mount(ItemBrowserLayout, {
    props: { mode: 'market' },
    global: {
      plugins: [createPinia(), i18n, router],
      stubs: {
        MarketTicker: true,
        TypePicker: true,
        CrumbIcon: true,
        DefaultLocationSetting: true,
        OrderSettingsPanel: true,
        NPopover: true,
      },
    },
  });
  await flushPromises();
  return { wrapper, router };
};

describe('物品浏览器外壳', () => {
  it('价格条是 div.browser 的最后一个子项', async () => {
    const { wrapper } = await mountLayout();
    expect(wrapper.find('.browser').element.lastElementChild?.tagName.toLowerCase()).toBe('market-ticker-stub');
  });

  it('看过分类页再回到市场页，恢复市场分组树', async () => {
    const { wrapper } = await mountLayout();
    await wrapper.setProps({ mode: 'category' });
    await flushPromises();
    expect(useBrowseStore().mode).toBe('category');
    await wrapper.setProps({ mode: 'market' });
    await flushPromises();
    expect(useBrowseStore().mode).toBe('market');
  });

  it('点有下级的分组只展开 / 收起，点最末级分组才跳转', async () => {
    const { wrapper, router } = await mountLayout();
    const names = () => wrapper.findAll('.tree-name').map((name) => name.text());
    expect(names()).toEqual(['Drones']);

    await wrapper.find('.tree-link').trigger('click');
    await flushPromises();
    expect(names()).toEqual(['Drones', 'Light']);
    expect(router.currentRoute.value.path).toBe('/market');

    await wrapper.findAll('.tree-link')[1]!.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/market/2');

    await wrapper.find('.tree-link').trigger('click');
    await flushPromises();
    expect(names()).toEqual(['Drones']);
    expect(router.currentRoute.value.path).toBe('/market/2');
  });
});
