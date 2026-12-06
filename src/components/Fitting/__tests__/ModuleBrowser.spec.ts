import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import ModuleBrowser from '../ModuleBrowser.vue';

const group = (marketGroupID: number, en: string, parentGroupID?: number) => ({
  marketGroupID,
  parentGroupID,
  name: { en },
  hasTypes: false,
});

vi.mock('@/api/sde', async (original) => ({
  ...(await original<typeof import('@/api/sde')>()),
  loadFittingIndexRows: async () => [
    [587, 6, 25, 1, 61],
    [600, 6, 26, 1, 0],
  ],
  getSearchRowMap: async () => new Map(),
  getMarketGroupMap: async () =>
    new Map(
      [group(4, 'Ships'), group(1361, 'Frigates', 4), group(61, 'Minmatar', 1361)].map((entry) => [
        entry.marketGroupID,
        entry,
      ]),
    ),
}));

describe('ModuleBrowser 舰船标签', () => {
  it('按市场分组树显示舰船（和市场列表一致），没有市场分组的舰船收在“其他”里', async () => {
    localStorage.setItem('locale', 'en-US');
    const wrapper = mount(ModuleBrowser, {
      props: { savedFits: [] },
      global: { plugins: [createPinia(), i18n] },
    });
    await flushPromises();
    // 顶层的“舰船”大分类不显示，从各舰船类别开始
    expect(wrapper.findAll('.browser-group').map((row) => row.text())).toEqual(['▸Frigates', '▸Other']);
    await wrapper.findAll('.browser-group')[0].trigger('click');
    expect(wrapper.findAll('.browser-group').map((row) => row.text())).toEqual([
      '▸Frigates',
      '▸Minmatar',
      '▸Other',
    ]);
  });
});
