// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import SSOLogin from '@/shared/ui/SSOLogin.vue';

afterEach(() => vi.unstubAllGlobals());

describe('SSOLogin', () => {
  it.each(['small', 'large'] as const)('系统是亮色时 %s 按钮仍用黑色版', async (size) => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {} }));
    vi.stubGlobal('localStorage', { getItem: () => 'light', setItem: () => {} });
    const page = { template: '<div />' };
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: page },
        { path: '/sso/login', name: 'sso-login', component: page },
      ],
    });
    await router.push('/');
    const wrapper = mount(SSOLogin, {
      props: { size },
      global: { plugins: [router], mocks: { $t: (key: string) => key } },
    });
    expect(wrapper.get('img').attributes('src')).toContain(`eve-sso-login-black-${size}.png`);
  });
});
