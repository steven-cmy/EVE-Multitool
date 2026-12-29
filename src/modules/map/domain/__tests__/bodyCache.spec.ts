import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BodyCache } from '../bodyCache';
import { loadSystemBodies, type SystemBodies } from '../systemBodies';

vi.mock('../systemBodies', () => ({ loadSystemBodies: vi.fn() }));
const load = vi.mocked(loadSystemBodies);
const state = (loading: boolean, failed = 0) =>
  ({ system: {}, bodies: [], loading, failed }) as unknown as SystemBodies;

beforeEach(() => {
  load.mockReset();
});

describe('提前取好的实体', () => {
  it('同一个星系只取一次，已经到的马上给，后来的照样通知', async () => {
    let report!: (state: SystemBodies) => void;
    let done!: (state: SystemBodies) => void;
    load.mockImplementation((_id, _lang, onProgress) => {
      report = onProgress!;
      return new Promise((resolve) => (done = resolve));
    });
    const cache = new BodyCache();
    void cache.open(1, 'en');
    report(state(true));
    const seen = vi.fn();
    const result = cache.open(1, 'en', seen);
    expect(seen).toHaveBeenCalledTimes(1);
    report(state(false));
    done(state(false));
    expect(seen).toHaveBeenCalledTimes(2);
    expect((await result)?.loading).toBe(false);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('只留最近 3 个；语言不同分开取', async () => {
    load.mockImplementation(async () => state(false));
    const cache = new BodyCache();
    for (const id of [1, 2, 3, 1, 4]) await cache.open(id, 'en');
    expect(load).toHaveBeenCalledTimes(4);
    await cache.open(1, 'en');
    expect(load).toHaveBeenCalledTimes(4);
    await cache.open(2, 'en');
    await cache.open(1, 'zh');
    expect(load).toHaveBeenCalledTimes(6);
  });

  it('没取全、没取到的不留，再来就是重试', async () => {
    load.mockResolvedValueOnce(state(false, 2)).mockRejectedValueOnce(new Error('offline'));
    load.mockResolvedValue(state(false));
    const cache = new BodyCache();
    await cache.open(1, 'en');
    await expect(cache.open(1, 'en')).rejects.toThrow('offline');
    await cache.open(1, 'en');
    await cache.open(1, 'en');
    expect(load).toHaveBeenCalledTimes(3);
  });
});
