import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import type { Component } from 'vue';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import en from '../../i18n/en-US.json';

/** 带路由和英文文案挂载，等数据读完 */
export async function mountAt(component: Component, path: string, props: object = {}) {
  const stub = { template: '<div />' };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/agents', name: 'agents', component: stub },
      { path: '/agents/epic/:arc(\\d+)?', name: 'agents-epic', component: stub },
      { path: '/type/:typeid', name: 'types-showinfo', component: stub },
      { path: '/map/:inside(\\d+)?', name: 'map', component: stub },
      { path: '/intel/corporation/:id', name: 'intel-corporation', component: stub },
    ],
  });
  await router.push(path);
  const i18n = createI18n({
    legacy: false,
    locale: 'en-US',
    missingWarn: false,
    fallbackWarn: false,
    messages: { 'en-US': en },
  });
  const wrapper = mount(component, {
    props,
    global: { plugins: [createPinia(), router, i18n] },
  });
  await flushPromises();
  return { wrapper, router };
}
