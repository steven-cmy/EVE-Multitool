import { describe, expect, it, vi } from 'vitest';
import { SCOPE_CATALOG, SCOPE_OPEN_WINDOW, normalizeScopes } from '../scopes';
import {
  OpenWindowError,
  openContractWindow,
  openInformationWindow,
  openWindowFailure,
} from '../openWindow';

describe('openInformationWindow', () => {
  it('POST 到信息窗口接口，带 target_id 和令牌', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    expect(await openInformationWindow('token', 2112625428, fetchImpl as never)).toBe(204);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const parsed = new URL(url);
    expect(parsed.pathname).toMatch(/\/ui\/openwindow\/information\/$/);
    expect(parsed.searchParams.get('target_id')).toBe('2112625428');
    expect(init.method).toBe('POST');
  });

  it('非 2xx 抛出带状态码的错误', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 403 }));
    await expect(openInformationWindow('t', 1, fetchImpl as never)).rejects.toMatchObject({ status: 403 });
  });
});

describe('openContractWindow', () => {
  it('POST 到打开合同的接口，带 contract_id 和令牌，成功返回 204', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    const status = await openContractWindow('token', 238379923, fetchImpl as never);
    expect(status).toBe(204);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const parsed = new URL(url);
    expect(parsed.pathname).toMatch(/\/ui\/openwindow\/contract\/$/);
    expect(parsed.searchParams.get('contract_id')).toBe('238379923');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer token');
  });

  it('非 2xx 抛出带状态码的错误', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 403 }));
    const error = await openContractWindow('token', 1, fetchImpl as never).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(OpenWindowError);
    expect(error).toMatchObject({ status: 403 });
  });

  it('返回码归类', () => {
    expect(openWindowFailure(401)).toBe('auth');
    expect(openWindowFailure(403)).toBe('auth');
    expect(openWindowFailure(420)).toBe('limited');
    expect(openWindowFailure(429)).toBe('limited');
    expect(openWindowFailure(503)).toBe('unavailable');
    expect(openWindowFailure(404)).toBe('other');
  });
});

describe('打开窗口的 scope', () => {
  it('在目录里，可以按需申请；默认登录不带它', () => {
    expect(SCOPE_CATALOG.some((entry) => entry.scope === SCOPE_OPEN_WINDOW)).toBe(true);
    expect(normalizeScopes([SCOPE_OPEN_WINDOW, 'esi-skills.read_skills.v1'])).toContain(
      SCOPE_OPEN_WINDOW,
    );
    expect(normalizeScopes(undefined)).not.toContain(SCOPE_OPEN_WINDOW);
  });
});
