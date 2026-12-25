import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setBackendBase } from '@/core/backend';
import { dropsPartialSince, loadDrops, type KillDrops } from '../drops';

const data = (over: Partial<KillDrops> = {}): KillDrops => ({
  generatedAt: 1_000_000,
  windowSeconds: 604_800,
  coveredFrom: 1_000_000 - 604_800,
  systems: [{ systemId: 30000001, drops: 2, lastAt: 999_000 }],
  ...over,
});

describe('疑似投送', () => {
  beforeEach(() => setBackendBase('https://backend.test'));

  it('取回后端的结果', async () => {
    const ok = vi.fn<(url: string) => Promise<Response>>(async () => Response.json(data()));
    expect(await loadDrops(ok as never)).toEqual(data());
    expect(ok.mock.calls[0]![0]).toContain('/v1/kills/drops');
  });

  it('后端出错或没有后端时抛错', async () => {
    const down = vi.fn(async () => new Response('{}', { status: 503 }));
    await expect(loadDrops(down as never)).rejects.toThrow('503');
    setBackendBase('');
    await expect(loadDrops(down as never)).rejects.toThrow('no backend');
    expect(down).toHaveBeenCalledTimes(1);
  });

  it('不满 7 天时说明从什么时候起是完整的', () => {
    expect(dropsPartialSince(data())).toBeUndefined();
    expect(dropsPartialSince(data({ coveredFrom: 900_000 }))).toBe(900_000);
  });
});
