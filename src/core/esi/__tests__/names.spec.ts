// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEsiLimits } from '../rateLimit';
import {
  isStructureId,
  NAMES_BATCH,
  resetNameCaches,
  resolveStationNames,
  resolveStructureName,
} from '../names';

const esiAuthedGet = vi.fn();
vi.mock('../authed', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../authed')>()),
  esiAuthedGet: (...args: unknown[]) => esiAuthedGet(...args),
}));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const row = (id: number) => ({ id, name: `Station ${id}`, category: 'station' });
let fetchMock: ReturnType<typeof vi.fn>;
const sentIds = (call: number) => JSON.parse((fetchMock.mock.calls[call]![1] as RequestInit).body as string);

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  resetEsiLimits();
  resetNameCaches();
  localStorage.clear();
  esiAuthedGet.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe('resolveStationNames', () => {
  it('去重、批量解析，并跳过建筑 id', async () => {
    fetchMock.mockResolvedValue(json([row(60000001), row(60000002)]));
    const names = await resolveStationNames([60000001, 60000002, 60000001, 1_020_000_000_000]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sentIds(0)).toEqual([60000001, 60000002]);
    expect(names.get(60000002)).toBe('Station 60000002');
    expect(names.size).toBe(2);
  });

  it('已缓存的不再请求，同一批并发调用合并成一次', async () => {
    fetchMock.mockResolvedValue(json([row(60000001)]));
    await Promise.all([resolveStationNames([60000001]), resolveStationNames([60000001])]);
    await resolveStationNames([60000001]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('超过批量上限时分批', async () => {
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) =>
      json((JSON.parse(init.body as string) as number[]).map(row)),
    );
    const ids = Array.from({ length: NAMES_BATCH + 5 }, (_, index) => 60000000 + index);
    const names = await resolveStationNames(ids);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(names.size).toBe(ids.length);
  });

  it('有无效 id 导致整批 404 时对半拆开，隔离出无效的', async () => {
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
      const ids = JSON.parse(init.body as string) as number[];
      return ids.includes(60000099) ? json({ error: 'bad' }, 404) : json(ids.map(row));
    });
    const names = await resolveStationNames([60000001, 60000099, 60000002]);
    expect([...names.keys()].sort()).toEqual([60000001, 60000002]);
    // 无效 id 本次会话不再重试
    fetchMock.mockClear();
    await resolveStationNames([60000099]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('请求失败时不抛错，也不记为无效（下次还会再试）', async () => {
    fetchMock.mockResolvedValueOnce(json({}, 500));
    expect((await resolveStationNames([60000001])).size).toBe(0);
    fetchMock.mockResolvedValueOnce(json([row(60000001)]));
    expect((await resolveStationNames([60000001])).get(60000001)).toBe('Station 60000001');
  });

  it('名称写进本机存储，重新加载后直接命中', async () => {
    fetchMock.mockResolvedValue(json([row(60000001)]));
    await resolveStationNames([60000001]);
    resetNameCaches();
    fetchMock.mockClear();
    expect((await resolveStationNames([60000001])).get(60000001)).toBe('Station 60000001');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('resolveStructureName', () => {
  it('读取并缓存建筑名', async () => {
    esiAuthedGet.mockResolvedValue({ data: { name: 'Perimeter - Tranquility Trade Tower' } });
    expect(await resolveStructureName(1, 1_020_000_000_000)).toBe('Perimeter - Tranquility Trade Tower');
    await resolveStructureName(1, 1_020_000_000_000);
    expect(esiAuthedGet).toHaveBeenCalledTimes(1);
  });

  it('没有 docking 权限（403）时返回 undefined 且不再重试', async () => {
    const { EsiRequestError } = await import('../authed');
    esiAuthedGet.mockRejectedValue(new EsiRequestError('missingScope', 'Forbidden', { status: 403 }));
    expect(await resolveStructureName(1, 1_020_000_000_001)).toBeUndefined();
    await resolveStructureName(1, 1_020_000_000_001);
    expect(esiAuthedGet).toHaveBeenCalledTimes(1);
  });

  it('需要重新登录时抛出', async () => {
    const { EsiRequestError } = await import('../authed');
    esiAuthedGet.mockRejectedValue(new EsiRequestError('unauthorized', 'Login required', { status: 401 }));
    await expect(resolveStructureName(1, 1_020_000_000_002)).rejects.toThrow();
  });
});

describe('isStructureId', () => {
  it('NPC 空间站和建筑 id 的分界', () => {
    expect(isStructureId(60003760)).toBe(false);
    expect(isStructureId(1_022_734_985_679)).toBe(true);
  });
});
