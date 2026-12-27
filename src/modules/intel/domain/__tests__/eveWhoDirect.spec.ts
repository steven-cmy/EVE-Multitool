import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEveWhoMoves, loadRoster } from '../api';

const fetchMock = vi.fn<(url?: string) => Promise<Response>>(async () =>
  Response.json({ characters: [] }),
);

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

  it('成员名单每页缓存一小时，和进出记录共用请求名额', async () => {
    vi.setSystemTime('2026-12-24T00:00:00Z');
    fetchMock.mockClear();
    fetchMock.mockImplementation(async (url?: string) =>
      Response.json(
        url?.includes('corplist')
          ? {
              characters: [{ character_id: 5, name: 'Pilot' }],
              pagination: { total: 501, pages: 2 },
            }
          : { characters: [] },
      ),
    );
    const first = await loadRoster(20, 1);
    expect(first).toMatchObject({ total: 501, pages: 2, members: [{ id: 5, name: 'Pilot' }] });
    await loadRoster(20, 1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://evewho.com/api/corplist/20/page/1',
      expect.anything(),
    );
    for (const id of [21, 22, 23, 24]) await loadEveWhoMoves(id);
    await expect(loadEveWhoMoves(25)).rejects.toMatchObject({ kind: 'request' });
    await loadRoster(20, 2);
    await expect(loadRoster(20, 3)).rejects.toMatchObject({ kind: 'request' });
  });
});
