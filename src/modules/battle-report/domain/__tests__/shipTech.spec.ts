import { describe, expect, it } from 'vitest';
import { buildShipTech, techOfMetaGroup } from '../shipTech';

describe('shipTech', () => {
  it('metaGroup 对应角标：T2、T3、势力；T1 和其它不加', () => {
    expect(techOfMetaGroup(2)).toBe('t2');
    expect(techOfMetaGroup(14)).toBe('t3');
    expect(techOfMetaGroup(4)).toBe('faction');
    expect(techOfMetaGroup(1)).toBeUndefined();
    expect(techOfMetaGroup(undefined)).toBeUndefined();
    expect(techOfMetaGroup(5)).toBeUndefined();
  });

  it('只看舰船行；整组都是 T2 的才算 T2 舰种', () => {
    const tech = buildShipTech([
      [1, 6, 100, 1, 0],
      [2, 6, 100, 2, 0],
      [3, 6, 200, 2, 0],
      [4, 6, 200, 2, 0],
      [5, 6, 300, 14, 0],
      [6, 7, 400, 2, 0],
    ]);
    expect(tech.byType.get(1)).toBeUndefined();
    expect(tech.byType.get(2)).toBe('t2');
    expect(tech.byType.get(5)).toBe('t3');
    expect(tech.byType.has(6)).toBe(false);
    expect([...tech.t2Groups]).toEqual([200]);
  });
});
