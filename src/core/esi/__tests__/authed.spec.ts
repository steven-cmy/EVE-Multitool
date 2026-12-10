import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../db/db';
import { resetEsiLimits } from '../rateLimit';
import {
  esiAuthedGet,
  esiAuthedPages,
  MAX_CONCURRENT,
  MAX_PAGES,
  retryConfig,
} from '../authed';

const SCOPE = 'esi-skills.read_skills.v1';

const tokens = {
  scopes: new Set([SCOPE]),
  hasScope: vi.fn((_id: number, scope: string) => tokens.scopes.has(scope)),
  getValidAccessToken: vi.fn(async () => 'tok-1'),
  forceRefresh: vi.fn(async () => 'tok-2' as string | undefined),
};
vi.mock('@/core/sso/TokenStore', () => ({ useTokenStore: () => tokens }));

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

const request = { characterId: 1, scope: SCOPE };
let fetchMock: ReturnType<typeof vi.fn>;

const sentHeaders = (call: number) =>
  (fetchMock.mock.calls[call]![1] as RequestInit).headers as Record<string, string>;

beforeEach(async () => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  resetEsiLimits();
  retryConfig.baseMs = 1;
  tokens.scopes = new Set([SCOPE]);
  tokens.getValidAccessToken.mockClear().mockResolvedValue('tok-1');
  tokens.forceRefresh.mockClear().mockResolvedValue('tok-2');
  await Promise.all([db.ESIChar.clear(), db.CharData.clear()]);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('esiAuthedGet', () => {
  it('带 Bearer、X-User-Agent 和兼容日期', async () => {
    fetchMock.mockResolvedValue(json({ ok: 1 }));
    const result = await esiAuthedGet('/characters/1/skills/', request);
    expect(result).toEqual({ data: { ok: 1 }, pages: undefined, fromCache: false });
    expect(String(fetchMock.mock.calls[0]![0])).toContain('/characters/1/skills/?datasource=tranquility');
    expect(sentHeaders(0)).toMatchObject({
      Authorization: 'Bearer tok-1',
      'X-Compatibility-Date': '2026-11-19',
    });
    expect(sentHeaders(0)['X-User-Agent']).toBeTruthy();
  });

  it('角色没有授权这个 scope：不发请求，报 missingScope', async () => {
    tokens.scopes = new Set();
    await expect(esiAuthedGet('/x/', request)).rejects.toMatchObject({
      kind: 'missingScope',
      scope: SCOPE,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('没有可用 token：报 unauthorized', async () => {
    tokens.getValidAccessToken.mockResolvedValue(undefined as never);
    await expect(esiAuthedGet('/x/', request)).rejects.toMatchObject({ kind: 'unauthorized' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('401：强刷 token 后重试一次；刷新失败或再次 401 报 unauthorized', async () => {
    fetchMock.mockResolvedValueOnce(json({}, 401)).mockResolvedValueOnce(json({ ok: 1 }));
    tokens.getValidAccessToken.mockResolvedValueOnce('tok-1').mockResolvedValueOnce('tok-2');
    await expect(esiAuthedGet('/a/', request)).resolves.toMatchObject({ data: { ok: 1 } });
    expect(tokens.forceRefresh).toHaveBeenCalledTimes(1);
    expect(sentHeaders(1).Authorization).toBe('Bearer tok-2');

    fetchMock.mockReset().mockResolvedValue(json({}, 401));
    await expect(esiAuthedGet('/b/', request)).rejects.toMatchObject({ kind: 'unauthorized' });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockReset().mockResolvedValue(json({}, 401));
    tokens.forceRefresh.mockResolvedValue(undefined);
    await expect(esiAuthedGet('/c/', request)).rejects.toMatchObject({ kind: 'unauthorized' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('403 提示缺 scope', async () => {
    fetchMock.mockResolvedValue(json({}, 403));
    await expect(esiAuthedGet('/x/', request)).rejects.toMatchObject({
      kind: 'missingScope',
      status: 403,
    });
  });

  it('429 报 rateLimited 并按 Retry-After 停发，期间不再请求', async () => {
    fetchMock.mockResolvedValue(json({}, 429, { 'retry-after': '30' }));
    await expect(esiAuthedGet('/x/', request)).rejects.toMatchObject({
      kind: 'rateLimited',
      retryAfterSeconds: 30,
    });
    await expect(esiAuthedGet('/y/', request)).rejects.toMatchObject({ kind: 'rateLimited' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('5xx 有限重试：先失败后成功；一直失败报 server', async () => {
    fetchMock.mockResolvedValueOnce(json({}, 503)).mockResolvedValueOnce(json({ ok: 1 }));
    await expect(esiAuthedGet('/x/', request)).resolves.toMatchObject({ data: { ok: 1 } });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockReset().mockImplementation(async () => json({}, 502));
    await expect(esiAuthedGet('/y/', request)).rejects.toMatchObject({
      kind: 'server',
      status: 502,
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('网络错误报 network', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(esiAuthedGet('/x/', request)).rejects.toMatchObject({ kind: 'network' });
  });

  it('其他 4xx 不吞错', async () => {
    fetchMock.mockResolvedValue(json({}, 400));
    await expect(esiAuthedGet('/x/', request)).rejects.toMatchObject({ kind: 'http', status: 400 });
  });

  it('缓存：Expires 内不请求；过期后带 If-None-Match，304 复用；角色之间隔离', async () => {
    const future = new Date(Date.now() + 60_000).toUTCString();
    fetchMock.mockResolvedValueOnce(json({ v: 1 }, 200, { etag: '"abc"', expires: future }));
    await esiAuthedGet('/s/', request);

    const again = await esiAuthedGet('/s/', request);
    expect(again).toMatchObject({ data: { v: 1 }, fromCache: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 另一个角色不会命中第一个角色的缓存
    tokens.scopes = new Set([SCOPE]);
    fetchMock.mockResolvedValueOnce(json({ v: 2 }, 200, { etag: '"zzz"', expires: future }));
    const other = await esiAuthedGet('/s/', { ...request, characterId: 2 });
    expect(other.data).toEqual({ v: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // 让第一个角色的缓存过期
    await db.ESIChar.toCollection().modify((row) => {
      if (row.characterId === 1) row.expiresAt = Date.now() - 1;
    });
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 304, headers: { expires: future } }),
    );
    const revalidated = await esiAuthedGet('/s/', request);
    expect(revalidated).toMatchObject({ data: { v: 1 }, fromCache: true });
    expect(sentHeaders(2)['If-None-Match']).toBe('"abc"');
  });

  it('相同请求并发只发一次', async () => {
    fetchMock.mockImplementation(async () => json({ ok: 1 }));
    await Promise.all([esiAuthedGet('/d/', request), esiAuthedGet('/d/', request)]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('同时在途的请求不超过上限', async () => {
    let active = 0;
    let peak = 0;
    fetchMock.mockImplementation(async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active--;
      return json({});
    });
    await Promise.all(
      Array.from({ length: 12 }, (_, i) => esiAuthedGet(`/p/${i}/`, request)),
    );
    expect(peak).toBeLessThanOrEqual(MAX_CONCURRENT);
    expect(peak).toBeGreaterThan(1);
  });
});

describe('esiAuthedPages', () => {
  const row = (id: number) => ({ item_id: id });
  const keyOf = (r: { item_id: number }) => r.item_id;

  it('读完所有页并按主键去重', async () => {
    fetchMock
      .mockResolvedValueOnce(json([row(1), row(2)], 200, { 'x-pages': '2' }))
      .mockResolvedValueOnce(json([row(2), row(3)], 200, { 'x-pages': '2' }));
    const rows = await esiAuthedPages('/b/', request, keyOf);
    expect(rows.map((r) => r.item_id)).toEqual([1, 2, 3]);
    expect(String(fetchMock.mock.calls[1]![0])).toContain('page=2');
  });

  it('页数异常时拒绝继续翻', async () => {
    fetchMock.mockResolvedValue(json([], 200, { 'x-pages': String(MAX_PAGES + 1) }));
    await expect(esiAuthedPages('/b/', request, keyOf)).rejects.toMatchObject({ kind: 'http' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
