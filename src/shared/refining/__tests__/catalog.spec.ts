import { describe, expect, it } from 'vitest';
import {
  isBatchCompressedName,
  kindOfAsteroidGroup,
  mergeOutputs,
  splitPortions,
} from '../catalog';

describe('kindOfAsteroidGroup', () => {
  it('冰、月矿、普通矿', () => {
    expect(kindOfAsteroidGroup(465)).toBe('ice');
    expect(kindOfAsteroidGroup(1884)).toBe('moon');
    expect(kindOfAsteroidGroup(1923)).toBe('moon');
    expect(kindOfAsteroidGroup(462)).toBe('ore');
  });
});

describe('isBatchCompressedName', () => {
  it('只匹配旧的批量压缩矿', () => {
    expect(isBatchCompressedName('Batch Compressed Arkonor')).toBe(true);
    expect(isBatchCompressedName('Compressed Arkonor')).toBe(false);
    expect(isBatchCompressedName(undefined)).toBe(false);
  });
});

describe('splitPortions', () => {
  it('75 个矿石不足一份，无法精炼', () => {
    expect(splitPortions(75, 100)).toEqual({ portions: 0, leftover: 75 });
  });
  it('1250 个矿石 = 12 份余 50', () => {
    expect(splitPortions(1250, 100)).toEqual({ portions: 12, leftover: 50 });
  });
  it('冰每份 1 个', () => {
    expect(splitPortions(7, 1)).toEqual({ portions: 7, leftover: 0 });
  });
  it('非法输入当作 0 / 1', () => {
    expect(splitPortions(-5, 0)).toEqual({ portions: 0, leftover: 0 });
    expect(splitPortions(Number.NaN, 100)).toEqual({ portions: 0, leftover: 0 });
  });
});

describe('mergeOutputs', () => {
  it('同一物品合并相加并按 id 排序', () => {
    expect(
      mergeOutputs([
        { typeID: 35, quantity: 10 },
        { typeID: 34, quantity: 5 },
        { typeID: 35, quantity: 7 },
      ]),
    ).toEqual([
      { typeID: 34, quantity: 5 },
      { typeID: 35, quantity: 17 },
    ]);
  });
});
