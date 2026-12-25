// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';

const mountBadge = async (base?: string, backup?: string) => {
  vi.resetModules();
  vi.stubEnv('VITE_ICON_SERVICE_BASE', base ?? '');
  vi.stubEnv('VITE_ICON_SERVICE_FALLBACK_BASE', backup ?? '');
  const { default: TechBadge } = await import('../TechBadge.vue');
  const i18n = createI18n({
    legacy: false,
    locale: 'en',
    messages: { en: { br: { tech: { t2: 'T2', t3: 'T3', faction: 'Faction' } } } },
  });
  return mount(TechBadge, {
    props: { tech: 't2' },
    global: { plugins: [i18n] },
  });
};

afterEach(() => vi.unstubAllEnvs());

// 每个用例都重新加载组件和图标服务配置，机器忙时会超过默认的 5 秒
describe('TechBadge', { timeout: 30_000 }, () => {
  it('配了图标服务就用官方角标图；加载失败先试备用服务，都失败退回文字标签', async () => {
    const wrapper = await mountBadge('https://api.example/v1/icons', 'https://icons.example');
    expect(wrapper.find('img').attributes('src')).toBe(
      'https://api.example/v1/icons/badges/new/meta-t2.png',
    );
    await wrapper.find('img').trigger('error');
    expect(wrapper.find('img').attributes('src')).toBe(
      'https://icons.example/badges/new/meta-t2.png',
    );
    await wrapper.find('img').trigger('error');
    expect(wrapper.find('img').exists()).toBe(false);
    expect(wrapper.find('.n-tag').text()).toBe('T2');
  });

  it('没配图标服务时直接是文字标签', async () => {
    const wrapper = await mountBadge();
    expect(wrapper.find('img').exists()).toBe(false);
    expect(wrapper.find('.n-tag').text()).toBe('T2');
  });
});
