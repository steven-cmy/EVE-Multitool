import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../db/db';
import { COMPAT_DATE } from '../constants';
import { esiGet } from '../get';
import {
  fetchMarketHistory,
  fetchReferencePrices,
  fetchRegionOrders,
  getMarketGroupTypeIds,
} from '../market';
import { resetEsiLimits } from '../rateLimit';

const HISTORY = 'https://esi.evetech.net/markets/10000002/history?type_id=34';
const getHistory = () =>
  esiGet('/markets/{region_id}/history', { path: { region_id: 10000002 }, query: { type_id: 34 } });

const future = () => new Date(Date.now() + 60_000).toUTCString();
const past = () => new Date(Date.now() - 60_000).toUTCString();

interface Reply {
  data?: unknown;
  status?: number;
  headers?: Record<string, string>;
}

const serve = (handler: (url: URL, call: number) => Reply) => {
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const { data, status, headers } = handler(new URL(String(input)), fetchMock.mock.calls.length);
    return new Response(data === undefined ? null : JSON.stringify(data), { status, headers });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};
const sentHeaders = (mock: ReturnType<typeof serve>, call: number) =>
  mock.mock.calls[call]![1]?.headers as Record<string, string>;

beforeEach(async () => {
  resetEsiLimits();
  await db.ESI.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe('esiGet', () => {
  it('按规范路径拼地址，带兼容日期，写入缓存', async () => {
    const mock = serve(() => ({ data: [1], headers: { expires: future(), etag: '"e1"' } }));
    const result = await getHistory();
    expect(String(mock.mock.calls[0]![0])).toBe(HISTORY);
    expect(sentHeaders(mock, 0)['X-Compatibility-Date']).toBe(COMPAT_DATE);
    expect(sentHeaders(mock, 0)).not.toHaveProperty('If-None-Match');
    expect(result).toMatchObject({ data: [1], pages: 1 });
    expect(result.expires).toBeGreaterThan(Date.now());
    expect((await db.ESI.get(HISTORY))?.response.en?.data).toEqual([1]);
  });

  it('Expires 之前不发第二次请求', async () => {
    const mock = serve(() => ({ data: [1], headers: { expires: future(), 'x-pages': '3' } }));
    await getHistory();
    await expect(getHistory()).resolves.toMatchObject({ data: [1], pages: 3 });
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('过期后带 If-None-Match；304 沿用数据并更新 Expires', async () => {
    const mock = serve((_url, call): Reply =>
      call === 1
        ? { data: [1], headers: { expires: past(), etag: '"e1"', 'x-pages': '2' } }
        : { status: 304, headers: { expires: future() } },
    );
    await getHistory();
    await expect(getHistory()).resolves.toMatchObject({ data: [1], pages: 2 });
    expect(sentHeaders(mock, 1)['If-None-Match']).toBe('"e1"');
    await getHistory();
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it('没有 Expires 的响应每次都重新请求', async () => {
    const mock = serve(() => ({ data: [1] }));
    await getHistory();
    await getHistory();
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it('失败状态抛错，不写缓存', async () => {
    serve(() => ({ data: { error: 'nope' }, status: 500 }));
    await expect(getHistory()).rejects.toThrow('HTTP 500');
    expect(await db.ESI.count()).toBe(0);
  });
});

describe('市场接口', () => {
  const order = (id: number) => ({ order_id: id, type_id: 34 });

  it('订单按 X-Pages 翻页，按 order_id 去重', async () => {
    const mock = serve((url) => ({
      data: url.searchParams.get('page') === '1' ? [order(1), order(2)] : [order(2), order(3)],
      headers: { expires: future(), 'x-pages': '2' },
    }));
    const orders = await fetchRegionOrders(10000002, 34);
    expect(orders.map((row) => row.order_id)).toEqual([1, 2, 3]);
    expect(mock.mock.calls.map(([url]) => new URL(String(url)).search)).toEqual([
      '?order_type=all&page=1&type_id=34',
      '?order_type=all&page=2&type_id=34',
    ]);
  });

  it('页数异常时只发一次请求就停', async () => {
    const mock = serve(() => ({ data: [], headers: { 'x-pages': '300' } }));
    await expect(fetchRegionOrders(10000002, 34)).rejects.toThrow('300 pages');
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('历史按日期升序；参考价缺的字段按 0', async () => {
    serve((url) =>
      url.pathname.endsWith('/history')
        ? {
            data: [
              { date: '2026-12-02', order_count: 2 },
              { date: '2026-12-01', order_count: 1 },
            ],
          }
        : { data: [{ type_id: 34, average_price: 5 }], headers: { expires: future() } },
    );
    expect(
      (await fetchMarketHistory(10000002, 34)).map((row) => [row.date, row.orderCount]),
    ).toEqual([
      ['2026-12-01', 1],
      ['2026-12-02', 2],
    ]);
    const { prices, expires } = await fetchReferencePrices();
    expect(prices.get(34)).toEqual({ typeId: 34, averagePrice: 5, adjustedPrice: 0 });
    expect(expires).toBeGreaterThan(Date.now());
  });

  it('市场分组返回物品列表', async () => {
    const mock = serve(() => ({ data: { types: [34, 35] } }));
    await expect(getMarketGroupTypeIds(1857)).resolves.toEqual([34, 35]);
    expect(String(mock.mock.calls[0]![0])).toBe('https://esi.evetech.net/markets/groups/1857');
  });
});
