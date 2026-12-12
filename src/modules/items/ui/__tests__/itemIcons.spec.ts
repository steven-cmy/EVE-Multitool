// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import ReprocessView from '@/modules/reprocess/ui/ReprocessView.vue';
import GasHarvest from '@/modules/mining/ui/harvest/GasHarvest.vue';

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  listGroupsByCategory: async () => [{ groupID: 462, published: true, name: { en: 'Veldspar' } }],
  listTypeIdsByGroup: async () => [1230],
  getType: async () => ({
    typeID: 1230,
    published: true,
    volume: 0.1,
    portionSize: 100,
    name: { en: 'Veldspar' },
  }),
  getTypeMaterials: async () => ({
    typeID: 1230,
    materials: [{ materialTypeID: 34, quantity: 400 }],
  }),
  getTypeDogma: async () => undefined,
  getGroup: async () => ({
    groupID: 462,
    categoryID: 25,
    published: true,
    name: { en: 'Veldspar' },
  }),
  getCompressedTypeMap: async () => new Map<number, number>(),
  getMarketGroup: async () => undefined,
}));
vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<typeof import('@/core/capabilities/prices')>()),
  getMarketStatsBatch: async () => new Map(),
}));

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/type/:typeid', name: 'types-showinfo', component: { template: '<div />' } }],
});

const iconSrc = async (component: Parameters<typeof mount>[0], props = {}) => {
  const wrapper = mount(component, {
    props,
    global: { plugins: [createPinia(), i18n, router], stubs: { MarketLocationPicker: true } },
  });
  await flushPromises();
  await vi.waitFor(() => expect(wrapper.find('.type-label-icon').exists()).toBe(true));
  return wrapper.find('.type-label-icon').attributes('src');
};

describe('物品图标', () => {
  it('精炼表格的矿石名前有图标', async () => {
    expect(await iconSrc(ReprocessView)).toContain('/types/1230/icon');
  });

  it('采集表格的物品名前有图标', async () => {
    expect(await iconSrc(GasHarvest, { regionId: 10000002, priceBasis: 'sellBest' })).toContain(
      '/types/1230/icon',
    );
  });
});
