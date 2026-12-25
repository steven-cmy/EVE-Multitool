// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, reactive } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import i18n from '@/core/i18n';
import { DEFAULT_SCOPES, SCOPE_ASSETS, SCOPE_LOCATION } from '@/core/esi/scopes';
import { askAuth, authPrompt, closeAuth, type AuthRequest } from '@/core/sso/authPrompt';
import AuthHint from '@/shared/auth/AuthHint.vue';
import AccountMenu from '../AccountMenu.vue';

type Row = { id: number; name: string; scopes: string[]; needsLogin: boolean };
const tokens = reactive({
  characters: [] as Row[],
  activeId: undefined as number | undefined,
  get activeCharacter(): Row | undefined {
    return this.characters.find((row) => row.id === this.activeId);
  },
  lastLoginError: undefined,
});
vi.mock('@/core/sso/TokenStore', () => ({
  useTokenStore: () => tokens,
  characterPortraitUrl: () => '',
}));

const page = { template: '<div />' };
const open = async (request: Omit<AuthRequest, 'reason'> & { label?: string }) => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: page },
      { path: '/other', component: page },
      { path: '/character', name: 'character', component: page },
      { path: '/sso/login', name: 'sso-login', component: page },
    ],
  });
  await router.push('/');
  const Host = defineComponent(() => () => [
    h('div', { class: 'topbar' }, h(AccountMenu)),
    h(AuthHint, { ...request, reason: 'Why it is needed' }),
  ]);
  const wrapper = mount(Host, {
    attachTo: document.body,
    global: { plugins: [i18n, router], stubs: { NPopover: true, NIcon: true } },
  });
  return { wrapper, router };
};
const scopesOf = (href: string | undefined) =>
  new URL(href!, 'http://x').searchParams.get('scope')!.split(' ').sort();

beforeEach(() => {
  closeAuth();
  document.body.innerHTML = '';
  tokens.characters = [];
  tokens.activeId = undefined;
});

describe('标题栏的授权弹层', () => {
  it('打开页面时不弹；点提示才弹，并收到焦点', async () => {
    const { wrapper } = await open({ scopes: [SCOPE_LOCATION] });
    expect(wrapper.find('.auth-pop').exists()).toBe(false);
    await wrapper.get('.auth-hint').trigger('click');
    await flushPromises();
    const pop = wrapper.get('.topbar .auth-pop');
    expect(pop.text()).toContain('Why it is needed');
    expect(pop.text()).toContain('Log in with an EVE character');
    expect(document.activeElement).toBe(pop.element);
    expect(scopesOf(pop.get('a').attributes('href'))).toEqual(
      [...DEFAULT_SCOPES, SCOPE_LOCATION].sort(),
    );
  });

  it('缺权限时写明角色，只列缺的，申请时带上已有的', async () => {
    tokens.characters = [
      { id: 1, name: 'Main', scopes: [SCOPE_LOCATION], needsLogin: false },
      { id: 2, name: 'Alt', scopes: [SCOPE_ASSETS], needsLogin: false },
    ];
    tokens.activeId = 1;
    const { wrapper } = await open({ scopes: [SCOPE_ASSETS, SCOPE_LOCATION], characterId: 2 });
    expect(wrapper.get('.auth-hint').text()).toBe('Alt: Authorization required');
    await wrapper.get('.auth-hint').trigger('click');
    const pop = wrapper.get('.auth-pop');
    expect(pop.text()).toContain('Authorize Alt');
    expect(pop.findAll('li').map((row) => row.text())).toEqual(['Read character location']);
    const href = pop.get('a').attributes('href');
    expect(scopesOf(href)).toEqual([SCOPE_ASSETS, SCOPE_LOCATION].sort());
    expect(new URL(href!, 'http://x').searchParams.get('character')).toBe('2');
  });

  it('登录失效和被 ESI 拒绝时要求重新登录；权限齐全时没有提示', async () => {
    const main = { id: 1, name: 'Main', scopes: [SCOPE_LOCATION], needsLogin: true };
    tokens.characters = [main];
    tokens.activeId = 1;
    const expired = await open({ scopes: [SCOPE_LOCATION] });
    expect(expired.wrapper.get('.auth-hint').text()).toContain('Login expired');
    expired.wrapper.unmount();

    tokens.characters = [{ ...main, needsLogin: false }];
    const fine = await open({ scopes: [SCOPE_LOCATION] });
    expect(fine.wrapper.find('.auth-hint').exists()).toBe(false);
    fine.wrapper.unmount();

    const refused = await open({ scopes: [SCOPE_LOCATION], refused: true });
    await refused.wrapper.get('.auth-hint').trigger('click');
    expect(refused.wrapper.get('.auth-pop').text()).toContain('Main needs to log in again');
  });

  it('Esc、点外面、换页面都会收起；Esc 不传给下面的弹窗', async () => {
    const { wrapper, router } = await open({ scopes: [SCOPE_LOCATION] });
    const below = vi.fn();
    document.addEventListener('keydown', below);
    const request = { scopes: [SCOPE_LOCATION], reason: 'x' };

    askAuth(request);
    await flushPromises();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(authPrompt.value).toBeUndefined();
    expect(below).not.toHaveBeenCalled();
    document.removeEventListener('keydown', below);

    askAuth(request);
    await flushPromises();
    wrapper.get('.auth-pop').element.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(authPrompt.value).toBeDefined();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(authPrompt.value).toBeUndefined();

    askAuth(request);
    await flushPromises();
    await router.push('/other');
    await flushPromises();
    expect(authPrompt.value).toBeUndefined();
  });
});
