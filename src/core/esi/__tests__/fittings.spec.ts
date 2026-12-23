import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../db/db';
import { retryConfig } from '../authed';
import {
  createFitting,
  deleteFitting,
  isUnknownOutcome,
  listFittings,
  replaceFitting,
  type NewEsiFitting,
} from '../fittings';
import { resetEsiLimits } from '../rateLimit';
import { SCOPE_FITTINGS_READ, SCOPE_FITTINGS_WRITE } from '../scopes';

const tokens = {
  scopes: new Set<string>(),
  hasScope: (_id: number, scope: string) => tokens.scopes.has(scope),
  getValidAccessToken: async () => 'tok',
  forceRefresh: async () => undefined,
};
vi.mock('@/core/sso/TokenStore', () => ({ useTokenStore: () => tokens }));

const body: NewEsiFitting = {
  name: 'new',
  description: '',
  ship_type_id: 587,
  items: [{ flag: 'HiSlot0', type_id: 484, quantity: 1 }],
};
const old = { ...body, name: 'old', fitting_id: 1 };
const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers });
const listResponse = () =>
  json([old], 200, { expires: new Date(Date.now() + 300_000).toUTCString(), etag: '"a"' });

let fetchMock: ReturnType<typeof vi.fn>;
const methods = () =>
  fetchMock.mock.calls.map((call) => (call[1] as RequestInit | undefined)?.method ?? 'GET');

beforeEach(async () => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  resetEsiLimits();
  retryConfig.baseMs = 1;
  tokens.scopes = new Set([SCOPE_FITTINGS_READ, SCOPE_FITTINGS_WRITE]);
  await db.ESIChar.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe('角色装配的 ESI 读写', () => {
  it('新建：发 JSON，返回编号；缓存没过期时列表直接反映新建和删除，不重读', async () => {
    fetchMock
      .mockResolvedValueOnce(listResponse())
      .mockResolvedValueOnce(json({ fitting_id: 2 }, 201))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect(await listFittings(7)).toEqual([old]);
    expect(await createFitting(7, body)).toEqual({ ...body, fitting_id: 2 });
    const init = fetchMock.mock.calls[1]![1] as RequestInit;
    expect(JSON.parse(init.body as string)).toEqual(body);
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/json' });
    await deleteFitting(7, 1);
    expect(String(fetchMock.mock.calls[2]![0])).toContain('/characters/7/fittings/1/');
    expect((await listFittings(7)).map((entry) => entry.fitting_id)).toEqual([2]);
    expect(methods()).toEqual(['GET', 'POST', 'DELETE']);
    // 改过的缓存不能再用 304 复用
    expect((await db.ESIChar.toArray())[0]!.etag).toBeUndefined();
  });

  it('覆盖：先新建再删除；新建失败时不删旧的', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ fitting_id: 2 }, 201))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect((await replaceFitting(7, 1, body)).deleteError).toBeUndefined();
    expect(methods()).toEqual(['POST', 'DELETE']);

    fetchMock.mockReset().mockResolvedValue(json({ error: 'Too many fittings' }, 400));
    await expect(replaceFitting(7, 1, body)).rejects.toThrow('Too many fittings');
    expect(methods()).toEqual(['POST']);
  });

  it('覆盖时删除失败：返回新装配和失败原因；旧的已经不在则算成功', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ fitting_id: 2 }, 201))
      .mockResolvedValueOnce(json({}, 503));
    const failed = await replaceFitting(7, 1, body);
    expect(failed.created.fitting_id).toBe(2);
    expect(failed.deleteError).toMatchObject({ kind: 'server' });

    fetchMock
      .mockResolvedValueOnce(json({ fitting_id: 3 }, 201))
      .mockResolvedValueOnce(json({}, 404));
    expect((await replaceFitting(7, 1, body)).deleteError).toBeUndefined();
  });

  it('新建遇到 5xx 或断网不重发，结果标为未知，也不删旧的', async () => {
    for (const reply of [
      () => Promise.resolve(json({}, 502)),
      () => Promise.resolve(json({}, 520)),
      () => Promise.reject(new TypeError('Failed to fetch')),
    ]) {
      fetchMock.mockReset().mockImplementation(reply);
      const error = await replaceFitting(7, 1, body).catch((err: unknown) => err);
      expect(isUnknownOutcome(error)).toBe(true);
      expect(methods()).toEqual(['POST']);
    }
  });

  it('缺写权限时不发请求，且不算未知结果', async () => {
    tokens.scopes = new Set([SCOPE_FITTINGS_READ]);
    const error = await createFitting(7, body).catch((err: unknown) => err);
    expect(error).toMatchObject({ kind: 'missingScope' });
    expect(isUnknownOutcome(error)).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
