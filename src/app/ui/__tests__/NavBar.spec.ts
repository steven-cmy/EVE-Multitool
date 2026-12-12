// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import NavBar from '@/app/ui/NavBar.vue';
import i18n from '@/core/i18n';
import appRouter from '@/app/router';
import { externalLinks, groups, toolForRoute, tools } from '@/app/registry';

const page = { template: '<div />' };

const render = async (path: string) => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: appRouter.getRoutes().map((route) => ({
      path: route.path,
      name: route.name,
      component: page,
    })),
  });
  await router.push(path);
  const wrapper = mount(NavBar, {
    attachTo: document.body,
    global: { plugins: [router, i18n], stubs: { 'n-icon': true } },
  });
  return { wrapper, router };
};

afterEach(() => {
  document.body.innerHTML = '';
});

describe('工具注册表', () => {
  it('每个工具都有路由、分组和文案', () => {
    const routes = appRouter.getRoutes().map((route) => route.name);
    for (const tool of tools) {
      expect(routes).toContain(tool.route);
      for (const sub of tool.subRoutes ?? []) expect(routes).toContain(sub);
      expect(groups.map((group) => group.id)).toContain(tool.group);
      for (const key of [tool.title, tool.card.title, tool.card.desc]) {
        expect([key, i18n.global.te(key, 'en-US')]).toEqual([key, true]);
      }
    }
    const menus = groups.flatMap((group) => (group.menu ? [group.title] : []));
    expect(menus.filter((key) => !i18n.global.te(key, 'en-US'))).toEqual([]);
  });

  it('子页面归到所属工具', () => {
    expect(toolForRoute('types-showinfo')?.route).toBe('market');
    expect(toolForRoute('market-group')?.route).toBe('market');
    expect(toolForRoute('home')).toBeUndefined();
  });
});

describe('NavBar', () => {
  it('列出全部工具的链接', async () => {
    const { wrapper } = await render('/');
    const hrefs = wrapper.findAll('a').map((link) => link.attributes('href'));
    expect(hrefs).toHaveLength(tools.length + 1 + externalLinks.length);
  });

  it('外链在新标签页打开并带 noopener', async () => {
    const { wrapper } = await render('/');
    for (const link of externalLinks) {
      const a = wrapper.get(`a[href="${link.url}"]`);
      expect(a.attributes('target')).toBe('_blank');
      expect(a.attributes('rel')).toBe('noopener noreferrer');
    }
  });

  it('当前页所在分组高亮', async () => {
    const { wrapper } = await render('/reprocess');
    expect(wrapper.get('[data-group="production"]').classes()).toContain('is-active');
    expect(wrapper.get('[data-group="combat"]').classes()).not.toContain('is-active');
    expect(wrapper.get('a[href="/reprocess"]').classes()).toContain('is-active');
  });

  it('估价是顶栏上的独立一项，没有市场分组', async () => {
    const { wrapper } = await render('/appraisal');
    expect(wrapper.find('[data-group="market"]').exists()).toBe(false);
    expect(wrapper.find('[data-group="appraisal"]').exists()).toBe(false);
    expect(wrapper.get('a[href="/appraisal"]').classes()).toContain('is-active');
  });

  it('下拉一次只开一个，Esc 收起并把焦点还给分组按钮', async () => {
    const { wrapper } = await render('/');
    const production = wrapper.get('[data-group="production"]');
    const combat = wrapper.get('[data-group="combat"]');
    await production.trigger('click');
    await combat.trigger('click');
    expect(production.attributes('aria-expanded')).toBe('false');
    expect(combat.attributes('aria-expanded')).toBe('true');
    await wrapper.get('a[href="/fitting"]').trigger('keydown', { key: 'Escape' });
    expect(combat.attributes('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(combat.element);
  });

  it('焦点移出分组时收起下拉', async () => {
    const { wrapper } = await render('/');
    const production = wrapper.get('[data-group="production"]');
    await production.trigger('click');
    await production.trigger('focusout', { relatedTarget: wrapper.get('a[href="/time"]').element });
    expect(production.attributes('aria-expanded')).toBe('false');
  });

  it('点击外部和切换页面时收起', async () => {
    const { wrapper, router } = await render('/');
    const production = wrapper.get('[data-group="production"]');
    await production.trigger('click');
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await flushPromises();
    expect(production.attributes('aria-expanded')).toBe('false');
    await production.trigger('click');
    await router.push('/rdf');
    await flushPromises();
    expect(production.attributes('aria-expanded')).toBe('false');
  });

  it('菜单打开时展开当前分组，Esc 关闭整个菜单', async () => {
    const { wrapper } = await render('/reprocess');
    const toggle = wrapper.get('.nav-toggle');
    await toggle.trigger('click');
    expect(wrapper.get('[data-group="production"]').attributes('aria-expanded')).toBe('true');
    await toggle.trigger('keydown', { key: 'Escape' });
    await flushPromises();
    expect(toggle.attributes('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle.element);
  });
});
