import { describe, expect, it } from 'vitest';
import { COLOR_GROUPS, COLORINGS, groupOfColoring } from '../coloring';

describe('着色的分类', () => {
  it('每种着色正好在一个类别里', () => {
    const grouped = COLOR_GROUPS.flatMap((group) => group.colorings);
    expect([...grouped].sort()).toEqual(COLORINGS.map((c) => c.id).sort());
  });

  it('按着色找到类别；不认识的归到第一类', () => {
    expect(groupOfColoring('sovWindow').id).toBe('sovereignty');
    expect(groupOfColoring('?').id).toBe('space');
  });
});
