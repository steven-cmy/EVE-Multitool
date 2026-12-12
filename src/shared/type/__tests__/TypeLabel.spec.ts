// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { describe, expect, it } from 'vitest';
import TypeLabel from '../TypeLabel.vue';

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/type/:typeid', name: 'types-showinfo', component: { template: '<div />' } }],
});

const render = (props: Record<string, unknown>) =>
  mount(TypeLabel, { props: { typeId: 34, name: 'Tritanium', ...props }, global: { plugins: [router] } });

describe('TypeLabel', () => {
  it('默认链接到物品详情页', () => {
    const wrapper = render({});
    expect(wrapper.find('a').attributes('href')).toBe('/type/34');
    expect(wrapper.text()).toBe('Tritanium');
  });

  it('可在新标签页打开', () => {
    const link = render({ newTab: true }).find('a');
    expect(link.attributes('target')).toBe('_blank');
  });

  it('typeId 无效或 link=false 时为纯文本', () => {
    expect(render({ typeId: 0 }).find('a').exists()).toBe(false);
    expect(render({ link: false }).find('a').exists()).toBe(false);
  });
});
