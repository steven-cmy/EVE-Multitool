// @vitest-environment jsdom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref, type Ref } from 'vue';
import { createRouter, createWebHistory, RouterView, type Router } from 'vue-router';

/** 当前打开的列表页的状态 */
let list: { tab: Ref<string | undefined>; open: Ref<Set<number>>; saved: () => unknown };
let router: Router;
let wrapper: VueWrapper;

const popped = () =>
  new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }));
const back = async () => {
  const done = popped();
  window.history.back();
  await done;
  await flushPromises();
};

/** 每个测试都是一次新打开的网页 */
const start = async (path: string) => {
  vi.resetModules();
  const { installPageMemory, keepOnBack } = await import('../pageMemory');
  const List = defineComponent(() => {
    const tab = ref<string | undefined>('first');
    const open = ref(new Set<number>());
    const saved = keepOnBack('list.tab', tab);
    keepOnBack('list.open', open);
    list = { tab, open, saved };
    return () => h('p', tab.value);
  });
  router = createRouter({
    history: createWebHistory(),
    routes: [
      { path: '/list', component: List },
      { path: '/other', component: { template: '<i />' } },
      { path: '/old', redirect: '/other' },
    ],
  });
  installPageMemory(router);
  await router.push(path);
  wrapper = mount(RouterView, { global: { plugins: [router] } });
  await flushPromises();
};

beforeEach(() => {
  sessionStorage.clear();
  window.scrollTo = vi.fn() as never;
});
afterEach(() => wrapper.unmount());

describe('后退时恢复页面状态', () => {
  it('点链接离开再后退，状态还在；Set 和 undefined 也一样', async () => {
    await start('/list');
    list.tab.value = undefined;
    list.open.value = new Set([3, 5]);
    await router.push('/other');
    await back();
    expect(router.currentRoute.value.path).toBe('/list');
    expect(list.tab.value).toBeUndefined();
    expect(list.open.value).toEqual(new Set([3, 5]));
  });

  it('点链接新打开同一个页面时从默认状态开始', async () => {
    await start('/list');
    list.tab.value = 'second';
    await router.push('/other');
    await router.push('/list');
    expect(list.tab.value).toBe('first');
    expect(list.saved()).toBeUndefined();
  });

  it('经过跳转的链接也能退回来', async () => {
    await start('/list');
    list.tab.value = 'second';
    await router.push('/old');
    expect(router.currentRoute.value.path).toBe('/other');
    await back();
    expect(list.tab.value).toBe('second');
  });

  it('同一个页面只换了地址，后退时状态也换回来', async () => {
    await start('/list?id=1');
    list.tab.value = 'second';
    await router.push('/list?id=2');
    list.tab.value = 'third';
    await back();
    expect(router.currentRoute.value.fullPath).toBe('/list?id=1');
    expect(list.tab.value).toBe('second');
  });

  it('只改写当前地址时不动状态', async () => {
    await start('/list');
    list.tab.value = 'second';
    await router.replace('/list?sort=name');
    expect(list.tab.value).toBe('second');
    await router.push('/other');
    await back();
    expect(router.currentRoute.value.fullPath).toBe('/list?sort=name');
    expect(list.tab.value).toBe('second');
  });
});
