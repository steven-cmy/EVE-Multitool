// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { NConfigProvider } from 'naive-ui';
import { createPinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { h, type Component } from 'vue';
import { createI18n } from 'vue-i18n';
import core from '@/core/i18n/zh-CN.json';
import { serializeEveText } from '@/shared/eve-text/format';
import type { EveLink } from '@/shared/eve-text/links';
import { readMarkup } from '@/shared/eve-text/view';
import own from '../../i18n/zh-CN.json';
import { listLinks } from '../../domain/savedLinks';
import LinkBuilder from '../LinkBuilder.vue';
import SavedLinks from '../SavedLinks.vue';

const kills = vi.hoisted(() => vi.fn());
vi.mock('@/core/capabilities/kills', () => ({ zkillClient: { getKillmails: kills } }));
vi.mock('@/core/esi/names', async (original) => ({
  ...(await original<typeof import('@/core/esi/names')>()),
  fetchEntityNames: async () => [{ id: 9, name: '某人', category: 'character' }],
}));
vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  getType: async () => ({ name: { en: 'Rifter', zh: '裂谷级' } }),
}));

const HASH = 'ab'.repeat(20);
/** 自己造的，形状和游戏里的一样 */
const GAME = [
  [`overviewPreset:${HASH}//1`, '示例总览'],
  ['bookmarkFolder:1234', '示例坐标'],
  [`sharedSetting:${HASH}//1//3`, '示例广播'],
  ['helpPointer:neocom.quitGame', '示例指引'],
  ['skillPlan:00000000-0000-4000-8000-000000000000:9', '示例技能'],
  ['joinChannel:player_123//None//None', '示例频道'],
  ['futureKind:Aa//1', '新类型'],
] as const;

const open = (component: Component, props: object) =>
  mount(
    { render: () => h(NConfigProvider, null, () => h(component, props)) },
    {
      attachTo: document.body,
      global: {
        plugins: [
          createPinia(),
          createI18n({
            legacy: false,
            locale: 'zh-CN',
            messages: { 'zh-CN': { ...core, ...own } },
          }),
        ],
      },
    },
  );
const button = (page: ReturnType<typeof open>, text: string) =>
  page.findAll('button').find((el) => el.text().startsWith(text))!;

beforeEach(() => {
  localStorage.clear();
  kills.mockReset();
  document.body.innerHTML = '';
});

describe('我的链接', () => {
  it('认出每一种，存下来，重新插入后地址不变；能生成的默认不勾', async () => {
    const page = open(SavedLinks, { selected: '' });
    const source = [...GAME, ['showinfo:34', '三钛合金'], ['https://example.com', '网站']]
      .map(([href, text]) => `<a href="${href}"> ${text}</a>`)
      .join('  ');
    await page.find('textarea').setValue(`<font size="15" color="#bfffffff">${source}</font>`);
    await button(page, '找出链接').trigger('click');
    await button(page, '保存所选（7）').trigger('click');
    expect(listLinks().map(({ href, text }) => [href, text])).toEqual(GAME);

    const list = page.findComponent(SavedLinks);
    for (const el of page.findAll('.insert')) await el.trigger('click');
    const sent = list.emitted('insert')!.map(([link]) => link as EveLink);
    const written = serializeEveText({
      lines: [{ runs: sent }],
      base: { size: 15, color: '#bfffffff' },
    });
    for (const [href] of GAME) expect(written).toContain(`<a href="${href}">`);
    expect(serializeEveText(readMarkup(written).text)).toBe(written);
  });

  it('同一个地址不重复存；改名不改插入的字', async () => {
    localStorage.setItem(
      'text-editor.links',
      JSON.stringify([{ href: 'joinChannel:-1', text: '频道', name: '频道' }, { bad: 1 }]),
    );
    const page = open(SavedLinks, { selected: '' });
    await button(page, '改名').trigger('click');
    await page.find('.list input').setValue('招新频道');
    await button(page, '保存').trigger('click');
    await page.find('textarea').setValue('<a href="joinChannel:-1">别的名字</a>');
    await button(page, '找出链接').trigger('click');
    expect(page.text()).toContain('已保存');
    expect(button(page, '保存所选').attributes('disabled')).toBeDefined();
    expect(listLinks()).toEqual([{ href: 'joinChannel:-1', text: '频道', name: '招新频道' }]);
  });
});

describe('生成链接', () => {
  it('编号形状不对时提示，不能插入；对的用选中的字', async () => {
    const page = open(LinkBuilder, { kind: 'joinChannel', selected: '来聊天' });
    const input = page.find('input[aria-label="频道编号或链接"]');
    await input.setValue('player_12z');
    expect(page.text()).toContain('格式不对');
    expect(button(page, '插入').attributes('disabled')).toBeDefined();
    await input.setValue('joinChannel:player_123//None//None');
    await page.find('form').trigger('submit');
    expect(page.findComponent(LinkBuilder).emitted('insert')).toEqual([
      [{ href: 'joinChannel:player_123', text: '来聊天' }],
    ]);
  });

  it('击毁报告从 zKillboard 取 hash，名字写成受害者和舰船', async () => {
    kills.mockResolvedValue([
      { killmailID: 77, hash: HASH, victim: { characterID: 9, shipTypeID: 587 } },
    ]);
    const page = open(LinkBuilder, { kind: 'killReport', selected: '' });
    await page.find('input[aria-label^="zKillboard"]').setValue('https://zkillboard.com/kill/77/');
    await button(page, '查找').trigger('click');
    await flushPromises();
    await page.find('form').trigger('submit');
    const link = page.findComponent(LinkBuilder).emitted('insert')![0]![0] as EveLink;
    expect(link.href).toBe(`killReport:77:${HASH}`);
    expect(link.text).toMatch(/^某人 \((裂谷级|Rifter)\)$/);
  });

  it('没有这封击毁报告时说明', async () => {
    kills.mockResolvedValue([]);
    const page = open(LinkBuilder, { kind: 'killReport', selected: '' });
    await page.find('input[aria-label^="zKillboard"]').setValue('77');
    await button(page, '查找').trigger('click');
    await flushPromises();
    expect(page.text()).toContain('没有找到这封击毁报告');
  });
});
