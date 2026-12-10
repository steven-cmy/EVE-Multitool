// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { backendMeta, backendState, backendUrl, isBackendOnline, probeBackend } from '..';

const meta = { name: 'eve-multitool', api: 'v1', version: '0.1.0', build: 'abc', tenant: 'tranquility', modules: [], uptime_seconds: 1 };
const ok = (body: unknown) => async (...args: unknown[]) => ({ ok: args.length >= 0, json: async () => body });

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('后端探测', () => {
  it('没有配置地址时保持 disabled，也不发请求', async () => {
    vi.stubEnv('VITE_BACKEND_BASE', '');
    const fetchImpl = vi.fn((...args: [string, unknown?]) => ok(meta)(...args));
    expect(await probeBackend(fetchImpl)).toBe('disabled');
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(isBackendOnline()).toBe(false);
  });

  it('返回正确的 /v1/meta 才算 online', async () => {
    vi.stubEnv('VITE_BACKEND_BASE', 'https://api.example/');
    const fetchImpl = vi.fn((...args: [string, unknown?]) => ok(meta)(...args));
    expect(await probeBackend(fetchImpl)).toBe('online');
    expect(fetchImpl.mock.calls[0][0]).toBe('https://api.example/v1/meta');
    expect(backendState.value).toBe('online');
    expect(backendMeta.value?.build).toBe('abc');
  });

  it('网络错误、非 2xx、别的服务的响应都退回 offline', async () => {
    vi.stubEnv('VITE_BACKEND_BASE', 'https://api.example');
    expect(await probeBackend(async () => Promise.reject(new Error('down')))).toBe('offline');
    expect(await probeBackend(async () => ({ ok: false, json: async () => meta }))).toBe('offline');
    expect(await probeBackend(ok({ hello: 'world' }))).toBe('offline');
    expect(backendMeta.value).toBeUndefined();
  });

  it('拼接接口地址', () => {
    vi.stubEnv('VITE_BACKEND_BASE', 'https://api.example///');
    expect(backendUrl('/v1/meta')).toBe('https://api.example/v1/meta');
    expect(backendUrl('v1/meta')).toBe('https://api.example/v1/meta');
  });
});

describe('接口类型', () => {
  it('生成的类型覆盖契约里的每个路径', () => {
    const contract = JSON.parse(readFileSync(fileURLToPath(new URL('../../../../contracts/openapi.json', import.meta.url)), 'utf8')) as {
      paths: Record<string, unknown>;
    };
    const types = readFileSync(fileURLToPath(new URL('../schema.d.ts', import.meta.url)), 'utf8');
    for (const path of Object.keys(contract.paths)) {
      expect(types).toContain(`"${path}"`);
    }
  });
});
