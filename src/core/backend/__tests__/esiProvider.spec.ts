// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { probeBackend } from '..';
import { backendIndustrySystems, backendKillNames, backendNameSearch, backendNames } from '../esiProvider';

const meta = { name: 'eve-multitool', api: 'v1', version: '1', build: 'x', tenant: 'tranquility', modules: [], uptime_seconds: 1 };

const goOnline = async () => {
  vi.stubEnv('VITE_BACKEND_BASE', 'https://api.example');
  await probeBackend(async () => ({ ok: true, json: async () => meta }));
};

afterEach(async () => {
  vi.unstubAllEnvs();
  await probeBackend();
});

const reply = (ok: boolean, body: unknown, expires?: string) => ({
  ok,
  headers: { get: (name: string) => (name === 'expires' ? (expires ?? null) : null) },
  json: async () => body,
});

describe('公共 ESI 缓存的后端客户端', () => {
  it('后端不在线时不发请求', async () => {
    const fetchImpl = vi.fn();
    expect(await backendNames([1], fetchImpl as never)).toBeUndefined();
    expect(await backendIndustrySystems(fetchImpl as never)).toBeUndefined();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('取成本指数并读出过期时间', async () => {
    await goOnline();
    const calls: unknown[][] = [];
    const fetchImpl = async (...args: unknown[]) => {
      calls.push(args);
      return reply(true, [{ solar_system_id: 1 }], 'Thu, 01 Jan 2099 00:00:00 GMT');
    };
    const result = await backendIndustrySystems(fetchImpl as never);
    expect(result?.rows).toHaveLength(1);
    expect(result?.expires).toBe(Date.parse('2099-01-01T00:00:00Z'));
    expect(calls[0]?.[0]).toBe('https://api.example/v1/esi/industry/systems');
  });

  it('批量名称用 POST 发 id 数组', async () => {
    await goOnline();
    const calls: unknown[][] = [];
    const fetchImpl = async (...args: unknown[]) => {
      calls.push(args);
      return reply(true, [{ id: 7, name: 'x', category: 'character' }]);
    };
    expect(await backendNames([7, 8], fetchImpl as never)).toEqual([{ id: 7, name: 'x', category: 'character' }]);
    const init = calls[0]?.[1] as { method: string; body: string };
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual([7, 8]);
  });

  it('失败或返回异常时给 undefined', async () => {
    await goOnline();
    expect(await backendNames([1], (async () => reply(false, [])) as never)).toBeUndefined();
    expect(await backendNames([1], (async () => reply(true, { error: 1 })) as never)).toBeUndefined();
    expect(
      await backendIndustrySystems((async () => {
        throw new Error('down');
      }) as never),
    ).toBeUndefined();
  });

  it('击杀名称：已知的和没有的分开，类别叫 kind', async () => {
    await goOnline();
    const calls: unknown[][] = [];
    const fetchImpl = async (...args: unknown[]) => {
      calls.push(args);
      return reply(true, { names: [{ id: 7, name: 'x', kind: 'alliance' }], unknown: [8] });
    };
    expect(await backendKillNames([7, 8], fetchImpl as never)).toEqual({
      known: [{ id: 7, name: 'x', category: 'alliance' }],
      unknown: [8],
    });
    expect(calls[0]?.[0]).toBe('https://api.example/v1/kills/names');
    expect(JSON.parse((calls[0]?.[1] as { body: string }).body)).toEqual({ ids: [7, 8] });
    expect(await backendKillNames([1], (async () => reply(false, {})) as never)).toBeUndefined();
    expect(await backendKillNames([1], (async () => reply(true, [])) as never)).toBeUndefined();
  });

  it('名称搜索：太短不请求，按类别各查一次并去重，失败给空', async () => {
    await goOnline();
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      urls.push(url);
      return reply(true, url.includes('alliance') ? [{ name: 'Pandemic Legion' }] : [{ name: 'Pandemic Legion' }, { name: 'Pandemic Horde' }]);
    };
    expect(await backendNameSearch('p', ['alliance'], 8, fetchImpl as never)).toEqual([]);
    expect(urls).toHaveLength(0);
    expect(await backendNameSearch('pand', ['alliance', 'corporation'], 8, fetchImpl as never)).toEqual([
      'Pandemic Legion',
      'Pandemic Horde',
    ]);
    expect(urls[0]).toBe('https://api.example/v1/kills/names/search?q=pand&kind=alliance&limit=8');
    expect(await backendNameSearch('pand', ['alliance'], 8, (async () => reply(false, [])) as never)).toEqual([]);
  });
});
