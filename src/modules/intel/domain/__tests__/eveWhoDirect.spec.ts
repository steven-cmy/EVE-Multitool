import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEveWhoMoves } from '../api';

const fetchMock = vi.fn(async () => new Response(JSON.stringify({ characters: [] })));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('前端直连 EveWho', () => {
  it('同一军团一小时内只取一次，30 秒内最多 10 次请求', async () => {
    vi.setSystemTime('2026-12-23T00:00:00Z');
    await loadEveWhoMoves(1);
    await loadEveWhoMoves(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const id of [2, 3, 4, 5]) await loadEveWhoMoves(id);
    expect(fetchMock).toHaveBeenCalledTimes(10);
    await expect(loadEveWhoMoves(6)).rejects.toMatchObject({ kind: 'request' });
    expect(fetchMock).toHaveBeenCalledTimes(10);

    vi.setSystemTime('2026-12-23T00:00:30Z');
    await loadEveWhoMoves(6);
    expect(fetchMock).toHaveBeenCalledTimes(12);
    vi.setSystemTime('2026-12-23T01:00:01Z');
    await loadEveWhoMoves(1);
    expect(fetchMock).toHaveBeenCalledTimes(14);
  });
});
