import 'fake-indexeddb/auto';
import { AxiosError, type AxiosAdapter, type AxiosResponse } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../db/db';
import { axiosInstance } from '../esi';
import {
  esiBlockedError,
  esiFetch,
  recordEsiResponse,
  resetEsiLimits,
  waitForEsiSlot,
} from '../rateLimit';

const URL = 'https://esi.evetech.net/markets/10000002/orders?type_id=34';

const headers =
  (values: Record<string, string>) =>
  (name: string): string | undefined =>
    values[name];

/** 按顺序回放响应的假网络层 */
const serve = (...responses: Partial<AxiosResponse>[]) => {
  const calls: string[] = [];
  const adapter: AxiosAdapter = async (config) => {
    const next = responses[Math.min(calls.length, responses.length - 1)]!;
    calls.push(config.url ?? '');
    const response = {
      data: [],
      status: 200,
      statusText: '',
      headers: {},
      config,
      ...next,
    } as AxiosResponse;
    if (response.status >= 300) {
      throw new AxiosError('failed', 'ERR_BAD_RESPONSE', config, null, response);
    }
    return response;
  };
  axiosInstance.defaults.adapter = adapter;
  return calls;
};

const later = () => new Date(Date.now() + 300_000).toUTCString();

describe('ESI 限流', () => {
  beforeEach(async () => {
    resetEsiLimits();
    await db.ESI.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('429 按 Retry-After 停发，到期恢复', () => {
    vi.useFakeTimers();
    const error = recordEsiResponse(URL, 429, headers({ 'retry-after': '30' }));
    expect(error).toMatchObject({ __rateLimited: true, retryAfterSeconds: 30 });
    expect(esiBlockedError()).toMatchObject({ __rateLimited: true });

    vi.advanceTimersByTime(31_000);
    expect(esiBlockedError()).toBeUndefined();
  });

  it('420 没有 Retry-After 时按错误限流的 reset 停发', () => {
    const error = recordEsiResponse(URL, 420, headers({ 'x-esi-error-limit-reset': '42' }));
    expect(error?.retryAfterSeconds).toBe(42);
  });

  it('错误额度降到保留值时提前停发，窗口重置后恢复', () => {
    vi.useFakeTimers();
    recordEsiResponse(
      URL,
      404,
      headers({ 'x-esi-error-limit-remain': '11', 'x-esi-error-limit-reset': '20' }),
    );
    expect(esiBlockedError()).toBeUndefined();

    recordEsiResponse(
      URL,
      404,
      headers({ 'x-esi-error-limit-remain': '10', 'x-esi-error-limit-reset': '20' }),
    );
    expect(esiBlockedError()).toMatchObject({ __errorLimitExceeded: true });

    vi.advanceTimersByTime(21_000);
    expect(esiBlockedError()).toBeUndefined();
  });

  it('令牌低于 10% 时同一路由按回填速度放慢', async () => {
    vi.useFakeTimers();
    recordEsiResponse(
      URL,
      200,
      headers({ 'x-ratelimit-limit': '150/15m', 'x-ratelimit-remaining': '10' }),
    );

    let sent = false;
    void waitForEsiSlot('https://esi.evetech.net/markets/10000043/orders').then(() => (sent = true));
    await vi.advanceTimersByTimeAsync(11_000);
    expect(sent).toBe(false);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(sent).toBe(true);

    // 其它路由不受影响
    await waitForEsiSlot('https://esi.evetech.net/markets/prices');
  });

  it('被限流时新鲜缓存照常返回，未缓存的请求不发出', async () => {
    const calls = serve(
      { data: [1], headers: { expires: later() } },
      { status: 429, headers: { 'retry-after': '60' } },
    );

    await axiosInstance.get(`${URL}&a=1`);
    await expect(axiosInstance.get(`${URL}&a=2`)).rejects.toMatchObject({ __rateLimited: true });
    await expect(axiosInstance.get(`${URL}&a=1`)).resolves.toMatchObject({ data: [1] });
    await expect(axiosInstance.get(`${URL}&a=3`)).rejects.toMatchObject({ __rateLimited: true });
    expect(calls).toHaveLength(2);
  });

  it('缓存命中里的旧限流头不更新状态', async () => {
    serve({
      headers: {
        expires: later(),
        'x-esi-error-limit-remain': '100',
        'x-esi-error-limit-reset': '60',
      },
    });
    await axiosInstance.get(URL);
    recordEsiResponse(
      URL,
      404,
      headers({ 'x-esi-error-limit-remain': '0', 'x-esi-error-limit-reset': '60' }),
    );

    await axiosInstance.get(URL);
    expect(esiBlockedError()).toMatchObject({ __errorLimitExceeded: true });
  });

  it('服务器返回别的 content-language 时缓存仍能命中', async () => {
    const calls = serve({ headers: { expires: later(), 'content-language': 'zh' } });
    await axiosInstance.get(URL);
    await axiosInstance.get(URL);
    expect(calls).toHaveLength(1);
  });

  it('esiFetch 带 X-User-Agent，429 抛错并停发', async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () => new Response('', { status: 429, headers: { 'retry-after': '5' } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(esiFetch(URL)).rejects.toMatchObject({ __rateLimited: true });
    await expect(esiFetch(URL)).rejects.toMatchObject({ __rateLimited: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![1]?.headers).toHaveProperty('X-User-Agent');
  });
});
