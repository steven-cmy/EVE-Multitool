// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import naive from 'naive-ui';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { probeBackend } from '@/core/backend';
import { resetLpCache } from '@/core/backend/loyalty';
import type { SdeType } from '@/core/sde';
import manifest from '@/modules/items/manifest';
import en from '@/modules/items/i18n/en-US.json';
import LpOffersTab from '../LpOffersTab.vue';

vi.mock('@/core/esi/entityNames', () => ({
  resolveEntityNames: async (ids: number[]) => new Map(ids.map((id) => [id, `Corp ${id}`])),
}));
vi.mock('@/shared/type/useTypeNames', () => ({
  useTypeNames: () => ({ nameOf: (id: number) => `Item ${id}` }),
}));

const def = manifest.typeTabs!.find((tab) => tab.key === 'lpOffers')!;
const type = { typeID: 27339 } as SdeType;
const reply = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 503, json: async () => body });

const goOnline = async () => {
  vi.stubEnv('VITE_BACKEND_BASE', 'https://api.example');
  const meta = { name: 'eve-multitool', api: 'v1', modules: [{ id: 'market', enabled: true }] };
  const probing = probeBackend(async () => reply(meta));
  return { probing };
};

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetLpCache();
  await probeBackend();
});

describe('LP 兑换标签的显示条件', () => {
  it('没有后端时不显示，也不发请求', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await def.supported({ type })).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('等后端探测结束；清单命中才显示，整个会话只取一次', async () => {
    const fetchMock = vi.fn(async () => reply({ pulledAt: 1, typeIds: [27339] }));
    vi.stubGlobal('fetch', fetchMock);
    const { probing } = await goOnline();
    const first = def.supported({ type });
    await probing;
    expect(await first).toBe(true);
    expect(await def.supported({ type: { typeID: 34 } as SdeType })).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('清单读不到时不显示并记错误，下次再试', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchMock = vi.fn(async () => reply({}, false));
    vi.stubGlobal('fetch', fetchMock);
    await (await goOnline()).probing;
    expect(await def.supported({ type })).toBe(false);
    expect(log).toHaveBeenCalled();
    fetchMock.mockResolvedValue(reply({ pulledAt: 1, typeIds: [27339] }));
    expect(await def.supported({ type })).toBe(true);
  });
});

describe('LpOffersTab', () => {
  const render = async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/type/:typeid', name: 'types-showinfo', component: { render: () => null } },
        { path: '/intel/corporation/:id', name: 'intel-corporation', component: { template: '<div />' } },
      ],
    });
    const i18n = createI18n({ legacy: false, locale: 'en-US', messages: { 'en-US': en } });
    const wrapper = mount(LpOffersTab, { props: { type }, global: { plugins: [naive, i18n, createPinia(), router] } });
    await flushPromises();
    return wrapper;
  };

  it('合并军团，全部列出不收起，没有 AK 时不显示 AK 列', async () => {
    const offers = [1, 2, 3, 4, 5].map((corporationId) => ({
      offerId: 1,
      corporationId,
      quantity: 5000,
      lpCost: 5500,
      iskCost: 5_500_000,
      akCost: 0,
      requiredItems: [{ typeId: 2506, quantity: 5000 }],
    }));
    vi.stubGlobal('fetch', vi.fn(async () => reply({ pulledAt: 1_800_000_000_000, offers })));
    const wrapper = await render();
    expect(wrapper.findAll('tbody tr')).toHaveLength(1);
    expect(wrapper.text()).toContain('Corp 3');
    expect(wrapper.text()).toContain('Corp 5');
    expect(wrapper.text()).not.toContain('+2');
    expect(wrapper.text()).toContain('Item 2506');
    expect(wrapper.findAll('th').map((th) => th.text())).not.toContain('AK');
  });

  it('请求失败时给出错误和重试', async () => {
    const fetchMock = vi.fn(async () => reply({}, false));
    vi.stubGlobal('fetch', fetchMock);
    const wrapper = await render();
    expect(wrapper.text()).toContain('HTTP 503');
    fetchMock.mockResolvedValue(reply({ pulledAt: 1, offers: [] }));
    await wrapper.find('button').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain(en.types.lp.empty);
  });
});
