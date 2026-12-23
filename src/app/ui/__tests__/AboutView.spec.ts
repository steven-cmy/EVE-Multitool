// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AboutView from '@/app/ui/AboutView.vue';
import i18n from '@/core/i18n';
import { tools } from '@/app/registry';

vi.stubGlobal('__APP_VERSION__', '0.0.0-test');

const respond = (files: Record<string, unknown>) =>
  vi.fn(async (url: string) => {
    const hit = Object.entries(files).find(([path]) => url.endsWith(path));
    return hit
      ? ({ ok: true, json: async () => hit[1] } as Response)
      : ({ ok: false, json: async () => ({}) } as Response);
  });

const render = async () => {
  const wrapper = mount(AboutView, { global: { plugins: [i18n] } });
  await flushPromises();
  return wrapper;
};

afterEach(() => vi.unstubAllGlobals());

describe('关于页的数据版本', () => {
  it('两个文件都读到时显示配装数据版本和 SDE 索引版本', async () => {
    vi.stubGlobal('__APP_VERSION__', '0.0.0-test');
    vi.stubGlobal(
      'fetch',
      respond({
        'esf/version.json': { sde: '14.3798390.0', builtAt: 'x' },
        'sde/lists.json': { release: '20261211T110725Z', generatedAt: '2026-12-11T12:00:00Z' },
      }),
    );
    const wrapper = await render();
    expect(wrapper.get('[data-test="about-fitting-version"]').text()).toContain('14.3798390.0');
    const sde = wrapper.get('[data-test="about-sde-version"]').text();
    expect(sde).toContain('20261211T110725Z');
    expect(sde).toContain('2026-12-11T12:00:00Z');
  });

  it('只读到一个文件时只显示那一行', async () => {
    vi.stubGlobal('__APP_VERSION__', '0.0.0-test');
    vi.stubGlobal('fetch', respond({ 'sde/lists.json': { release: '20261211T110725Z' } }));
    const wrapper = await render();
    expect(wrapper.find('[data-test="about-fitting-version"]').exists()).toBe(false);
    expect(wrapper.get('[data-test="about-sde-version"]').text()).toContain('20261211T110725Z');
  });

  it('文件缺失或断网时页面照常显示，没有版本区块', async () => {
    vi.stubGlobal('__APP_VERSION__', '0.0.0-test');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const wrapper = await render();
    expect(wrapper.find('[data-test="about-versions"]').exists()).toBe(false);
    expect(wrapper.text()).toContain('v0.0.0-test');
  });
});

describe('关于页的内容', () => {
  const renderVersion = async (version: string) => {
    vi.stubGlobal('__APP_VERSION__', version);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    return render();
  };

  it('保留 CCP 开发者许可协议要求的声明原文', async () => {
    const wrapper = await renderVersion('1.0.0');
    expect(wrapper.get('[data-test="about-ccp-notice"]').text()).toBe(
      '© 2014 CCP hf. All rights reserved. "EVE", "EVE Online", "CCP", and all related logos and images are trademarks or registered trademarks of CCP hf.',
    );
  });

  it('工具数量取自注册表', async () => {
    const wrapper = await renderVersion('1.0.0');
    expect(wrapper.text()).toContain(`${tools.length} tools`);
  });

  it('只有带 +dev 后缀的版本标为开发版', async () => {
    expect((await renderVersion('1.0.0')).find('.chip-warn').exists()).toBe(false);
    expect((await renderVersion('1.0.0+dev.abc1234')).find('.chip-warn').exists()).toBe(true);
  });
});
