// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { beforeEach, expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import en from '../../i18n/en-US.json';
import IdentifyView from '../IdentifyView.vue';

vi.mock('../../domain/load', () => ({
  loadWormholeData: async () => ({
    systems: [],
    terms: {},
    types: [
      { code: 'A1', target: 1, jump: 62e6, origins: [] },
      { code: 'A2', target: 2, jump: 375e6, origins: [] },
      { code: 'A3', target: 3, jump: 375e6, origins: [] },
      { code: 'A9', target: 9, jump: 2e9, origins: [] },
    ],
  }),
}));
vi.mock('../../domain/loadViews', () => ({
  VIEW_SIZE: 4,
  loadPictures: async () => new Map(),
  loadSkies: async () => ({
    classes: { 1: 'w1', 2: 'w2', 3: 'w3' },
    regions: [
      [1, { en: 'Deklein' }, 'c06', ['null']],
      [2, { en: 'Branch' }, 'c07', ['null']],
      [3, { en: 'Oasa' }, 'c17', ['null']],
    ],
  }),
}));

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});

const open = async (path: string) => {
  const stub = { template: '<div />' };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/wormhole', name: 'wormhole', component: stub },
      { path: '/wormhole/types', name: 'wormhole-types', component: stub },
      { path: '/wormhole/identify', name: 'wormhole-identify', component: stub },
    ],
  });
  await router.push(path);
  const i18n = createI18n({ legacy: false, locale: 'en-US', messages: { 'en-US': en } });
  const wrapper = mount(IdentifyView, { global: { plugins: [createPinia(), router, i18n] } });
  await flushPromises();
  const cards = () => wrapper.findAll('.identify-card').map((card) => card.get('strong').text());
  const press = async (selector: string, text: string) => {
    await wrapper
      .findAll(selector)
      .find((button) => button.text().startsWith(text))!
      .trigger('click');
    await flushPromises();
  };
  return { wrapper, router, cards, press };
};

it('选舰船尺寸只留有这种虫洞通往的地方，并切到光晕的说明', async () => {
  const { wrapper, router, cards, press } = await open('/wormhole/identify');
  expect(cards()).toEqual(['C1', 'C2', 'C3']);
  expect(wrapper.get('[data-test=zone]').text()).toContain('sky on the other side');
  await press('.identify-sizes button', 'Large');
  expect(cards()).toEqual(['C2', 'C3']);
  expect(router.currentRoute.value.query).toEqual({ size: 'large' });
  expect(wrapper.get('[data-test=zone]').text()).toContain('largest ship');
  await press('.zone-label', 'Core');
  expect(wrapper.get('[data-test=zone]').text()).toContain('sky on the other side');
  await press('.identify-sizes button', 'Small');
  expect(cards()).toEqual([]);
  expect(wrapper.text()).toContain('No wormholes of this size lead here.');
});

it('选中的星域列出容易混淆的，点了就换过去', async () => {
  const { wrapper, press } = await open('/wormhole/identify?to=null&sky=c06');
  expect(wrapper.get('[data-test=selected]').text()).toBe('Deklein');
  await press('.identify-link', 'Branch');
  expect(wrapper.get('[data-test=selected]').text()).toBe('Branch');
});
