// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import ModuleBrowser from '../ModuleBrowser.vue';

const names = vi.hoisted(() => {
  let done: () => void = () => undefined;
  const ready = new Promise<void>((resolve) => (done = resolve));
  return { ready, done: () => done() };
});
const CLONING = [35894, 'Standup Cloning Center I', '', 1, 1, undefined, 0, 0];

vi.mock('@/core/sde', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/core/sde')>()),
  loadFittingIndexRows: async () => [[35894, 66, 1415, 1, 2215, 6, 0, 0, 0, 0, 0, 0]],
  loadEmpires: async () => new Map(),
  listGroupsByCategory: async () => [],
  getMarketGroupMap: async () => new Map(),
  getRepresentativeTypes: async () => new Map(),
  getSearchRowMap: () => names.ready.then(() => new Map([[35894, CLONING]])),
  searchTypes: async () => [CLONING],
}));

describe('ModuleBrowser 搜索', () => {
  it('数据加载完之前输入的搜索词，加载完后会显示结果', async () => {
    localStorage.setItem('locale', 'en-US');
    const wrapper = mount(ModuleBrowser, {
      props: {
        savedFits: [],
        requestedTab: 'modules',
        ship: { typeID: 35832, groupID: 1657, categoryID: 65 },
      },
      global: { plugins: [createPinia(), i18n] },
    });
    const tab = wrapper.findAll('[role="tab"]')[1];
    await tab?.trigger('click');
    await wrapper.find('.browser-search input').setValue('Cloning');
    await flushPromises();
    expect(wrapper.findAll('.browser-type')).toHaveLength(0);
    names.done();
    await flushPromises();
    expect(wrapper.findAll('.browser-type')).toHaveLength(1);
  });
});
