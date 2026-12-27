// @vitest-environment jsdom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { NCheckbox } from 'naive-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import { loadSettings, patchSettings } from '@/core/settings/settings';
import OutboundDialog from '../OutboundDialog.vue';
import { needsConfirm, openOutbound, pendingOutbound } from '../outbound';
import { isTrustedHost, trustedHosts, trustHost, untrustHost } from '../trustedHosts';

let dialog: VueWrapper;
beforeEach(() => {
  pendingOutbound.value = undefined;
  dialog = mount(OutboundDialog, {
    attachTo: document.body,
    global: { plugins: [i18n], stubs: { teleport: true, transition: false } },
  });
});
afterEach(() => {
  dialog.unmount();
  [...trustedHosts.value].forEach(untrustHost);
  document.body.innerHTML = '';
});

/** 点一下页面上的普通链接，返回浏览器会不会照常打开 */
const press = (href: string, type = 'click', init: MouseEventInit = {}) => {
  const link = document.createElement('a');
  link.setAttribute('href', href);
  link.innerHTML = '<span>x</span>';
  // 页面自己的处理不影响拦截
  link.addEventListener('click', (event) => event.stopPropagation());
  document.body.append(link);
  return link.firstElementChild!.dispatchEvent(
    new MouseEvent(type, { bubbles: true, cancelable: true, ...init }),
  );
};

describe('全站外链拦截', () => {
  it('普通点击、Ctrl+点击、中键都先弹窗，右键不拦', () => {
    for (const [type, init] of [
      ['click', {}],
      ['click', { ctrlKey: true }],
      ['auxclick', { button: 1 }],
    ] as const) {
      pendingOutbound.value = undefined;
      expect(press('https://zkillboard.com/kill/1/', type, init)).toBe(false);
      expect(pendingOutbound.value).toBe('https://zkillboard.com/kill/1/');
    }
    pendingOutbound.value = undefined;
    expect(press('https://zkillboard.com/', 'auxclick', { button: 2 })).toBe(true);
    expect(pendingOutbound.value).toBeUndefined();
  });

  it('站内链接、下载和锚点不拦', () => {
    // jsdom 不支持跳转，这里只看有没有弹窗
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const href of ['/market', '#top', 'blob:x', 'mailto:a@b.c']) press(href, 'auxclick', { button: 1 });
    expect(pendingOutbound.value).toBeUndefined();
  });

  it('勾选信任后记在本机，同一域名直接打开；子域名和相似域名仍然提醒', async () => {
    press('https://example.com/a');
    await flushPromises();
    await dialog.findComponent(NCheckbox).trigger('click');
    const open = dialog.find('a[target="_blank"]');
    // 弹窗里的“打开网站”自己不会再被拦
    expect(open.element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))).toBe(true);
    expect(loadSettings().trustedHosts).toEqual(['example.com']);
    expect(needsConfirm('https://example.com/b')).toBeUndefined();
    for (const other of [
      'https://www.example.com/',
      'https://example.com.evil.net/',
      'https://notexample.com/',
      'https://example.com:8443/',
      'https://example.com@evil.net/',
    ])
      expect(needsConfirm(other)).toBeTruthy();
    untrustHost('example.com');
    expect(needsConfirm('https://example.com/b')).toBeTruthy();
  });

  it('不勾选只打开这一次；上次的勾选不带到下一个网址', async () => {
    press('https://first.example/');
    await flushPromises();
    await dialog.findComponent(NCheckbox).trigger('click');
    pendingOutbound.value = undefined;
    press('https://other.example/');
    await flushPromises();
    expect(dialog.findComponent(NCheckbox).props('checked')).toBe(false);
    await dialog.find('a[target="_blank"]').trigger('click');
    expect(trustedHosts.value).toEqual([]);
  });

  it('国际化域名按 punycode 显示和保存', async () => {
    press('https://еxample.com/'); // 第一个字母是西里尔字母
    await flushPromises();
    expect(dialog.find('[data-test="outbound-url"] strong').text()).toBe('xn--xample-2of.com');
  });

  it('脚本打开的外链同样先问，信任后直接打开', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    openOutbound('https://zkillboard.com/kill/1/');
    expect(open).not.toHaveBeenCalled();
    expect(pendingOutbound.value).toBe('https://zkillboard.com/kill/1/');
    trustHost('zkillboard.com');
    openOutbound('https://zkillboard.com/kill/1/');
    expect(open).toHaveBeenCalledTimes(1);
  });
});

it('存储里写坏的域名会被丢掉，重复的只留一个', () => {
  patchSettings({ trustedHosts: ['a.com', 'a.com', 'https://b.com', '*.c.com/x', '', 3 as never] });
  expect(loadSettings().trustedHosts).toEqual(['a.com']);
  expect(isTrustedHost('b.com')).toBe(false);
  patchSettings({ trustedHosts: [] });
});
