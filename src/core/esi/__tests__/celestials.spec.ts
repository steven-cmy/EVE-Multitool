import { afterEach, describe, expect, it, vi } from 'vitest';
import { classifyCelestials, resetCelestialCaches, resolveCelestialNames } from '../celestials';

vi.mock('../names', () => ({
  resolveStationNames: vi.fn(async (ids: number[]) => new Map(ids.map((id) => [id, `Station ${id}`]))),
}));

const system = {
  star_id: 1,
  planets: [{ planet_id: 2, moons: [3, 4], asteroid_belts: [5] }],
  stargates: [6],
  stations: [7],
};

describe('classifyCelestials', () => {
  it('星系响应 → 天体 ID 到种类', () => {
    const kinds = classifyCelestials(system);
    expect([...kinds.entries()]).toEqual([
      [1, 'star'],
      [2, 'planet'],
      [3, 'moon'],
      [4, 'moon'],
      [5, 'belt'],
      [6, 'gate'],
      [7, 'station'],
    ]);
  });
});

describe('resolveCelestialNames', () => {
  afterEach(() => {
    resetCelestialCaches();
    vi.unstubAllGlobals();
  });

  it('每个星系只取一次分类，按种类请求名称，认不出的 ID 没有条目', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url);
        const path = url.replace(/^.*\/latest/, '');
        const body = path.startsWith('/universe/systems/')
          ? system
          : { name: `name of ${path.split('/').filter(Boolean).join(' ')}` };
        return { ok: true, status: 200, headers: new Headers(), json: async () => body } as Response;
      }),
    );
    const first = await resolveCelestialNames(99, [4, 7, 123]);
    expect(first.get(4)).toBe('name of universe moons 4');
    expect(first.get(7)).toBe('Station 7');
    expect(first.has(123)).toBe(false);
    const again = await resolveCelestialNames(99, [4, 2]);
    expect(again.get(2)).toBe('name of universe planets 2');
    expect(calls.filter((url) => url.includes('/universe/systems/'))).toHaveLength(1);
    expect(calls.filter((url) => url.includes('/moons/4/'))).toHaveLength(1);
  });
});
