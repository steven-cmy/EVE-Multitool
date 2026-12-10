import { describe, expect, it } from 'vitest';
import { appraisalLines } from '../appraisalQueue';

describe('appraisal queue', () => {
  it('把估价款目转成名称 x 数量', () => {
    expect(
      appraisalLines([
        { typeID: 34, name: 'Tritanium', quantity: 1000 },
        { name: 'Pyerite', quantity: 2 },
      ]),
    ).toEqual([
      { raw: 'Tritanium x1000', name: 'Tritanium', quantity: 1000 },
      { raw: 'Pyerite x2', name: 'Pyerite', quantity: 2 },
    ]);
  });
});
