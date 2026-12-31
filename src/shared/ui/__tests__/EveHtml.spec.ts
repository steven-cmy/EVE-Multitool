// @vitest-environment jsdom
import { mount, RouterLinkStub } from '@vue/test-utils';
import { expect, it } from 'vitest';
import EveHtml from '../EveHtml.vue';

const links = (text: string) =>
  mount(EveHtml, { props: { text }, global: { stubs: { RouterLink: RouterLinkStub } } })
    .findAllComponents(RouterLinkStub)
    .map((link) => [link.text(), link.props('to')]);

it('游戏内链接：物品和军团有页面，势力和星系只写文字，evebrowser 不做成链接', () => {
  expect(
    links(
      '<a href=showinfo:587>Rifter</a> <a href=showinfo:587//1000>mine</a> ' +
        '<a href=showinfo:2//1000127>Guristas</a> <a href=showinfo:30//500010>faction</a> ' +
        '<a href=showinfo:5//30000142>Jita</a> <a href=evebrowser:http://example.com>web</a>',
    ),
  ).toEqual([
    ['Rifter', { name: 'types-showinfo', params: { typeid: 587 } }],
    ['mine', { name: 'types-showinfo', params: { typeid: 587 } }],
    ['Guristas', { name: 'intel-corporation', params: { id: 1000127 } }],
  ]);
});
