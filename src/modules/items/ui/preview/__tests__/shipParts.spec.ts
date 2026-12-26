import { describe, expect, it } from 'vitest';
import type { ModelParts } from '../modelApi';
import { partsOf } from '../shipParts';

const option = (id: number, variant: number) => ({ id, variant, name: { en: String(id) } });
const parts = {
  slots: [
    { name: { en: 'Core' }, options: [option(11, 1), option(12, 2)] },
    { name: { en: 'Defensive' }, options: [option(21, 1), option(22, 3)] },
  ],
  chosen: [2, 1],
} as unknown as ModelParts;

describe('已装的子系统对应的外形', () => {
  it('装了的按子系统，空着的用默认的，和装的顺序无关', () => {
    expect(partsOf(parts, [22, 11])).toBe('13');
    expect(partsOf(parts, [22])).toBe('23');
    expect(partsOf(parts, [])).toBe('21');
  });
});
