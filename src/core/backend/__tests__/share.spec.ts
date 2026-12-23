// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { probeBackend } from '..';
import { createSnapshot, MAX_SNAPSHOT_BYTES, readSnapshot, shareAvailable, ShareError } from '../share';

const meta = (modules: { id: string; enabled: boolean }[]) => ({
  name: 'eve-multitool',
  api: 'v1',
  version: '1',
  build: 'b',
  tenant: 'tranquility',
  modules,
  uptime_seconds: 1,
});
const reply = (status: number, body: unknown) => async () => ({ ok: status < 400, status, json: async () => body });

const goOnline = async (modules: { id: string; enabled: boolean }[]) => {
  vi.stubEnv('VITE_BACKEND_BASE', 'https://api.example');
  await probeBackend(reply(200, meta(modules)));
};

afterEach(() => vi.unstubAllEnvs());

describe('分享快照客户端', () => {
  it('后端没启用 share 模块时不可用', async () => {
    await goOnline([{ id: 'market', enabled: true }]);
    expect(shareAvailable()).toBe(false);
    await expect(createSnapshot('appraisal', { a: 1 }, reply(201, { id: 'x' }))).rejects.toMatchObject({ code: 'offline' });
  });

  it('保存：POST 到 /v1/share/snapshots，返回 id', async () => {
    await goOnline([{ id: 'share', enabled: true }]);
    expect(shareAvailable()).toBe(true);
    const fetchImpl = vi.fn(reply(201, { id: 'aB3dE5gH7jK9' }));
    expect(await createSnapshot('appraisal', { rows: [] }, fetchImpl)).toBe('aB3dE5gH7jK9');
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, { method: string; body: string }];
    expect(url).toBe('https://api.example/v1/share/snapshots');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ kind: 'appraisal', data: { rows: [] } });
  });

  it('保存失败的各种原因', async () => {
    await goOnline([{ id: 'share', enabled: true }]);
    await expect(createSnapshot('appraisal', {}, reply(413, { error: 'too_large' }))).rejects.toMatchObject({ code: 'too_large' });
    await expect(createSnapshot('appraisal', {}, reply(429, { error: 'rate_limited' }))).rejects.toMatchObject({ code: 'rate_limited' });
    await expect(createSnapshot('appraisal', {}, reply(500, {}))).rejects.toMatchObject({ code: 'failed' });
    await expect(createSnapshot('appraisal', {}, async () => Promise.reject(new Error('down')))).rejects.toMatchObject({ code: 'network' });
    // 超过上限的不发请求
    const fetchImpl = vi.fn(reply(201, { id: 'x' }));
    await expect(createSnapshot('appraisal', { blob: 'x'.repeat(MAX_SNAPSHOT_BYTES) }, fetchImpl)).rejects.toBeInstanceOf(ShareError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('读取：返回快照；404 是 undefined；格式不对算失败', async () => {
    await goOnline([{ id: 'share', enabled: true }]);
    const snapshot = { id: 'aB3dE5gH7jK9', kind: 'appraisal', createdAt: 1, expiresAt: null, data: { rows: [] } };
    const fetchImpl = vi.fn(reply(200, snapshot));
    expect(await readSnapshot('aB3dE5gH7jK9', fetchImpl)).toEqual(snapshot);
    expect((fetchImpl.mock.calls[0] as unknown as [string])[0]).toBe('https://api.example/v1/share/snapshots/aB3dE5gH7jK9');
    expect(await readSnapshot('nope', reply(404, { error: 'not_found' }))).toBeUndefined();
    await expect(readSnapshot('x', reply(200, { id: 1 }))).rejects.toMatchObject({ code: 'failed' });
    await expect(readSnapshot('x', reply(200, { ...snapshot, data: null }))).rejects.toMatchObject({ code: 'failed' });
  });

  it('id 里的特殊字符会被转义', async () => {
    await goOnline([{ id: 'share', enabled: true }]);
    const fetchImpl = vi.fn(reply(404, {}));
    await readSnapshot('../x?y', fetchImpl);
    expect((fetchImpl.mock.calls[0] as unknown as [string])[0]).toBe('https://api.example/v1/share/snapshots/..%2Fx%3Fy');
  });
});
