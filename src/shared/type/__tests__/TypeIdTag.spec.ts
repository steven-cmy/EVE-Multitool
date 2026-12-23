// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import { SHOW_UNPUBLISHED } from '../showUnpublished';
import TypeIdTag from '../TypeIdTag.vue';
import TypeLabel from '../TypeLabel.vue';

// 搜索索引只收已发布物品
vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  getSearchRowMap: async () => new Map([[34, []]]),
}));

const render = async (props: { typeId: number; published?: boolean; showId?: boolean }) => {
  const wrapper = mount(TypeIdTag, { props, global: { plugins: [i18n] } });
  await flushPromises();
  return wrapper;
};

describe('typeID 角标', () => {
  it('主条目显示 typeID；已发布的没有眼睛图标', async () => {
    const wrapper = await render({ typeId: 34, showId: true });
    expect(wrapper.find('sup').text()).toBe('34');
    expect(wrapper.find('.type-id-unpublished').exists()).toBe(false);
  });

  it('其他物品不显示 typeID，已发布的什么都不加', async () => {
    expect((await render({ typeId: 34 })).find('.type-id-tag').exists()).toBe(false);
    expect((await render({ typeId: 595 })).find('sup').exists()).toBe(false);
  });

  it('未发布的加划线眼睛：不在索引里，或明确给了 published=false', async () => {
    expect((await render({ typeId: 595 })).find('.type-id-unpublished').exists()).toBe(true);
    expect((await render({ typeId: 34, published: false })).find('.type-id-unpublished').exists()).toBe(true);
  });

  it('物品名组件只在详情页（注入了开关）里给未发布的物品加眼睛，不带 typeID', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/type/:typeid', name: 'types-showinfo', component: { template: '<div />' } }],
    });
    const label = async (provide: Record<symbol, unknown>) => {
      const wrapper = mount(TypeLabel, {
        props: { typeId: 595, name: 'Old Ship' },
        global: { plugins: [router, i18n], provide },
      });
      await flushPromises();
      return wrapper;
    };
    expect((await label({})).find('.type-id-unpublished').exists()).toBe(false);
    const shown = await label({ [SHOW_UNPUBLISHED as symbol]: true });
    expect(shown.find('.type-id-unpublished').exists()).toBe(true);
    expect(shown.find('sup').exists()).toBe(false);
  });
});
