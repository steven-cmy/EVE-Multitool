// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { probeBackend } from '..';
import {
  backendSdeRecord,
  backendSdeTable,
  BACKEND_COOLDOWN_MS,
  canUseSdeBackend,
  resetSdeBackendCooldown,
} from '../sdeProvider';

const meta = (modules: { id: string; enabled: boolean }[]) => ({
  name: 'eve-multitool',
  api: 'v1',
  version: '1',
  build: 'x',
  tenant: 'tranquility',
  modules,
  uptime_seconds: 1,
});

const goOnline = async (modules = [{ id: 'sde', enabled: true }]) => {
  vi.stubEnv('VITE_BACKEND_BASE', 'https://api.example');
  await probeBackend(async () => ({ ok: true, json: async () => meta(modules) }));
};

beforeEach(() => resetSdeBackendCooldown());
afterEach(async () => {
  vi.unstubAllEnvs();
  await probeBackend();
});

const reply = (status: number, body: unknown = {}, headers: Record<string, string> = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: (name: string) => headers[name] ?? null },
  json: async () => body,
  text: async () => String(body),
});

describe('SDE 缓存的后端客户端', () => {
  it('后端不在线或没开 sde 模块时不发请求', async () => {
    const fetchImpl = vi.fn();
    expect(await backendSdeRecord('types', 587, fetchImpl as never)).toBeUndefined();
    await goOnline([{ id: 'market', enabled: true }]);
    expect(canUseSdeBackend()).toBe(false);
    expect(await backendSdeTable('groups', fetchImpl as never)).toBeUndefined();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('取单条记录、404 表示没有这条记录', async () => {
    await goOnline();
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      urls.push(url);
      return url.endsWith('/types/1') ? reply(200, { typeID: 1 }) : reply(404);
    };
    expect(await backendSdeRecord('types', 1, fetchImpl as never)).toEqual({ status: 'ok', data: { typeID: 1 } });
    expect(await backendSdeRecord('types', 2, fetchImpl as never)).toEqual({ status: 'missing' });
    expect(urls[0]).toBe('https://api.example/v1/sde/types/1');
    // 404 不是故障，不进冷却
    expect(canUseSdeBackend()).toBe(true);
  });

  it('取小表的原文', async () => {
    await goOnline();
    const fetchImpl = async () => reply(200, '{"a":1}\n');
    expect(await backendSdeTable('groups', fetchImpl as never)).toBe('{"a":1}\n');
  });

  it('网络失败后进入冷却，冷却期内不再问后端', async () => {
    await goOnline();
    const fetchImpl = vi.fn(async () => {
      throw new Error('down');
    });
    expect(await backendSdeRecord('types', 1, fetchImpl as never)).toBeUndefined();
    expect(canUseSdeBackend()).toBe(false);
    expect(canUseSdeBackend(Date.now() + BACKEND_COOLDOWN_MS + 1)).toBe(true);
    await backendSdeRecord('types', 2, fetchImpl as never);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('503 带 Retry-After 时按它冷却', async () => {
    await goOnline();
    const fetchImpl = async () => reply(503, {}, { 'retry-after': '90' });
    expect(await backendSdeRecord('types', 1, fetchImpl as never)).toBeUndefined();
    expect(canUseSdeBackend(Date.now() + 60_000)).toBe(false);
    expect(canUseSdeBackend(Date.now() + 91_000)).toBe(true);
  });

  it('400（表不在白名单）不进冷却', async () => {
    await goOnline();
    expect(await backendSdeRecord('nope', 1, (async () => reply(400)) as never)).toBeUndefined();
    expect(canUseSdeBackend()).toBe(true);
  });
});
