import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import type { Component } from 'vue';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter, RouterView } from 'vue-router';
import core from '@/core/i18n/en-US.json';
import en from '../../i18n/en-US.json';

/** 带路由和英文文案打开一个网址，等数据读完 */
export async function mountAt(component: Component, path: string) {
  const stub = { template: '<div />' };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/dungeons', name: 'dungeons', component },
      { path: '/dungeons/missions', name: 'dungeons-missions', component },
      { path: '/dungeons/:id(\\d+)', name: 'dungeon', component },
      { path: '/type/:typeid', name: 'types-showinfo', component: stub },
      { path: '/about', name: 'about', component: stub },
    ],
  });
  await router.push(path);
  const i18n = createI18n({
    legacy: false,
    locale: 'en-US',
    missingWarn: false,
    fallbackWarn: false,
    messages: { 'en-US': { ...core, ...en } },
  });
  const wrapper = mount(RouterView, { global: { plugins: [createPinia(), router, i18n] } });
  await flushPromises();
  return { wrapper, router };
}
