// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import ModuleBrowser from '../ModuleBrowser.vue';

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  loadFittingIndexRows: async () => [
    [3001, 8, 100, 1, 70],
    [3002, 8, 200, 1, 70],
    [500, 7, 300, 1, 80],
  ],
  listGroupsByCategory: async () => [],
  getSearchRowMap: async () =>
    new Map([
      [3001, [3001, 'Charge A', '弹药甲', 100, 70]],
      [3002, [3002, 'Charge B', '弹药乙', 200, 70]],
      [500, [500, 'Module', '装备', 300, 80]],
    ]),
  getMarketGroupMap: async () =>
    new Map([
      [70, { marketGroupID: 70, name: { en: 'Ammo' }, hasTypes: true, iconID: 1234 }],
      [80, { marketGroupID: 80, name: { en: 'Weapons' }, hasTypes: true }],
    ]),
  getRepresentativeTypes: async () => ({
    byGroup: new Map(),
    byCategory: new Map(),
    byMarketGroup: new Map([[80, 500]]),
  }),
}));

const mountCharges = async (tab: 'charges' | 'modules', extra: Record<string, unknown> = {}) => {
  const wrapper = mount(ModuleBrowser, {
    props: {
      savedFits: [],
      chargeContext: { groups: [100], moduleName: 'Gun' },
      chargeModules: [{ typeID: 900, groups: [200], moduleName: 'Launcher' }],
      ...extra,
    },
    global: { plugins: [createPinia(), i18n] },
  });
  await flushPromises();
  await wrapper.setProps({ requestedTab: tab });
  return wrapper;
};

const names = (wrapper: Awaited<ReturnType<typeof mountCharges>>) =>
  wrapper.findAll('.browser-type .browser-row-name').map((row) => row.text());

describe('ModuleBrowser 弹药过滤', () => {
  it('取消装备图标后连同选中装备的过滤一起去掉', async () => {
    localStorage.setItem('locale', 'en-US');
    const wrapper = await mountCharges('charges');
    await flushPromises();
    // 默认按当前选中的装备过滤
    expect(names(wrapper)).toEqual(['Charge A']);

    const button = wrapper.find('.browser-charger');
    await button.trigger('click');
    expect(names(wrapper)).toEqual(['Charge B']);

    // 再点一次取消：回到完整弹药列表（折叠的市场分组），不再保留选中装备的过滤
    await button.trigger('click');
    expect(wrapper.find('.browser-heading').exists()).toBe(false);
    expect(names(wrapper)).not.toContain('Charge A');
    expect(wrapper.findAll('.browser-group').length).toBeGreaterThan(0);
  });

  it('换了选中装备后重新按它过滤', async () => {
    localStorage.setItem('locale', 'en-US');
    const wrapper = await mountCharges('charges');
    await flushPromises();
    const button = wrapper.find('.browser-charger');
    await button.trigger('click');
    await button.trigger('click');
    await wrapper.setProps({ chargeContext: { groups: [200], moduleName: 'Launcher' } });
    expect(names(wrapper)).toEqual(['Charge B']);
  });
});

describe('ModuleBrowser 分组图标', () => {
  it('分组行带图标', async () => {
    localStorage.setItem('locale', 'en-US');
    const wrapper = await mountCharges('modules', { chargeContext: undefined });
    await flushPromises();
    const groups = wrapper.findAll('.browser-group');
    expect(groups.length).toBeGreaterThan(0);
    for (const row of groups) {
      expect(row.find('.crumb-icon').exists()).toBe(true);
    }
  });
});
