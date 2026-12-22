import { describe, expect, it } from 'vitest';
import { activityGrid } from '../activity';
import { effectRows } from '../effects';
import { shipSize } from '../ships';

describe('effectRows', () => {
  it('抗性合成一行并取反，倍率换成百分比', () => {
    expect(
      effectRows([
        [1465, 30],
        [1466, 30],
        [1467, 30],
        [1468, 30],
        [652, 1.6],
        [1500, 0.7],
      ]),
    ).toEqual([
      { label: 'armorResist', attributeID: 1465, percent: -30, good: false },
      { label: 'signature', attributeID: 652, percent: 60, good: false },
      { label: 'capRecharge', attributeID: 1500, percent: -30, good: true },
    ]);
  });
});

describe('activityGrid', () => {
  it('一天是数组或只列非零小时的对象都能读，忽略 max 和 days', () => {
    const grid = activityGrid({ 0: [1, 2], 3: { 23: 5 }, max: 5, days: ['Sun'] })!;
    expect(grid).toHaveLength(7);
    expect(grid[0]!.slice(0, 3)).toEqual([1, 2, 0]);
    expect(grid[3]![23]).toBe(5);
  });

  it('没有击杀时没有表格', () => {
    expect(activityGrid(undefined)).toBeUndefined();
    expect(activityGrid({ 0: [0, 0], max: 0 })).toBeUndefined();
  });
});

describe('shipSize', () => {
  it('按单次质量分船型', () => {
    expect([5e6, 62e6, 375e6, 1e9, 1.8e9].map(shipSize)).toEqual([
      'small',
      'medium',
      'large',
      'freighter',
      'capital',
    ]);
  });
});
