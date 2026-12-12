// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';
import { NPagination } from 'naive-ui';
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

describe('市场浏览器', () => {
  it('默认每页 25 条', async () => {
    const wrapper = mount(MarketView, {
      props: { marketgroupid: '1' },
      global: {
        plugins: [createPinia(), i18n],
        components: { NPagination },
        stubs: {
          ItemBrowserLayout: { template: '<div><slot /></div>' },
          TypeListItems: true,
        },
      },
    });
    await flushPromises();

    expect(wrapper.findAll('type-list-items-stub')).toHaveLength(25);
    const pagination = wrapper.findComponent(NPagination);
    expect(pagination.props('pageSize')).toBe(25);
    expect(pagination.props('pageSizes')).toContain(25);
  });
});
