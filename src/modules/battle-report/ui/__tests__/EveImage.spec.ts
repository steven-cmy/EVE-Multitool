// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import EveImage from '../EveImage.vue';

describe('EveImage 链接', () => {
  it('给了 href 就包成新标签页打开的链接，没给就不带链接', () => {
    const linked = mount(EveImage, {
      props: { category: 'types', id: 587, href: 'https://zkillboard.com/kill/1/' },
    });
    const a = linked.find('a');
    expect(a.attributes('href')).toBe('https://zkillboard.com/kill/1/');
    expect(a.attributes('target')).toBe('_blank');
    expect(a.attributes('rel')).toContain('noopener');
    expect(
      mount(EveImage, { props: { category: 'types', id: 587 } })
        .find('a')
        .exists(),
    ).toBe(false);
  });
});
