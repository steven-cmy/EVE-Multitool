// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import ModuleBrowser from '../ModuleBrowser.vue';

const group = (marketGroupID: number, en: string, parentGroupID?: number) => ({
  marketGroupID,
  parentGroupID,
  name: { en },
  hasTypes: false,
});

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  loadFittingIndexRows: async () => [
    // 第 17 列是 factionID
    [587, 6, 25, 1, 61, 0, 0, 0, 0, 0, 0, 0, 587, 0, 0, 0, 500002],
    [17703, 6, 25, 4, 0, 0, 0, 0, 0, 0, 0, 0, 17703, 0, 0, 0, 500011],
    [600, 6, 26, 1, 0],
  ],
  loadEmpires: async () => new Map([[500002, { en: 'Minmatar' }]]),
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

  it('船组下按帝国 / 非帝国分子分类并标注数量，只有子分类带图标', async () => {
    localStorage.setItem('locale', 'en-US');
    const wrapper = mount(ModuleBrowser, {
      props: { savedFits: [] },
      global: { plugins: [createPinia(), i18n] },
    });
    await flushPromises();
    await wrapper.findAll('.browser-group')[1]!.trigger('click');
    const groups = wrapper.findAll('.browser-group');
    expect(groups.map((row) => row.text())).toEqual([
      '▸Cruiser',
      '▸Frigate',
      '▸Minmatar [1]',
      '▸Non-Empire [1]',
    ]);
    expect(groups.map((row) => row.find('.crumb-icon').exists())).toEqual([false, false, true, true]);
    // 非帝国是占位图标，不是某艘船的图
    expect(groups[3]!.find('.crumb-icon img').exists()).toBe(false);
  });
});
