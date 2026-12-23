// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import HomeView from '@/app/ui/HomeView.vue';
import i18n from '@/core/i18n';
import appRouter from '@/app/router';
import { externalLinks, tools } from '@/app/registry';

const render = () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: appRouter.getRoutes().map((route) => ({
      path: route.path,
      name: route.name,
      component: { template: '<div />' },
    })),
  });
  return mount(HomeView, {
    global: { plugins: [router, i18n], stubs: { 'n-icon': true, TypePicker: true } },
  });
};

beforeEach(() => localStorage.clear());

describe('首页', () => {
  it('每个工具恰好出现一次，外链只有一份且排在最后', () => {
    const wrapper = render();
    const cards = wrapper.findAll('.tool');
    expect(cards).toHaveLength(tools.length + externalLinks.length);
    expect(new Set(cards.map((card) => card.attributes('href'))).size).toBe(cards.length);
    expect(cards[cards.length - 1].attributes('href')).toBe(
      externalLinks[externalLinks.length - 1].url,
    );
  });

  it('没有用过工具时不显示“最近使用”', () => {
    expect(render().find('.recent').exists()).toBe(false);
    localStorage.setItem('recent-tools', '["map"]');
    expect(render().findAll('.recent-link')).toHaveLength(1);
  });
});
