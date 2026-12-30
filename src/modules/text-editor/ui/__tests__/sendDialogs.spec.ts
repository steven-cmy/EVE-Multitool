// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { NConfigProvider } from 'naive-ui';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, reactive } from 'vue';
import { createI18n } from 'vue-i18n';
import { db } from '@/core/db/db';
import core from '@/core/i18n/zh-CN.json';
import { resetEsiLimits } from '@/core/esi/rateLimit';
import {
  SCOPE_FLEET,
  SCOPE_FLEET_WRITE,
  SCOPE_MAIL_SEND,
  SCOPE_OPEN_WINDOW,
} from '@/core/esi/scopes';
import { authPrompt, closeAuth } from '@/core/sso/authPrompt';
import { DEFAULT_FONT, type EveText } from '@/shared/eve-text/format';
import { markupFor } from '@/shared/eve-text/uses';
import own from '../../i18n/zh-CN.json';
import FleetMotdDialog from '../FleetMotdDialog.vue';
import MailDialog from '../MailDialog.vue';

const ALL = [SCOPE_FLEET, SCOPE_FLEET_WRITE, SCOPE_MAIL_SEND, SCOPE_OPEN_WINDOW];
const me = reactive({ id: 7, name: '我', scopes: [...ALL], needsLogin: false });
vi.mock('@/core/sso/TokenStore', () => ({
  useTokenStore: () => ({
    characters: [me],
    activeCharacter: me,
    hasScope: (_id: number, scope: string) => me.scopes.includes(scope),
    getValidAccessToken: async () => 'tok',
    forceRefresh: async () => undefined,
  }),
}));

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers });

let fetchMock: ReturnType<typeof vi.fn>;
/** 发出的写请求 */
const writes = () =>
  fetchMock.mock.calls
    .map(([url, init]) => ({
      path: new URL(String(url)).pathname,
      method: (init as RequestInit)?.method ?? 'GET',
      body: (init as RequestInit)?.body as string,
    }))
    .filter(({ method }) => method !== 'GET');

const text: EveText = {
  lines: [{ runs: [{ text: '晚上集合', bold: true }] }],
  base: DEFAULT_FONT,
};
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((el) => el.textContent?.trim() === label)!;
const click = async (label: string) => {
  button(label).click();
  await flushPromises();
};
const page = () => document.body.textContent ?? '';

const open = async (component: typeof MailDialog | typeof FleetMotdDialog, props: object) => {
  const i18n = createI18n({
    legacy: false,
    locale: 'zh-CN',
    messages: { 'zh-CN': { ...core, ...own } },
  });
  const onDone = vi.fn();
  mount(
    {
      render: () =>
        h(NConfigProvider, null, () => h(component as never, { show: true, onDone, ...props })),
    },
    { attachTo: document.body, global: { plugins: [i18n, createPinia()] } },
  );
  await flushPromises();
  return onDone;
};

enableAutoUnmount(afterEach);
beforeEach(async () => {
  setActivePinia(createPinia());
  document.body.innerHTML = '';
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  resetEsiLimits();
  closeAuth();
  me.scopes = [...ALL];
  await db.ESIChar.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe('发送邮件', () => {
  const markup = markupFor(text, 'mail');
  const form = { recipients: [{ kind: 'character', id: 11, name: '某人' }], subject: '集合' };
  const start = (extra = {}) => open(MailDialog, { text, markup, form, ...extra });

  it('预览前后都不发请求；确认后只发一次，内容和预览一致', async () => {
    const done = await start();
    await click('预览');
    expect(page()).toContain('某人');
    expect(page()).toContain('晚上集合');
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValue(json(1, 201));
    await click('直接发送');
    expect(writes()).toHaveLength(1);
    expect(writes()[0]!.path).toBe('/latest/characters/7/mail/');
    expect(JSON.parse(writes()[0]!.body)).toMatchObject({ subject: '集合', body: markup });
    expect(done).toHaveBeenCalledWith('邮件已发送。');
  });

  it('断网和 5xx 说明可能已经发出，不重发，要重新预览才能再发', async () => {
    for (const reply of [
      () => Promise.reject(new TypeError('Failed to fetch')),
      () => Promise.resolve(json({}, 502)),
    ]) {
      document.body.innerHTML = '';
      fetchMock.mockReset().mockImplementation(reply);
      await start();
      await click('预览');
      await click('直接发送');
      expect(writes()).toHaveLength(1);
      expect(page()).toContain('邮件可能已经发出');
      expect(button('直接发送')).toBeUndefined();
    }
  });

  it('被限流和被拒绝各有说明', async () => {
    fetchMock.mockResolvedValue(json({ error: 'ContactCostNotApproved 100' }, 520));
    await start();
    await click('预览');
    await click('直接发送');
    expect(page()).toContain('没有写入。原因：ContactCostNotApproved 100');
    fetchMock.mockResolvedValue(json({}, 429, { 'retry-after': '30' }));
    await click('预览');
    await click('直接发送');
    expect(page()).toContain('请 30 秒后再试');
    expect(writes()).toHaveLength(2);
  });

  it('缺权限时先请求授权，不发请求；两条路要的权限不同', async () => {
    me.scopes = [];
    await start();
    await click('预览');
    await click('在游戏里打开');
    expect(authPrompt.value?.scopes).toEqual([SCOPE_OPEN_WINDOW]);
    await click('直接发送');
    expect(authPrompt.value).toMatchObject({
      scopes: [SCOPE_MAIL_SEND],
      resume: { payload: { subject: '集合' } },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('正文超限、没有标题、两个军团都不能预览', async () => {
    const corporation = (id: number) => ({ kind: 'corporation', id, name: String(id) });
    for (const extra of [
      { markup: 'x'.repeat(10001) },
      { form: { ...form, subject: '' } },
      { form: { ...form, recipients: [corporation(1), corporation(2)] } },
    ]) {
      document.body.innerHTML = '';
      await start(extra);
      expect(button('预览').disabled).toBe(true);
    }
    document.body.innerHTML = '';
    await start({ markup: 'x'.repeat(10000) });
    expect(button('预览').disabled).toBe(false);
  });
});

describe('写入舰队 MOTD', () => {
  const markup = markupFor(text, 'fleetMotd');
  const start = async () => {
    const done = await open(FleetMotdDialog, { text, markup, motdDefault: 'white' });
    // 读舰队要经过本机缓存，不是一轮就完
    await vi.waitFor(() => expect(page()).not.toContain('正在读取舰队'));
    return done;
  };
  const fleet = (boss: number) => json({ fleet_id: 5, fleet_boss_id: boss });

  it('先显示现在的内容，按了才写，只写一次', async () => {
    fetchMock.mockResolvedValueOnce(fleet(7)).mockResolvedValueOnce(json({ motd: '旧通知' }));
    const done = await start();
    expect(page()).toContain('旧通知');
    expect(page()).toContain('晚上集合');
    expect(writes()).toHaveLength(0);
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await click('替换 MOTD');
    expect(writes()).toEqual([
      { path: '/latest/fleets/5/', method: 'PUT', body: JSON.stringify({ motd: markup }) },
    ]);
    expect(done).toHaveBeenCalledWith('舰队 MOTD 已替换。');
  });

  it('不在舰队里、不是舰队老板、缺权限都不能写', async () => {
    fetchMock.mockResolvedValue(json({}, 404));
    await start();
    expect(page()).toContain('现在不在舰队里');
    expect(button('替换 MOTD').disabled).toBe(true);

    document.body.innerHTML = '';
    fetchMock.mockResolvedValue(fleet(8));
    await start();
    expect(page()).toContain('不是舰队老板');
    expect(button('替换 MOTD').disabled).toBe(true);

    document.body.innerHTML = '';
    fetchMock.mockReset();
    me.scopes = [SCOPE_FLEET];
    await start();
    expect(page()).toContain('需要授权');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('写入没有确认时要重新读过才能再写', async () => {
    fetchMock.mockResolvedValueOnce(fleet(7)).mockResolvedValueOnce(json({ motd: '' }));
    await start();
    fetchMock.mockResolvedValue(json({}, 503));
    await click('替换 MOTD');
    expect(writes()).toHaveLength(1);
    expect(page()).toContain('MOTD 可能已经替换');
    expect(button('替换 MOTD').disabled).toBe(true);
  });
});
