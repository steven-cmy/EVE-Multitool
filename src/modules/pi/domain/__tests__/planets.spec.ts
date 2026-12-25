import { describe, expect, it } from 'vitest';
import { allRawCovered, minimalPlanetCovers, PLANET_KEYS, PLANET_P0, producibleFrom, rawInputsOf, type PlanetKey } from '@/shared/planetary/planets';
import { graph, idOf } from './helpers';
import { productsOfTier } from '@/shared/planetary/graph';

describe('行星类型表（Wiki）对照 SDE 配方', () => {
  it('每种行星 5 种 P0，15 种 P0 都能采到', () => {
    for (const key of PLANET_KEYS) expect(new Set(PLANET_P0[key]).size).toBe(5);
    expect(allRawCovered(graph)).toBe(true);
  });

  it('Wiki 论断：每种行星恰好有一个只靠本星球原料就能做的 P3', () => {
    const p3 = productsOfTier(graph, 3);
    for (const key of PLANET_KEYS) {
      const own = p3.filter((id) => [...rawInputsOf(graph, id)].every((raw) => PLANET_P0[key].includes(raw)));
      expect(own).toHaveLength(1);
    }
  });

  it('Wiki 论断：P4 都不能单星球做（要 2 到 5 种行星类型）', () => {
    for (const id of productsOfTier(graph, 4)) {
      const covers = minimalPlanetCovers(rawInputsOf(graph, id));
      expect(covers[0]!.length).toBeGreaterThanOrEqual(2);
      expect(covers[0]!.length).toBeLessThanOrEqual(5);
    }
  });

  it('Wiki 论断：每种行星的单星球产物（贫瘠：生物电池 / 纳米机器人 / 跨颅微控制器）', () => {
    const owned: PlanetKey[] = ['barren'];
    const ok = (name: string) => producibleFrom(graph, owned).find((p) => p.typeID === idOf(name))!;
    expect(ok('Biocells').singlePlanet).toEqual(['barren']);
    expect(ok('Nanites').singlePlanet).toEqual(['barren']);
    expect(ok('Transcranial Microcontroller').singlePlanet).toEqual(['barren']);
    expect(ok('Coolant').possible).toBe(false);
  });

  it('星球导向：只有熔岩 + 等离子，不能做 Wiki 的熔岩单星球 P3 以外要气态的配方', () => {
    const result = producibleFrom(graph, ['lava', 'plasma']);
    expect(result.find((p) => p.typeID === idOf('Smartfab Units'))!.possible).toBe(true);
    expect(result.find((p) => p.typeID === idOf('Condensates'))!.possible).toBe(false);
  });

  it('P4 要贫瘠 / 温和行星才能建高科技工厂', () => {
    const p4 = productsOfTier(graph, 4);
    // 5 类行星凑得出原料，但没有贫瘠 / 温和 → 都不行
    const noHigh = producibleFrom(graph, ['gas', 'ice', 'lava', 'oceanic', 'plasma', 'storm']).filter((p) => p.tier === 4);
    expect(noHigh.every((p) => !p.possible)).toBe(true);
    const all = producibleFrom(graph, [...PLANET_KEYS]).filter((p) => p.tier === 4);
    expect(all).toHaveLength(p4.length);
    expect(all.every((p) => p.possible)).toBe(true);
  });

  it('最小覆盖：只要 Aqueous Liquids 一种 P0，8 种行星里大多数都行，最小数为 1', () => {
    const covers = minimalPlanetCovers(new Set([2268]));
    expect(covers.every((c) => c.length === 1)).toBe(true);
    expect(covers.length).toBe(PLANET_KEYS.filter((k) => PLANET_P0[k].includes(2268)).length);
  });
});
