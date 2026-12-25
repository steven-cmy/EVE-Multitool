// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '@/core/i18n';
import LinkedText from '../LinkedText.vue';
import OutboundDialog from '../OutboundDialog.vue';
import { askOutbound, outboundHref, pendingOutbound, splitLinks } from '../outbound';

beforeEach(() => (pendingOutbound.value = undefined));

describe('外部链接', () => {
  it('只放行 http 和 https', () => {
    expect(outboundHref('https://example.com/a')).toBe('https://example.com/a');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'showinfo:2//1', 'https://', ''])
      expect(outboundHref(bad)).toBeUndefined();
  });

  it('从纯文字里认出网址，标点留给正文', () => {
    expect(splitLinks('见 https://example.com/a（官网）。')).toEqual([
      { text: '见 ' },
      { text: 'https://example.com/a', href: 'https://example.com/a' },
      { text: '（官网）。' },
    ]);
    expect(splitLinks('(discord.gg/abc), www.example.com.').filter((part) => part.href)).toEqual([
      { text: 'discord.gg/abc', href: 'https://discord.gg/abc' },
      { text: 'www.example.com', href: 'https://www.example.com/' },
    ]);
    expect(splitLinks('no links, me@www.example.com')).toHaveLength(1);
  });

  it('弹窗里写出真实网址并加粗真正的域名', async () => {
    const text = mount(LinkedText, { props: { text: 'https://eveonline.com@evil.example/x' } });
    expect(text.find('a').attributes('href')).toBe('https://eveonline.com@evil.example/x');
    askOutbound('https://eveonline.com@evil.example/x');
    expect(pendingOutbound.value).toBe('https://eveonline.com@evil.example/x');
    const dialog = mount(OutboundDialog, {
      global: { plugins: [i18n], stubs: { teleport: true, transition: false } },
    });
    const url = dialog.find('[data-test="outbound-url"]');
    expect(url.text()).toBe('https://eveonline.com@evil.example/x');
    expect(url.find('strong').text()).toBe('evil.example');
    const open = dialog.find('a[target="_blank"]');
    expect(open.attributes('rel')).toContain('noopener noreferrer');
    askOutbound('javascript:alert(1)');
    expect(pendingOutbound.value).toBeUndefined();
  });
});
