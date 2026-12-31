import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../db/db';
import { loadFleetMotd, writeFleetMotd } from '../fleet';
import { isMailRefused, openMailWindow, sendMail, type Mail } from '../mail';
import { resetEsiLimits } from '../rateLimit';
import { SCOPE_FLEET, SCOPE_FLEET_WRITE, SCOPE_MAIL_SEND, SCOPE_OPEN_WINDOW } from '../scopes';

const tokens = {
  scopes: new Set<string>(),
  hasScope: (_id: number, scope: string) => tokens.scopes.has(scope),
  getValidAccessToken: async () => 'tok',
  forceRefresh: async () => undefined,
};
vi.mock('@/core/sso/TokenStore', () => ({ useTokenStore: () => tokens }));

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers });
const done = () => new Response(null, { status: 204 });

let fetchMock: ReturnType<typeof vi.fn>;
const sent = (call = 0) => {
  const [url, init] = fetchMock.mock.calls[call] as [string, RequestInit];
  return {
    path: new URL(url).pathname,
    method: init.method,
    body: JSON.parse(init.body as string) as Record<string, unknown>,
  };
};

beforeEach(async () => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  resetEsiLimits();
  tokens.scopes = new Set([SCOPE_FLEET, SCOPE_FLEET_WRITE, SCOPE_MAIL_SEND, SCOPE_OPEN_WINDOW]);
  await db.ESIChar.clear();
});
afterEach(() => vi.unstubAllGlobals());

const mail: Mail = {
  recipients: [
    { kind: 'character', id: 11 },
    { kind: 'corporation', id: 22 },
  ],
  subject: '标题',
  body: '<font size="15" color="#bfffffff">正文</font>',
};

describe('邮件', () => {
  it('直接发送：不替用户付联络费，内容原样', async () => {
    fetchMock.mockResolvedValue(json(99, 201));
    expect(await sendMail(7, mail)).toBe(99);
    expect(sent()).toEqual({
      path: '/latest/characters/7/mail/',
      method: 'POST',
      body: {
        approved_cost: 0,
        subject: mail.subject,
        body: mail.body,
        recipients: [
          { recipient_type: 'character', recipient_id: 11 },
          { recipient_type: 'corporation', recipient_id: 22 },
        ],
      },
    });
  });

  it('在游戏里打开：军团写在单独的字段；没有角色收件人时填自己', async () => {
    fetchMock.mockImplementation(async () => done());
    await openMailWindow(7, mail);
    expect(sent()).toMatchObject({
      path: '/latest/ui/openwindow/newmail/',
      body: { recipients: [11], to_corp_or_alliance_id: 22 },
    });
    await openMailWindow(7, { ...mail, recipients: [{ kind: 'character', id: 11 }] });
    expect(sent(1).body).not.toHaveProperty('to_corp_or_alliance_id');
    await openMailWindow(7, { ...mail, recipients: [{ kind: 'alliance', id: 33 }] });
    expect(sent(2).body).toMatchObject({ recipients: [7], to_corp_or_alliance_id: 33 });
  });

  it('对方要收费是明确的拒绝，带上原因；别的 520 不算；都不重发', async () => {
    fetchMock.mockResolvedValue(json({ error: "ContactCostNotApproved, {'totalCost': 100}" }, 520));
    const refused = await sendMail(7, mail).catch((error: unknown) => error);
    expect(isMailRefused(refused)).toBe(true);
    expect(refused).toMatchObject({ reason: expect.stringContaining('totalCost') });
    fetchMock.mockResolvedValue(json({ error: 'Internal error' }, 520));
    expect(isMailRefused(await sendMail(7, mail).catch((error: unknown) => error))).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('403 带上 ESI 的原因', async () => {
    fetchMock.mockResolvedValue(json({ error: 'token is not valid for scope' }, 403));
    await expect(sendMail(7, mail)).rejects.toMatchObject({
      kind: 'missingScope',
      reason: 'token is not valid for scope',
    });
  });
});

describe('舰队 MOTD', () => {
  const fleet = (boss: number) =>
    json({ fleet_id: 5, fleet_boss_id: boss, role: 'fleet_commander', squad_id: -1, wing_id: -1 });

  it('是舰队老板时读出现在的内容；不是老板就不再读舰队', async () => {
    fetchMock.mockResolvedValueOnce(fleet(7)).mockResolvedValueOnce(json({ motd: '旧的' }));
    expect(await loadFleetMotd(7)).toEqual({ state: 'ready', fleetId: 5, motd: '旧的' });
    fetchMock.mockReset().mockResolvedValue(fleet(7));
    expect(await loadFleetMotd(8)).toEqual({ state: 'notBoss' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('不在舰队里时 ESI 返回 404', async () => {
    fetchMock.mockResolvedValue(json({ error: 'Character is not in a fleet' }, 404));
    expect(await loadFleetMotd(7)).toEqual({ state: 'notInFleet' });
  });

  it('只写 motd，不带自由移动', async () => {
    fetchMock.mockResolvedValue(done());
    await writeFleetMotd(7, 5, '新的');
    expect(sent()).toEqual({ path: '/latest/fleets/5/', method: 'PUT', body: { motd: '新的' } });
  });
});
