import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { createSdeClient, SDE_BASE } from '../client';
import { pickLocale } from '../locale';
import { getMarketGroupPath } from '../queries';
import type { SdeMarketGroup } from '../types';

const recordUrl = (table: string, id: number) =>
  `${SDE_BASE}/tranquility/latest/${table}/${id}.json`;

interface FetchCall {
  url: string;
  init: RequestInit | undefined;
}

type HandlerResult = { status?: number; body?: unknown; text?: string };
type Handler = (url: string, call: number) => HandlerResult;

/** 用最小响应对象替代真实 Response（jsdom 环境不保证有全局 Response） */
const installFetch = (handler: Handler) => {
  const calls: FetchCall[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const result = handler(url, calls.length);
    const status = result.status ?? 200;
    const body =
      result.text !== undefined
        ? result.text
        : result.body !== undefined
          ? JSON.stringify(result.body)
          : '';
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => JSON.parse(body),
      text: async () => body,
    };
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
};

describe('pickLocale', () => {
  it('有 zh 时返回 zh', () => {
    expect(pickLocale({ en: 'Rifter', zh: '裂谷级' }, 'zh')).toBe('裂谷级');
  });

  it('没有该语言时回退到 en', () => {
    expect(pickLocale({ en: 'Rifter' }, 'zh')).toBe('Rifter');
  });

  it('undefined 返回空字符串', () => {
    expect(pickLocale(undefined, 'zh')).toBe('');
  });
});

describe('createSdeClient', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('getRecord 在 404 时返回 undefined，URL 正确且不传第二个参数', async () => {
    const { calls } = installFetch(() => ({ status: 404 }));
    const client = createSdeClient();

    const result = await client.getRecord('types', 999999999);

    expect(result).toBeUndefined();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(recordUrl('types', 999999999));
    expect(calls[0]?.init).toBeUndefined();
  });

  it('getRecord 成功时返回记录对象', async () => {
    const sample = {
      typeID: 587,
      groupID: 25,
      published: true,
      name: { en: 'Rifter', zh: '裂谷级' },
    };
    installFetch(() => ({ body: sample }));
    const client = createSdeClient();

    const result = await client.getRecord('types', 587);

    expect(result).toEqual(sample);
  });

  it('getTable 能解析带结尾空行的 jsonl', async () => {
    const lines = [
      JSON.stringify({ categoryID: 6, name: { en: 'Ship' }, published: true }),
      JSON.stringify({ categoryID: 7, name: { en: 'Module' }, published: true }),
      '',
    ].join('\n');
    const { calls } = installFetch(() => ({ text: lines }));
    const client = createSdeClient();

    const rows = await client.getTable('categories');

    expect(rows).toHaveLength(2);
    expect(calls[0]?.url).toBe(`${SDE_BASE}/tranquility/latest/categories.jsonl`);
  });

  it('同一条记录并发请求两次只调用一次 fetch', async () => {
    const { fetchMock } = installFetch(() => ({ body: { typeID: 587 } }));
    const client = createSdeClient();

    const [a, b] = await Promise.all([
      client.getRecord('types', 587),
      client.getRecord('types', 587),
    ]);

    expect(a).toEqual({ typeID: 587 });
    expect(b).toEqual({ typeID: 587 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('失败的请求不会留在缓存里', async () => {
    const { calls } = installFetch((_url, call) =>
      call === 1 ? { status: 500 } : { body: { ok: true } },
    );
    const client = createSdeClient();

    await expect(client.getRecord('groups', 25)).rejects.toThrow(/HTTP 500/);
    const second = await client.getRecord('groups', 25);

    expect(second).toEqual({ ok: true });
    expect(calls).toHaveLength(2);
  });
});

describe('getMarketGroupPath', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    setActivePinia(createPinia());
  });

  const asJsonl = (rows: Partial<SdeMarketGroup>[]) => rows.map((r) => JSON.stringify(r)).join('\n');

  it('从根到当前的顺序正确', async () => {
    installFetch(() => ({
      text: asJsonl([
        { marketGroupID: 4, name: { en: 'Ship' }, hasTypes: false },
        { marketGroupID: 5, parentGroupID: 4, name: { en: 'Frigate' }, hasTypes: false },
        { marketGroupID: 64, parentGroupID: 5, name: { en: 'Minmatar' }, hasTypes: true },
      ]),
    }));

    const path = await getMarketGroupPath(64);

    expect(path.map((group) => group.marketGroupID)).toEqual([4, 5, 64]);
  });

  it('数据成环时会停下', async () => {
    installFetch(() => ({
      text: asJsonl([
        { marketGroupID: 1, parentGroupID: 2, name: { en: 'A' }, hasTypes: false },
        { marketGroupID: 2, parentGroupID: 1, name: { en: 'B' }, hasTypes: false },
      ]),
    }));

    const path = await getMarketGroupPath(1);

    expect(path.length).toBeLessThanOrEqual(20);
    expect(path.map((group) => group.marketGroupID)).toEqual([2, 1]);
  });
});

describe('SDE 限流退避', () => {
  it('429 等一会儿重试，仍然只传 URL', async () => {
    vi.useFakeTimers();
    try {
      const { calls } = installFetch((_url, call) =>
        call === 1 ? { status: 429 } : { body: { _key: 34 } },
      );
      const pending = createSdeClient().getRecord('types', 34);
      await vi.advanceTimersByTimeAsync(2_000);
      await expect(pending).resolves.toEqual({ _key: 34 });
      expect(calls).toHaveLength(2);
      expect(calls[1]!.init).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});
