import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEsiLimits } from '../rateLimit';
import { getRoute, resetRouteCache } from '../route';

const response = (status: number, body?: unknown) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => body,
  }) as unknown as Response;

beforeEach(() => {
  resetRouteCache();
  resetEsiLimits();
});
afterEach(() => vi.unstubAllGlobals());

describe('getRoute', () => {
  it('用 POST 请求路线并缓存同一起点终点', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(200, { route: [1, 2, 3] }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await getRoute(1, 3)).toEqual([1, 2, 3]);
    expect(await getRoute(1, 3)).toEqual([1, 2, 3]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain('/route/1/3?datasource=tranquility');
    expect(init.method).toBe('POST');
  });

  it('起点等于终点不发请求', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await getRoute(5, 5)).toEqual([5]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('失败返回 undefined 且不缓存失败，之后可以重试', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response(404))
      .mockResolvedValueOnce(response(200, { route: [1, 2] }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await getRoute(1, 2)).toBeUndefined();
    expect(await getRoute(1, 2)).toEqual([1, 2]);
  });

  it('网络错误返回 undefined', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await getRoute(1, 2)).toBeUndefined();
  });
});
