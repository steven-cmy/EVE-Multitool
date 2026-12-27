import { describe, expect, it, vi } from 'vitest';
import { sendWaypoints, waypointFailure, WaypointError } from '../waypoints';

describe('sendWaypoints', () => {
  it('按顺序发送，只有第一个清掉原有路点', async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (url: RequestInfo | URL) => {
      calls.push(String(url));
      return new Response(null, { status: 204 });
    });
    await sendWaypoints('token', [30000001, 30000002], { fetchImpl: fetchImpl as never });
    expect(calls.map((url) => new URL(url).searchParams.get('destination_id'))).toEqual([
      '30000001',
      '30000002',
    ]);
    expect(calls.map((url) => new URL(url).searchParams.get('clear_other_waypoints'))).toEqual([
      'true',
      'false',
    ]);
  });

  it('失败时停止并报告已发送数', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 403 }));
    const error = await sendWaypoints('token', [1, 2, 3], { fetchImpl: fetchImpl as never }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(WaypointError);
    expect(error).toMatchObject({ status: 403, sent: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe('sendWaypoints 追加', () => {
  it('追加时不清掉原有路点，返回状态码', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    const status = await sendWaypoints('token', [30000001], {
      append: true,
      fetchImpl: fetchImpl as never,
    });
    expect(status).toBe(204);
    expect(String((fetchImpl.mock.calls[0] as unknown[])[0])).toContain(
      'clear_other_waypoints=false',
    );
  });

  it('按返回码归类', () => {
    expect([401, 403, 420, 429, 503, 520, 400].map(waypointFailure)).toEqual([
      'auth',
      'auth',
      'limited',
      'limited',
      'unavailable',
      'unavailable',
      'other',
    ]);
  });
});
