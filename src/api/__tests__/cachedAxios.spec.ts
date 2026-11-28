import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AxiosAdapter, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { AxiosError } from 'axios';
import { createCachedAxios } from '../cachedAxios';
import { db } from '../db';

const URL = 'https://example.test/things';

const getHeader = (config: InternalAxiosRequestConfig, name: string) => {
  const headers = config.headers as unknown as {
    get?: (key: string) => unknown;
    [key: string]: unknown;
  };
  const value = typeof headers.get === 'function' ? headers.get(name) : headers[name];
  return typeof value === 'string' ? value : undefined;
};

interface FakeServer {
  adapter: AxiosAdapter;
  calls: InternalAxiosRequestConfig[];
}

/** 记录每次真正打到「服务器」的请求，返回固定响应 */
const createFakeServer = (
  handler: (config: InternalAxiosRequestConfig, call: number) => Partial<AxiosResponse>,
): FakeServer => {
  const calls: InternalAxiosRequestConfig[] = [];
  const adapter: AxiosAdapter = async (config) => {
    calls.push(config);
    const result = handler(config, calls.length);
    const response = {
      data: null,
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
      ...result,
    } as AxiosResponse;
    // 自定义 adapter 不经过 axios 内置的 settle，需要自己按非 2xx 抛错
    if (response.status < 200 || response.status >= 300) {
      throw new AxiosError(
        `Request failed with status ${response.status}`,
        'ERR_BAD_RESPONSE',
        config,
        null,
        response,
      );
    }
    return response;
  };
  return { adapter, calls };
};

const createEsiClient = (server: FakeServer) => {
  const client = createCachedAxios({
    table: 'ESI',
    freshness: 'expires',
    langAware: true,
    etag: true,
    logErrors: false,
  });
  client.defaults.adapter = server.adapter;
  return client;
};

const futureDate = () => new Date(Date.now() + 60_000).toUTCString();
const pastDate = () => new Date(Date.now() - 60_000).toUTCString();

describe('createCachedAxios', () => {
  beforeEach(async () => {
    await Promise.all([db.ESI.clear(), db.Fuzzwork.clear(), db.EVETycoon.clear(), db.ESIMarket.clear()]);
  });

  it('(a) 第一次请求走网络并写入缓存', async () => {
    const server = createFakeServer(() => ({
      data: { hello: 'world' },
      headers: { expires: futureDate(), etag: 'etag-1', 'content-language': 'en' },
    }));
    const client = createEsiClient(server);

    const response = await client.get(URL, { params: { a: 1 } });

    expect(response.data).toEqual({ hello: 'world' });
    expect(server.calls).toHaveLength(1);

    const entry = await db.ESI.get(`${URL}?a=1`);
    expect(entry).toBeDefined();
    expect(entry?.cachedAt).toBeTypeOf('number');
    expect(entry?.response.en?.data).toEqual({ hello: 'world' });
  });

  it('(b) Expires 未过期时第二次请求不走网络', async () => {
    const server = createFakeServer(() => ({
      data: { n: 1 },
      headers: { expires: futureDate(), 'content-language': 'en' },
    }));
    const client = createEsiClient(server);

    const first = await client.get(URL);
    const second = await client.get(URL);

    expect(first.data).toEqual({ n: 1 });
    expect(second.data).toEqual({ n: 1 });
    expect(server.calls).toHaveLength(1);
  });

  it('(c) 过期后带 If-None-Match，服务器回 304 时返回缓存数据', async () => {
    const server = createFakeServer((_config, call) => {
      if (call === 1) {
        return {
          data: { cached: true },
          headers: { expires: pastDate(), etag: 'etag-1', 'content-language': 'en' },
        };
      }
      return { data: null, status: 304, statusText: 'Not Modified', headers: { expires: futureDate() } };
    });
    const client = createEsiClient(server);

    const first = await client.get(URL);
    expect(first.data).toEqual({ cached: true });

    const second = await client.get(URL);
    expect(second.status).toBe(200);
    expect(second.data).toEqual({ cached: true });
    expect(server.calls).toHaveLength(2);
    expect(getHeader(server.calls[1]!, 'If-None-Match')).toBe('etag-1');

    const entry = await db.ESI.get(URL);
    expect(entry?.response.en?.headers.expires).toBeTruthy();
  });

  it('(d) 没有缓存时请求头里没有 If-None-Match', async () => {
    const server = createFakeServer(() => ({
      data: { ok: true },
      headers: { expires: futureDate(), 'content-language': 'en' },
    }));
    const client = createEsiClient(server);

    await client.get(URL);

    expect(server.calls).toHaveLength(1);
    expect(getHeader(server.calls[0]!, 'If-None-Match')).toBeUndefined();
  });

  it('(e) max-age 模式下按 Cache-Control 判断新鲜度', async () => {
    const server = createFakeServer(() => ({
      data: { agg: 1 },
      headers: { 'cache-control': 'public, max-age=60' },
    }));
    const client = createCachedAxios({
      table: 'Fuzzwork',
      freshness: 'max-age',
      langAware: false,
      etag: false,
    });
    client.defaults.adapter = server.adapter;

    const first = await client.get(URL);
    const second = await client.get(URL);
    expect(first.data).toEqual({ agg: 1 });
    expect(second.data).toEqual({ agg: 1 });
    expect(server.calls).toHaveLength(1);
    expect(getHeader(server.calls[0]!, 'If-None-Match')).toBeUndefined();

    const entry = await db.Fuzzwork.get(URL);
    expect(entry?.response.default?.data).toEqual({ agg: 1 });

    // 把 cachedAt 拨回过去，max-age 过期后必须重新请求
    await db.Fuzzwork.update(URL, { cachedAt: Date.now() - 120_000 });
    await client.get(URL);
    expect(server.calls).toHaveLength(2);
  });

  it('(f) 语言感知：按 Accept-Language 分桶缓存', async () => {
    const server = createFakeServer((config) => {
      const lang = getHeader(config, 'Accept-Language') ?? 'en';
      return {
        data: { lang },
        headers: { expires: futureDate(), 'content-language': lang },
      };
    });
    const client = createEsiClient(server);

    const en = await client.get(URL, { headers: { 'Accept-Language': 'en' } });
    const zh = await client.get(URL, { headers: { 'Accept-Language': 'zh' } });
    const zhAgain = await client.get(URL, { headers: { 'Accept-Language': 'zh' } });

    expect(en.data).toEqual({ lang: 'en' });
    expect(zh.data).toEqual({ lang: 'zh' });
    expect(zhAgain.data).toEqual({ lang: 'zh' });
    expect(server.calls).toHaveLength(2);

    const entry = await db.ESI.get(URL);
    expect(Object.keys(entry?.response ?? {}).sort()).toEqual(['en', 'zh']);
  });

  it('(g) 非 2xx 且不是 304 时把错误抛给调用方', async () => {
    const server = createFakeServer(() => ({ data: { error: 'nope' }, status: 500, statusText: 'Server Error' }));
    const client = createEsiClient(server);

    await expect(client.get(URL)).rejects.toMatchObject({ response: { status: 500 } });
  });
});
