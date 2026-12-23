// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';
import { NPagination, NTabPane, NTabs } from 'naive-ui';
import { createRouter, createMemoryHistory } from 'vue-router';
import i18n from '@/core/i18n';
import { useMarketPageStore } from '@/shared/market/MarketPageStore';
import MarketView from '../MarketView.vue';

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  getMarketGroup: async () => ({ marketGroupID: 1, hasTypes: true, name: { en: 'Group' } }),
  getRepresentativeTypes: async () => ({ byMarketGroup: new Map() }),
  // 60 个在分组 1，1 个在别的分组
  getSearchRowMap: async () =>
    new Map(
      Array.from({ length: 61 }, (_, index) => [
        index + 1,
        [index + 1, `Item ${index + 1}`, '', 1, index < 60 ? 1 : 2],
      ]),
    ),
  getType: async (id: number) => ({ typeID: id, published: true, name: { en: `Item ${id}` } }),
  listRegions: async () => [{ regionID: 10000002, name: { en: 'The Forge', zh: '伏尔戈' } }],
}));
vi.mock('@/core/sde/industry', async (original) => ({
  ...(await original<typeof import('@/core/sde/industry')>()),
  getSystemRow: async (id: number) => [id, 'Jita', '吉他', 10000002, {}, {}],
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
        ItemBrowserLayout: {
          template: '<div><slot :crumbs="[{ name: \'Ships\', to: \'/market/1\' }]" /></div>',
        },
        BrowserList: {
          props: ['ids'],
          template: '<div class="list-stub"><div v-for="id in ids" :key="id"><slot :id="id" /></div></div>',
        },
        MarketGroupItem: true,
        SystemSelect: true,
        TypeAttributes: true,
      },
    },
  });
  await flushPromises();
  return wrapper;
};

describe('市场浏览器', () => {
  it('进入分组默认显示分组标签，列出该分组的全部物品且不分页', async () => {
    const wrapper = await mountView();

    expect(wrapper.findAll('market-group-item-stub')).toHaveLength(60);
    expect(wrapper.findComponent(NPagination).exists()).toBe(false);
  });

  it('小字按所选范围写明哪里的市场；标题是选中的物品，没选时是分组名；面包屑在标题栏下方', async () => {
    i18n.global.locale.value = 'en-US';
    const wrapper = await mountView();
    const store = useMarketPageStore();
    const heading = () => wrapper.find('.panel-head .panel-kicker').text();
    expect(wrapper.find('.panel-head h1').text()).toBe('Group');
    store.setMode('hub');
    await flushPromises();
    expect(heading()).toBe('Jita System Market');
    store.setMode('region');
    await flushPromises();
    expect(heading()).toBe('The Forge Region Market');
    store.setMode('universe');
    await flushPromises();
    expect(heading()).toBe('Universe Market');
    await wrapper.vm.$router.push('/market/1?type=7');
    await flushPromises();
    expect(wrapper.find('.panel-head h1').text()).toBe('Item 7');
    expect(wrapper.find('.panel-head + .browser-path').text()).toBe('Ships');
  });

  it('有详情和分组两个标签', async () => {
    const wrapper = await mountView();

    const labels = wrapper.findAll('.n-tabs-tab').map((tab) => tab.text());
    expect(labels).toEqual([i18n.global.t('marketBrowser.tabDetails'), i18n.global.t('marketBrowser.tabGroups')]);

  });
});
