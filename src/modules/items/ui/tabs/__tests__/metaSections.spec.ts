// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { computed } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import i18n from '@/core/i18n';
import type { SdeType } from '@/core/sde';
import { BLUEPRINT_KIND } from '../../useBlueprintKinds';
import UsageList from '../UsageList.vue';
import VariationsTab from '../VariationsTab.vue';

vi.mock('@/core/sde', async (original) => {
  const sde = await original<typeof import('@/core/sde')>();
  const row = (id: number, name: string, group: number, meta: number) => [id, name, '', group, 1, { en: name }, 0, meta];
  return {
    ...sde,
    listAllGroups: async () => [
      { groupID: 76, name: { en: 'Capacitor Booster Charge' } },
      { groupID: 77, name: { en: 'Other Charge' } },
    ],
    getSearchRowMap: async () =>
      new Map(
        [
          row(1, 'Cap Booster 400', 76, 1),
          row(2, 'Navy Cap Booster 400', 76, 4),
          row(3, 'Alone', 77, 1),
          row(691, 'Rifter Blueprint', 105, 0),
          row(11372, 'Wolf Blueprint', 105, 2),
        ].map((entry) => [entry[0], entry]),
      ),
    loadVariationIndex: async () =>
      sde.buildVariationIndex({
        release: 'test',
        metaGroups: [
          [1, { en: 'Tech I' }],
          [2, { en: 'Tech II' }],
          [4, { en: 'Faction' }],
        ],
        techGroups: [],
        families: [[587, 1, 1, 11371, 2, 1]],
        blueprints: [
          [691, 587, 3, 1],
          [11372, 11371, 6, 1],
        ],
      }),
  };
});

const options = () => ({
  plugins: [
    createPinia(),
    i18n,
    createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/type/:typeid', name: 'types-showinfo', component: { template: '<div />' } }],
    }),
  ],
});

describe('按元组分组', () => {
  it('同一物品组里有几种元组时加小标题，只有一种时不加', async () => {
    i18n.global.locale.value = 'en-US';
    const wrapper = mount(UsageList, {
      props: {
        sections: [{ key: 'charge', entries: [{ typeID: 2 }, { typeID: 1 }, { typeID: 3 }] }],
        sectionPrefix: 'types.usage.with',
      },
      global: options(),
    });
    await flushPromises();
    expect(wrapper.findAll('h5').map((title) => title.text())).toEqual(['Tech I', 'Faction']);
    const groups = wrapper.findAll('.usage-group');
    expect(groups[0]!.findAll('li').map((item) => item.text())).toEqual(['Cap Booster 400', 'Navy Cap Booster 400']);
    expect(groups[1]!.find('h5').exists()).toBe(false);
  });

  it('蓝图的衍生型标出 BPO 和 BPC，图标跟随切换，没有原版的显示拷贝', async () => {
    const wrapper = mount(VariationsTab, {
      props: { type: { typeID: 691, groupID: 105, published: true, name: { en: 'Rifter Blueprint' } } as SdeType },
      global: { ...options(), provide: { [BLUEPRINT_KIND as symbol]: computed(() => 'bp') } },
    });
    await flushPromises();
    expect(wrapper.findAll('h3').map((title) => title.text())).toEqual(['Tech I 1', 'Tech II 1']);
    const items = wrapper.findAll('li');
    expect(items.map((item) => item.findAll('.kind-tag').map((tag) => tag.text()))).toEqual([['BPO', 'BPC'], ['BPC']]);
    expect(items.map((item) => /bpc/.test(item.find('img').attributes('src') ?? ''))).toEqual([false, true]);
    expect(items[0]!.classes()).toContain('is-current');
  });
});
