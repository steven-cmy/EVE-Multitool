import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { probeBackend } from '../../backend';
import { resetSdeBackendCooldown } from '../../backend/sdeProvider';
import { createSdeClient, SDE_BASE } from '../client';
import { resetSdeStats, sdeStats } from '../stats';

const BACKEND = 'https://api.example';
const meta = {
  name: 'eve-multitool',
  api: 'v1',
  version: '1',
  build: 'x',
  tenant: 'tranquility',
  modules: [{ id: 'sde', enabled: true }],
  uptime_seconds: 1,
};

const response = (status: number, text = '') => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: () => null },
  json: async () => JSON.parse(text),
  text: async () => text,
});

const installFetch = (handler: (url: string) => ReturnType<typeof response> | Error) => {
  const urls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      const result = handler(url);
      if (result instanceof Error) {
        throw result;
      }
      return result;
    }),
  );
  return urls;
};

beforeEach(async () => {
  resetSdeStats();
  resetSdeBackendCooldown();
  vi.stubEnv('VITE_BACKEND_BASE', BACKEND);
  await probeBackend((async () => ({ ok: true, json: async () => meta })) as never);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await probeBackend();
});

describe('SDE 客户端：优先后端，回退直连', () => {
  it('后端有就不碰 CCP，并按表计数', async () => {
    const urls = installFetch(() => response(200, '{"typeID":587}'));
    const client = createSdeClient();
    expect(await client.getRecord('types', 587)).toEqual({ typeID: 587 });
    expect(urls).toEqual([`${BACKEND}/v1/sde/types/587`]);
    const stats = sdeStats();
    expect(stats.backend).toBe(1);
    expect(stats.fallback).toBe(0);
    expect(stats.tables[0]).toMatchObject({ table: 'types', backend: 1, total: 1 });
  });

  it('后端说没有这条记录就是没有，不再去问 CCP', async () => {
    const urls = installFetch(() => response(404));
    expect(await createSdeClient().getRecord('types', 9)).toBeUndefined();
    expect(urls).toHaveLength(1);
  });

  it('小表也走后端', async () => {
    const urls = installFetch(() => response(200, '{"groupID":1}\n{"groupID":2}\n'));
    const rows = await createSdeClient().getTable('groups');
    expect(rows).toHaveLength(2);
    expect(urls).toEqual([`${BACKEND}/v1/sde/groups`]);
  });

  it('后端出故障时退回直连，之后一段时间内不再问后端，并且计为 fallback', async () => {
    const urls = installFetch((url) =>
      url.startsWith(BACKEND) ? new Error('down') : response(200, '{"typeID":1}'),
    );
    const client = createSdeClient();
    expect(await client.getRecord('types', 1)).toEqual({ typeID: 1 });
    expect(await client.getRecord('types', 2)).toEqual({ typeID: 1 });
    expect(urls.filter((url) => url.startsWith(BACKEND))).toHaveLength(1);
    expect(urls.filter((url) => url.startsWith(SDE_BASE))).toEqual([
      `${SDE_BASE}/tranquility/latest/types/1.json`,
      `${SDE_BASE}/tranquility/latest/types/2.json`,
    ]);
    expect(sdeStats()).toMatchObject({ backend: 0, fallback: 2, direct: 0 });
  });

  it('回退直连有间隔：并发请求不会同时打出去', async () => {
    const starts: number[] = [];
    installFetch((url) => {
      if (url.startsWith(BACKEND)) {
        return new Error('down');
      }
      starts.push(Date.now());
      return response(200, '{}');
    });
    const client = createSdeClient();
    await Promise.all([1, 2, 3].map((id) => client.getRecord('groups', id)));
    expect(starts).toHaveLength(3);
    expect(starts[2] - starts[0]).toBeGreaterThanOrEqual(400);
  });

  it('指定了具体 release 时不走后端', async () => {
    const urls = installFetch(() => response(200, '{}'));
    await createSdeClient({ release: '20261210T110753Z' }).getRecord('types', 1);
    expect(urls).toEqual([`${SDE_BASE}/tranquility/20261210T110753Z/types/1.json`]);
  });
});
