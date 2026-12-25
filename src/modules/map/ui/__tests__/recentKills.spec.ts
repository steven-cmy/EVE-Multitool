// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import RecentKills from '../RecentKills.vue';

vi.mock('@/core/esi/entityNames', () => ({
  getCachedEntityName: () => 'Some Pilot',
  resolveEntityNames: vi.fn(async () => new Map()),
}));
vi.mock('@/core/sde/queries', () => ({ getType: async () => ({ name: { en: 'Rifter' } }) }));
vi.mock('@/core/capabilities/kills', () => ({
  killSource: { getWindow: async () => [{ time: new Date().toISOString() }] },
}));
vi.mock('@/modules/battle-report', () => ({
  EveImage: { template: '<img />' },
  ensureKillValues: async () => undefined,
  normalizeKills: (kills: unknown) => kills,
  buildKillList: () => [
    {
      killmailID: 7,
      shipTypeID: 587,
      victimCharacterID: 42,
      isk: 1,
      time: '2026-12-25T00:00:00Z',
      url: 'https://zkillboard.com/kill/7/',
    },
  ],
}));

it('舰船名去物品浏览，人名去情报，铺满整行的链接去 zKill，互不嵌套', async () => {
  const stub = { template: '<div />' };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/type/:typeid', name: 'types-showinfo', component: stub },
      { path: '/intel/:id', name: 'intel', component: stub },
      { path: '/:rest(.*)*', component: stub },
    ],
  });
  const wrapper = mount(RecentKills, {
    props: { systemId: 30000142, lang: 'en' },
    global: {
      plugins: [
        createPinia(),
        router,
        createI18n({ legacy: false, locale: 'en', missingWarn: false, messages: { en: {} } }),
      ],
    },
  });
  await flushPromises();
  expect(wrapper.findAll('li a').map((a) => [a.text(), a.attributes('href')])).toEqual([
    ['', 'https://zkillboard.com/kill/7/'],
    ['Rifter', '/type/587'],
    ['Some Pilot', '/intel/42'],
  ]);
  expect(wrapper.find('a a').exists()).toBe(false);
});
