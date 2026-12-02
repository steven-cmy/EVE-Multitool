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
  listGroupsByCategory: async () => [
    { groupID: 26, categoryID: 6, name: { en: 'Cruiser' }, published: true },
    { groupID: 25, categoryID: 6, name: { en: 'Frigate' }, published: true },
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
  it('按分类列表的船组显示（含无市场分组的舰船），不用市场分组', async () => {
    localStorage.setItem('locale', 'en-US');
    const wrapper = mount(ModuleBrowser, {
      props: { savedFits: [] },
      global: { plugins: [createPinia(), i18n] },
    });
    await flushPromises();
    expect(wrapper.findAll('.browser-group').map((row) => row.text())).toEqual(['▸Cruiser', '▸Frigate']);
  });
});
