// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import { SHOW_TYPE_ID } from '../showTypeId';
import TypeIdTag from '../TypeIdTag.vue';
import TypeLabel from '../TypeLabel.vue';

// 搜索索引只收已发布物品
vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  getSearchRowMap: async () => new Map([[34, []]]),
}));

const render = async (props: { typeId: number; published?: boolean }) => {
  const wrapper = mount(TypeIdTag, { props, global: { plugins: [i18n] } });
  await flushPromises();
  return wrapper;
};

describe('typeID 角标', () => {
  it('显示 typeID；已发布的没有眼睛图标', async () => {
    const wrapper = await render({ typeId: 34 });
    expect(wrapper.find('sup').text()).toBe('34');
    expect(wrapper.find('.type-id-unpublished').exists()).toBe(false);
  });

  it('未发布的加划线眼睛：不在索引里，或明确给了 published=false', async () => {
    expect((await render({ typeId: 595 })).find('.type-id-unpublished').exists()).toBe(true);
    expect((await render({ typeId: 34, published: false })).find('.type-id-unpublished').exists()).toBe(true);
  });

  it('物品名组件只在详情页（注入了开关）里带角标', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/type/:typeid', name: 'types-showinfo', component: { template: '<div />' } }],
    });
    const label = (provide: Record<symbol, unknown>) =>
      mount(TypeLabel, {
        props: { typeId: 34, name: 'Tritanium' },
        global: { plugins: [router, i18n], provide },
      });
    expect(label({}).find('sup').exists()).toBe(false);
    expect(label({ [SHOW_TYPE_ID as symbol]: true }).find('sup').text()).toBe('34');
  });
});
